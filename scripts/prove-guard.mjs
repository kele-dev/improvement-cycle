#!/usr/bin/env node
// Red-green regression guard prover (Node 18+, zero deps).
// Verifies a Phase 5 allow-listed Guard command fails on pre-fix <commit>~1 (with optional test/guard overlay)
// and passes on <commit> inside disposable detached git worktrees.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateDiff, matchesScope, normRel, parseNumstat } from './check-diff-budget.mjs';
import { listCycleReports, parseBacklogFull, readSafeStateFile } from './cycle-state.mjs';

const FORBIDDEN_METACHARS = /[;&|<>`$\r\n]/;
const MAX_REPORT_BYTES = 2 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 30000;

export function tokenizeCommand(cmd) {
	const tokens = [];
	let cur = '';
	let quote = null;
	for (let i = 0; i < cmd.length; i++) {
		const ch = cmd[i];
		if (!quote) {
			if (ch === "'" || ch === '"') {
				quote = ch;
			} else if (/\s/.test(ch)) {
				if (cur) { tokens.push(cur); cur = ''; }
			} else {
				cur += ch;
			}
		} else if (ch === quote) {
			quote = null;
		} else if (ch === '\\' && quote === '"' && i + 1 < cmd.length) {
			cur += cmd[++i];
		} else {
			cur += ch;
		}
	}
	if (quote) return null;
	if (cur) tokens.push(cur);
	return tokens;
}

export function isGuardSafe(guardCmd, cwd = process.cwd()) {
	const cmd = String(guardCmd || '').trim();
	if (!cmd) return { safe: false, reason: 'empty guard' };
	if (cmd.includes('\0')) return { safe: false, reason: 'NUL in command' };
	if (FORBIDDEN_METACHARS.test(cmd)) return { safe: false, reason: 'shell metacharacters forbidden' };
	const tokens = tokenizeCommand(cmd);
	if (!tokens || tokens.length === 0) return { safe: false, reason: 'unparseable guard' };

	const [bin, arg1, arg2] = tokens;
	if (bin === 'sh' || bin === 'node') {
		if (!arg1 || arg1.startsWith('-')) return { safe: false, reason: `${bin} flags (e.g. -c/-e) forbidden` };
		const tracked = spawnSync('git', ['--literal-pathspecs', 'ls-files', '--error-unmatch', '--', arg1], { cwd, encoding: 'utf8' });
		if (tracked.status !== 0) return { safe: false, reason: `${arg1} is not tracked in git` };
		return { safe: true, tokens };
	}
	if (bin === 'grep' || bin === 'test' || bin === 'pytest') return { safe: true, tokens };
	if (bin === 'npm') {
		if (arg1 === 'test' || (arg1 === 'run' && arg2 && !arg2.startsWith('-'))) return { safe: true, tokens };
		return { safe: false, reason: `npm ${arg1 || ''} not allow-listed` };
	}
	if (bin === 'go' && (arg1 === 'test' || arg1 === 'vet')) return { safe: true, tokens };
	if (bin === 'cargo' && arg1 === 'test') return { safe: true, tokens };
	if (bin === 'git' && (arg1 === 'diff' || arg1 === 'grep' || arg1 === 'log' || arg1 === 'show')) {
		if (tokens.some((t) => t === '--output' || t.startsWith('--output='))) {
			return { safe: false, reason: 'git --output writes files' };
		}
		if (arg1 === 'grep') {
			for (let i = 2; i < tokens.length; i++) {
				const t = tokens[i];
				if (t === '--') break;
				if (t === '--open-files-in-pager' || t.startsWith('--open-files-in-pager=') || /^-[a-zA-Z]*O/.test(t)) {
					return { safe: false, reason: 'git grep -O/--open-files-in-pager runs a pager program' };
				}
			}
		}
		return { safe: true, tokens };
	}
	return { safe: false, reason: `leading command "${bin}" not allow-listed` };
}

export function resolveGuardSpawn(tokens, platform = process.platform, { execPath = process.execPath, existsSync = fs.existsSync } = {}) {
	if (tokens[0] === 'node') return { bin: execPath, args: tokens.slice(1) };
	if (tokens[0] === 'npm' && platform === 'win32') {
		const npmCli = path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
		if (existsSync(npmCli)) return { bin: execPath, args: [npmCli, ...tokens.slice(1)] };
	}
	return { bin: tokens[0], args: tokens.slice(1) };
}

export function resolveSafeOverlay(baseDir, relPath) {
	const norm = String(relPath || '').replace(/\\/g, '/');
	if (!norm || path.isAbsolute(norm) || /^[A-Za-z]:/.test(norm) || norm.split('/').includes('..')) return null;
	try {
		const realBase = fs.realpathSync(baseDir);
		const full = path.resolve(realBase, norm);
		const prefix = realBase.endsWith(path.sep) ? realBase : realBase + path.sep;
		if (full !== realBase && !full.startsWith(prefix)) return null;
		const parts = norm.split('/').filter(Boolean);
		let cur = realBase;
		for (let i = 0; i < parts.length; i++) {
			cur = path.join(cur, parts[i]);
			let st;
			try { st = fs.lstatSync(cur); } catch (e) {
				if (e?.code === 'ENOENT') return full;
				return null;
			}
			if (st.isSymbolicLink()) return null;
			if (i < parts.length - 1 && !st.isDirectory()) return null;
		}
		const realFull = fs.realpathSync(full);
		return realFull === realBase || realFull.startsWith(prefix) ? realFull : null;
	} catch {
		return null;
	}
}

// Keep the same repo-relative spelling in plans, Git paths and detached worktrees.
function normalizeGuardCwd(value) {
	if (typeof value !== 'string' || /[\x00-\x1f\x7f:*?"<>|`,;]/.test(value)) return null;
	if (value === '.' || value === './' || value === '.\\') return '.';
	const cwd = normRel(value).replace(/\/$/, '');
	if (cwd.split('/').some((part) => !part || part !== part.trim() || part.endsWith('.'))) return null;
	return cwd;
}

function resolveGuardCwd(root, cwd) {
	if (cwd === '.') return root;
	if (!cwd) return null;
	// Reject symlinks/junctions at every level, including in historical checkouts.
	let dir = root;
	try {
		for (const part of cwd.split('/')) {
			dir = path.join(dir, part);
			if (!fs.lstatSync(dir).isDirectory()) return null;
		}
		return dir;
	} catch {
		return null;
	}
}

function cwdFailure(cwd) {
	return cwd ? 'missing directory, non-directory or symlink' : 'invalid, misplaced or duplicate Guard cwd';
}

function guardFailure(verdict) {
	return { ok: false, verdict, preExit: null, postExit: null };
}

function runTokens(tokens, cwd, timeoutMs = DEFAULT_TIMEOUT_MS) {
	const spec = resolveGuardSpawn(tokens);
	let res = spawnSync(spec.bin, spec.args, { cwd, encoding: 'utf8', timeout: timeoutMs });
	if (res.error && res.error.code === 'ENOENT' && process.platform === 'win32' && tokens[0] === 'sh') {
		const gitSh = [
			path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'sh.exe'),
			path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'sh.exe'),
		].find((p) => fs.existsSync(p));
		if (gitSh) res = spawnSync(gitSh, tokens.slice(1), { cwd, encoding: 'utf8', timeout: timeoutMs });
	}
	return {
		status: res.status,
		error: res.error ? (res.error.code || res.error.message) : null,
		signal: res.signal || null,
		stdout: res.stdout || '',
		stderr: res.stderr || '',
	};
}

export function classifyGuardRuns(pre, post) {
	if (pre.error || pre.signal || post.error || post.signal) {
		const why = pre.error || pre.signal || post.error || post.signal;
		return { ok: false, verdict: `exec-error (${why})`, preExit: pre.status, postExit: post.status };
	}
	if (post.status !== 0) {
		return { ok: false, verdict: 'fail-on-head', preExit: pre.status, postExit: post.status };
	}
	if (pre.status === 0) {
		return { ok: false, verdict: 'vacuous-guard (passed on pre-fix commit too)', preExit: pre.status, postExit: post.status };
	}
	return { ok: true, verdict: 'proven-red-green', preExit: pre.status, postExit: post.status };
}

export function proveGuard({ repoDir, commit, guardCmd, cwd = '.', overlays = [], timeoutMs = DEFAULT_TIMEOUT_MS }) {
	cwd = normalizeGuardCwd(cwd);
	const dir = resolveGuardCwd(repoDir, cwd);
	const result = dir
		? proveInWorktrees({ repoDir, commit, guardCmd, cwd, dir, overlays, timeoutMs })
		: guardFailure(`unsafe-guard-cwd (${cwdFailure(cwd)})`);
	return { cwd, ...result };
}

function proveInWorktrees({ repoDir, commit, guardCmd, cwd, dir, overlays, timeoutMs, entries = [] }) {
	const check = isGuardSafe(guardCmd, dir);
	if (!check.safe) return guardFailure(`unsafe-guard (${check.reason})`);
	const [bin, arg] = check.tokens;
	const script = bin === 'node' || bin === 'sh' ? normRel(path.relative(repoDir, path.resolve(dir, arg))) : '';
	const coauthored = script && !overlays.length && entries.some((entry) => entry.file === script);
	if (!coauthored) {
		const parentCheck = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${commit}~1^{commit}`], { cwd: repoDir, encoding: 'utf8' });
		if (parentCheck.status !== 0) return guardFailure('no-parent-commit');
	}
	// Reject lexically invalid overlay paths before creating disposable git worktrees.
	for (const rel of overlays) {
		const norm = String(rel || '').replace(/\\/g, '/');
		if (!norm || path.isAbsolute(norm) || /^[A-Za-z]:/.test(norm) || norm.split('/').includes('..')) {
			return guardFailure(`unsafe-overlay (${rel})`);
		}
	}

	const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-prove-guard-'));
	const preDir = path.join(tmpRoot, 'pre');
	const postDir = path.join(tmpRoot, 'post');
	try {
		try {
			if (!coauthored) execFileSync('git', ['worktree', 'add', '--detach', preDir, `${commit}~1`], { cwd: repoDir, stdio: 'pipe' });
			execFileSync('git', ['worktree', 'add', '--detach', postDir, commit], { cwd: repoDir, stdio: 'pipe' });
		} catch (err) {
			const msg = String(err.message || err).split(/\r?\n/)[0].slice(0, 120);
			return guardFailure(`worktree-error (${msg})`);
		}

		const postCwd = resolveGuardCwd(postDir, cwd);
		const preCwd = !coauthored && resolveGuardCwd(preDir, cwd);
		if (!postCwd || (!coauthored && !preCwd)) {
			return guardFailure(`unsafe-guard-cwd (${cwdFailure(cwd)} in ${postCwd ? 'pre-fix' : 'post-fix'} worktree)`);
		}

		// Overlay co-authored test/guard files from <commit> onto <commit>~1 when requested.
		for (const rel of overlays) {
			const src = resolveSafeOverlay(postDir, rel);
			const dst = resolveSafeOverlay(preDir, rel);
			if (!src || !dst) {
				return guardFailure(`unsafe-overlay (${rel})`);
			}
			if (!fs.existsSync(src)) {
				return guardFailure(`overlay-missing (${rel})`);
			}
			fs.mkdirSync(path.dirname(dst), { recursive: true });
			const realPre = fs.realpathSync(preDir);
			const realDstDir = fs.realpathSync(path.dirname(dst));
			const prePref = realPre.endsWith(path.sep) ? realPre : realPre + path.sep;
			if (realDstDir !== realPre && !realDstDir.startsWith(prePref)) {
				return guardFailure(`unsafe-overlay (${rel})`);
			}
			fs.copyFileSync(src, dst);
		}

		if (coauthored) {
			const post = runTokens(check.tokens, postCwd, timeoutMs);
			const error = post.error || post.signal;
			if (error) return guardFailure(`exec-error (${error})`);
			const ok = post.status === 0;
			return { ok, verdict: ok ? 'skipped-coauthored (passed on commit)' : 'fail-on-commit', preExit: null, postExit: post.status };
		}
		const pre = runTokens(check.tokens, preCwd, timeoutMs);
		const post = runTokens(check.tokens, postCwd, timeoutMs);
		return classifyGuardRuns(pre, post);
	} finally {
		for (const d of [preDir, postDir]) {
			if (fs.existsSync(d)) {
				spawnSync('git', ['worktree', 'remove', '--force', d], { cwd: repoDir, stdio: 'pipe' });
			}
		}
		fs.rmSync(tmpRoot, { recursive: true, force: true });
	}
}

function stripOuterBackticks(s) {
	const t = String(s || '').trim();
	return t.startsWith('`') && t.endsWith('`') && t.length >= 2 ? t.slice(1, -1).trim() : t;
}

function readBoundedText(filePath, label) {
	let st;
	try {
		st = fs.lstatSync(filePath);
	} catch (e) {
		throw new Error(`${label} not found: ${filePath} (${e.message})`);
	}
	if (st.isSymbolicLink()) throw new Error(`${label} must not be a symlink: ${filePath}`);
	if (!st.isFile()) throw new Error(`${label} is not a regular file: ${filePath}`);
	if (st.size > MAX_REPORT_BYTES) throw new Error(`${label} exceeds 2 MiB size limit (${st.size} bytes)`);
	const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
	const fd = fs.openSync(filePath, flags);
	try {
		return fs.readFileSync(fd, 'utf8');
	} finally {
		fs.closeSync(fd);
	}
}

export function parseCycleReportItems(markdown) {
	const lines = String(markdown || '').split(/\r?\n/);
	let inResults = false;
	let sawCwd = false;
	const items = [];
	let cur = null;
	for (const line of lines) {
		if (!inResults) {
			if (/^##\s+Results per item\b/i.test(line)) inResults = true;
			continue;
		}
		if (/^##\s+/.test(line)) break;
		const head = /^###\s+(IC-\d+)\b(.*)$/.exec(line);
		if (head) {
			if (cur) items.push(cur);
			sawCwd = false;
			cur = { id: head[1].toUpperCase(), title: head[2].trim(), commit: '', scope: [], verify: '', cwd: '.', guard: '', overlays: [], status: '' };
			continue;
		}
		if (!cur) continue;
		const commitM = /^-\s+Commit:\s*(.+)$/i.exec(line);
		if (commitM) {
			const clean = commitM[1].trim().replace(/^`+/, '');
			const hm = /^([0-9a-f]{7,40})\b/i.exec(clean);
			if (hm) cur.commit = hm[1];
			continue;
		}
		const scopeM = /^-\s+Scope:\s*(.+)$/i.exec(line);
		if (scopeM) {
			cur.scope = scopeM[1]
				.split(',')
				.map((s) => stripOuterBackticks(s))
				.filter((s) => s && s.toLowerCase() !== 'none')
				.map((s) => normRel(s));
			continue;
		}
		const overlayM = /^-\s+Overlay:\s*(.+)$/i.exec(line);
		if (overlayM) {
			cur.overlays = overlayM[1]
				.split(',')
				.map((s) => stripOuterBackticks(s))
				.filter((s) => s && s.toLowerCase() !== 'none')
				.map((s) => normRel(s));
			continue;
		}
		const verifyM = /^-\s+Verify:\s*(.*)$/i.exec(line);
		if (verifyM) {
			cur.verify = verifyM[1];
			continue;
		}
		const cwdM = /^\s*[-*+]\s*Guard\s+cwd\b([\s\S]*)$/i.exec(line);
		if (cwdM) {
			const value = /^:\s*(?:`([^`]*)`|([^`]*))$/.exec(cwdM[1].trim());
			cur.cwd = !sawCwd && !cur.guard && value ? normalizeGuardCwd(value[1] ?? value[2]) : null;
			sawCwd = true;
			continue;
		}
		const guardM = /^-\s+Guard:\s*(.+)$/i.exec(line);
		if (guardM) {
			cur.guard = stripOuterBackticks(guardM[1]);
			continue;
		}
		if (/^-\s+Risk:\s*critical\s*$/i.test(line)) cur.critical = true;
		const statusM = /^-\s+Status:\s*(.+)$/i.exec(line);
		if (statusM) {
			const sm = /^([a-z-]+)/i.exec(statusM[1].trim());
			cur.status = sm ? sm[1].toLowerCase() : '';
		}
	}
	if (cur) items.push(cur);
	return items;
}

function planGuards({ stateDir, beforeCycle, changed }) {
	const limit = 20;
	if (!fs.statSync(stateDir).isDirectory()) throw new Error('--state must be a directory');
	const backlog = path.join(stateDir, 'BACKLOG.md');
	const critical = new Map();
	const regressed = new Set();
	const warnings = [];
	if (fs.existsSync(backlog)) {
		const parsed = parseBacklogFull(readSafeStateFile(backlog, MAX_REPORT_BYTES, stateDir));
		warnings.push(...parsed.errors, ...parsed.warnings);
		for (const row of parsed.rows) {
			if (row.cycle >= beforeCycle) continue;
			const goal = /\bgoal:\s*(Must not fail|baseline safety)\b/i.exec(row.evidence);
			if (row.priority === 'P0') critical.set(row.id, 'P0');
			else if (goal) critical.set(row.id, `goal: ${goal[1]}`);
			for (const text of [row.title, row.evidence]) {
				for (const match of text.matchAll(/\bregression of (IC-\d+)\b/gi)) regressed.add(match[1].toUpperCase());
			}
		}
	} else warnings.push('No BACKLOG.md: priority, goal and regression history unavailable');

	// Keep the best *single* result's rank, not a composite of unrelated items sharing a command.
	const groups = new Map();
	const compare = (a, b) => b.priority - a.priority || b.cycle - a.cycle;
	for (const { cycleNum: cycle, fullPath } of listCycleReports(stateDir).reverse()) {
		if (cycle >= beforeCycle) continue;
		for (const item of parseCycleReportItems(readSafeStateFile(fullPath, MAX_REPORT_BYTES, stateDir))) {
			if (item.status !== 'done') continue;
			const { id, cwd, guard: command } = item;
			const key = `${cwd ?? ''}\0${command}`;
			const overlap = changed.find((file) => matchesScope(file, item.scope));
			const risk = critical.get(id) || (item.critical && 'Risk: critical');
			const regression = regressed.has(id);
			// Descending bits implement overlap > critical > regression, then newest cycle.
			const priority = (overlap ? 4 : 0) + (risk ? 2 : 0) + (regression ? 1 : 0);
			const group = groups.get(key);
			const ids = group ? group.ids : new Set();
			ids.add(id);
			if (group && compare(group, { priority, cycle }) <= 0) continue;
			const reasons = [];
			if (overlap) reasons.push(`scope overlap: ${overlap}`);
			if (risk) reasons.push(`critical: ${risk}`);
			if (regression) reasons.push('previous regression');
			reasons.push(`cycle ${cycle}`);
			groups.set(key, { cwd, command, ids, priority, rankedBy: id, cycle, reasons });
		}
	}

	const selected = [];
	const excluded = new Map();
	for (const { cwd, command, ids, rankedBy, cycle, reasons } of [...groups.values()].sort(compare)) {
		// Only tracked-script checks consult git. Never run guards.
		const dir = resolveGuardCwd(process.cwd(), cwd);
		let reason;
		if (!dir) reason = `unsafe guard cwd: ${cwdFailure(cwd)}`;
		else if (!command || /^(?:none|n\/a)\b/i.test(command)) reason = 'missing guard';
		else {
			const check = isGuardSafe(command, dir);
			if (!check.safe) reason = `unsafe guard: ${check.reason}`;
			else if (selected.length === limit) reason = `cap: ${limit} unique guards`;
		}
		if (reason) {
			for (const id of ids) excluded.set(id, { id, cwd, reason });
		} else selected.push({ cwd, command, ids: [...ids], rankedBy, cycle, reasons });
	}
	for (const guard of selected) for (const id of guard.ids) excluded.delete(id);
	const uncovered = [...excluded.values()];
	return { beforeCycle, limit, selected, uncovered, warnings };
}

export function loadBacklogEfforts(backlogPath, { required = false } = {}) {
	const map = new Map();
	if (!backlogPath || !fs.existsSync(backlogPath)) {
		if (required) throw new Error(`backlog not found: ${backlogPath}`);
		return map;
	}
	const text = readBoundedText(backlogPath, 'backlog');
	for (const line of text.replace(/\r/g, '').split('\n')) {
		if (!/^\| IC-\d+\s*\|/i.test(line)) continue;
		const cells = line.split('|').slice(1, -1).map((c) => c.trim());
		if (cells.length < 9) continue;
		const id = cells[0].toUpperCase();
		const effort = cells[cells.length - 3];
		if (/^[SML]$/.test(effort)) map.set(id, effort);
	}
	return map;
}

export function verifyCycleReport({ repoDir, reportPath, backlogPath = null, timeoutMs = DEFAULT_TIMEOUT_MS }) {
	const absReport = path.resolve(repoDir, reportPath);
	const md = readBoundedText(absReport, 'cycle report');
	const doneItems = parseCycleReportItems(md).filter((it) => it.status === 'done');
	const resolvedBacklog = backlogPath
		? path.resolve(repoDir, backlogPath)
		: path.resolve(path.dirname(absReport), '..', 'BACKLOG.md');
	const efforts = backlogPath
		? loadBacklogEfforts(resolvedBacklog, { required: true })
		: (fs.existsSync(resolvedBacklog) ? loadBacklogEfforts(resolvedBacklog) : new Map());

	const results = [];
	const advisoryWarnings = [];
	for (const item of doneItems) {
		const effort = efforts.get(item.id) || 'S';
		const dir = resolveGuardCwd(repoDir, item.cwd);
		const rev = dir && item.commit && spawnSync('git', ['rev-parse', '--verify', '--quiet', `${item.commit}^{commit}`], { cwd: repoDir, encoding: 'utf8' });
		if (rev?.status !== 0) {
			const warning = !dir ? cwdFailure(item.cwd) : item.commit ? `commit not found: ${item.commit}` : 'missing - Commit: field';
			results.push({
				id: item.id,
				cwd: item.cwd,
				commit: item.commit,
				effort,
				fileCount: 0,
				totalLines: 0,
				scopeOk: false,
				missingScope: item.scope.length === 0,
				outOfScope: [],
				warnings: [warning],
				guardCmd: item.guard,
				guard: guardFailure(dir ? 'missing-commit' : `unsafe-guard-cwd (${warning})`),
				ok: false,
			});
			continue;
		}
		const numstatOut = execFileSync('git', ['show', '--numstat', '--no-renames', '--format=', item.commit], { cwd: repoDir, encoding: 'utf8' });
		const entries = parseNumstat(numstatOut);
		const diff = evaluateDiff({ entries, effort, scope: item.scope, requireScope: true });
		const missingScope = item.scope.length === 0;
		const scopeOk = !missingScope && diff.outOfScope.length === 0;
		for (const w of diff.warnings) advisoryWarnings.push(`${item.id}: ${w}`);

		const guard = proveInWorktrees({
			repoDir, commit: item.commit, guardCmd: item.guard, cwd: item.cwd, dir, overlays: item.overlays, timeoutMs, entries,
		});
		results.push({
			id: item.id,
			cwd: item.cwd,
			commit: item.commit,
			effort,
			fileCount: diff.fileCount,
			totalLines: diff.totalLines,
			scopeOk,
			missingScope,
			outOfScope: diff.outOfScope,
			warnings: diff.warnings,
			guardCmd: item.guard,
			guard,
			ok: scopeOk && guard.ok,
		});
	}
	const passed = results.filter((r) => r.ok).length;
	const failed = results.length - passed;
	return {
		ok: results.length > 0 && failed === 0,
		reportPath: path.relative(repoDir, absReport).replace(/\\/g, '/') || path.basename(absReport),
		checked: results.length,
		passed,
		failed,
		advisoryWarnings,
		items: results,
	};
}

export function formatCycleVerificationMarkdown(summary) {
	const lines = [
		`### Guard & Scope Verification (${summary.reportPath})`,
		'',
		'| ID | Commit | Scope | Diff | Guard cwd | Guard | Result |',
		'|----|--------|-------|------|-----------|-------|--------|',
	];
	for (const r of summary.items) {
		const scopeCol = r.scopeOk
			? 'ok'
			: (r.missingScope ? 'missing scope' : `out-of-scope (${r.outOfScope.join(', ')})`);
		const diffCol = `${r.fileCount} files / ${r.totalLines} lines (${r.effort})`;
		const guardCol = r.guard?.verdict || 'unknown';
		const resCol = r.ok ? 'PASS' : 'FAIL';
		lines.push(`| ${r.id} | \`${r.commit}\` | ${scopeCol} | ${diffCol} | \`${r.cwd ?? 'invalid'}\` | ${guardCol} | ${resCol} |`);
	}
	if (summary.advisoryWarnings.length > 0) {
		lines.push('', `Advisory budget notes: ${summary.advisoryWarnings.join('; ')}`);
	}
	lines.push('', `Result: ${summary.ok ? 'PASS' : 'FAIL'} (${summary.passed}/${summary.checked} items verified)`);
	return lines.join('\n');
}

function runSelftest() {
	const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-prove-selftest-'));
	const tmp = path.join(fixture, 'repo');
	try {
		fs.mkdirSync(tmp);
		const git = (args) => execFileSync('git', args, { cwd: tmp, stdio: 'pipe', encoding: 'utf8' });
		git(['init']);
		git(['config', 'user.email', 'test@example.com']);
		git(['config', 'user.name', 'Test']);
		git(['config', 'commit.gpgsign', 'false']);

		// Pre-fix commit: buggy app.mjs
		fs.writeFileSync(path.join(tmp, 'app.mjs'), 'export const safe = false;\n');
		git(['add', 'app.mjs']);
		git(['commit', '-m', 'init buggy']);

		// Fix commit: fixes app.mjs and adds co-authored guard script test-guard.mjs
		fs.writeFileSync(path.join(tmp, 'app.mjs'), 'export const safe = true;\n');
		fs.writeFileSync(path.join(tmp, 'test-guard.mjs'), "import { safe } from './app.mjs'; process.exit(safe ? 0 : 1);\n");
		fs.writeFileSync(path.join(tmp, 'vacuous.mjs'), 'process.exit(0);\n');
		git(['add', 'app.mjs', 'test-guard.mjs', 'vacuous.mjs']);
		git(['commit', '-m', 'fix bug and add guard']);
		const head = git(['rev-parse', 'HEAD']).trim();

		// IC-375: overlay resolution must refuse dangling and parent symlinks.
		try {
			const overlayBase = path.join(fixture, 'overlay-base');
			const victim = path.join(fixture, 'overlay-victim');
			fs.mkdirSync(overlayBase);
			fs.symlinkSync(victim, path.join(overlayBase, 'dangling.mjs'), 'file');
			if (resolveSafeOverlay(overlayBase, 'dangling.mjs') !== null) throw new Error('dangling overlay symlink was accepted');
			fs.mkdirSync(path.join(fixture, 'overlay-out'));
			fs.symlinkSync(path.join(fixture, 'overlay-out'), path.join(overlayBase, 'linked-dir'), process.platform === 'win32' ? 'junction' : 'dir');
			if (resolveSafeOverlay(overlayBase, 'linked-dir/file.mjs') !== null) throw new Error('parent overlay symlink was accepted');
		} catch (e) {
			if (!['EPERM', 'EACCES', 'EEXIST'].includes(e.code)) throw e;
		}

		// 1. Unsafe guards must be rejected
		const unsafeCases = [
			'node -e "process.exit(0)"',
			'sh -c "true"',
			'npm install evil',
			'git diff --output=x',
			'git grep -Oid foo',
			'git grep --open-files-in-pager=id foo',
			'git grep -nOid foo',
			'grep a app.mjs; rm -rf .',
			'node untracked.mjs',
		];
		for (const u of unsafeCases) {
			if (isGuardSafe(u, tmp).safe) throw new Error(`unsafe guard accepted: ${u}`);
		}
		for (const okCmd of ['git grep -n safe app.mjs', 'git grep -- -O']) {
			if (!isGuardSafe(okCmd, tmp).safe) throw new Error(`safe guard rejected: ${okCmd}`);
		}

		// 2. Real guard with overlay must prove red-green
		const proven = proveGuard({ repoDir: tmp, commit: head, guardCmd: 'node test-guard.mjs', overlays: ['test-guard.mjs'] });
		if (!proven.ok || proven.cwd !== '.' || proven.verdict !== 'proven-red-green') {
			throw new Error(`expected proven-red-green, got ${JSON.stringify(proven)}`);
		}

		// 3. Phrase guard without overlay must prove red-green (git grep is portable across OSes)
		const phrase = proveGuard({ repoDir: tmp, commit: head, guardCmd: "git grep -qF 'safe = true' app.mjs" });
		if (!phrase.ok || phrase.verdict !== 'proven-red-green') {
			throw new Error(`expected git grep guard proven-red-green, got ${JSON.stringify(phrase)}`);
		}

		// 4. Vacuous guard must fail proof
		const vac = proveGuard({ repoDir: tmp, commit: head, guardCmd: 'node vacuous.mjs', overlays: ['vacuous.mjs'] });
		if (vac.ok || !vac.verdict.startsWith('vacuous-guard')) {
			throw new Error(`expected vacuous-guard failure, got ${JSON.stringify(vac)}`);
		}

		// 5. Subprocess spawn/timeout error must never produce proven-red-green or fail-on-head (IC-251)
		const timedOut = classifyGuardRuns({ status: null, error: 'ETIMEDOUT', signal: null }, { status: 0, error: null, signal: null });
		const missing = classifyGuardRuns({ status: null, error: 'ENOENT', signal: null }, { status: null, error: 'ENOENT', signal: null });
		if (timedOut.ok || !timedOut.verdict.startsWith('exec-error') || missing.ok || !missing.verdict.startsWith('exec-error')) {
			throw new Error(`expected exec-error classification, got ${JSON.stringify({ timedOut, missing })}`);
		}

		// 6. Strict CLI arg parsing (IC-286) + --timeout, overlay containment & Windows spawn (IC-291)
		const cliOk = parseCliArgs(['--commit', 'abc1234', '--guard', 'node x.mjs', '--overlay', 'a.mjs', '--timeout', '5000']);
		if (cliOk.commit !== 'abc1234' || cliOk.guardCmd !== 'node x.mjs' || cliOk.overlays[0] !== 'a.mjs' || cliOk.timeoutMs !== 5000) {
			throw new Error(`unexpected parseCliArgs: ${JSON.stringify(cliOk)}`);
		}
		if (!parseCliArgs(['--help']).help) throw new Error('expected --help');
		for (const bad of [['--bogus'], ['--commit'], ['--guard', '--selftest'], ['--overlay'], ['--timeout', '0'], ['--timeout', 'abc'], ['pos']]) {
			let threw = false;
			try { parseCliArgs(bad); } catch { threw = true; }
			if (!threw) throw new Error(`expected parseCliArgs to reject ${JSON.stringify(bad)}`);
		}
		for (const badOverlay of ['../outside.js', '/etc/passwd']) {
			const resOv = proveGuard({ repoDir: tmp, commit: head, guardCmd: 'node test-guard.mjs', overlays: [badOverlay] });
			if (resOv.ok || !resOv.verdict.startsWith('unsafe-overlay')) {
				throw new Error(`expected unsafe-overlay for ${badOverlay}, got ${JSON.stringify(resOv)}`);
			}
		}
		const winNpm = resolveGuardSpawn(['npm', 'test'], 'win32', { execPath: 'C:\\Program Files\\nodejs\\node.exe', existsSync: () => true });
		const posixNpm = resolveGuardSpawn(['npm', 'test'], 'linux', { execPath: '/usr/bin/node', existsSync: () => false });
		if (winNpm.bin !== 'C:\\Program Files\\nodejs\\node.exe' || !winNpm.args[0].includes('npm-cli.js') || posixNpm.bin !== 'npm') {
			throw new Error(`unexpected resolveGuardSpawn results: ${JSON.stringify({ winNpm, posixNpm })}`);
		}

		// 7. Whole-cycle report verification (--from-report, IC-341)
		const outcomes = parseCycleReportItems([
			'## Results per item', '### IC-001', '- Verify: `npm test` -> partial (missing runner)', '- Status: blocked',
			'### IC-002', '- Status: done',
		].join('\n'));
		if (outcomes[0].verify !== '`npm test` -> partial (missing runner)' || outcomes[1].verify !== '' || outcomes[1].cwd !== '.') {
			throw new Error('expected raw Verify text scoped to its own result');
		}
		const stateDir = path.join(tmp, 'docs', 'improvement', 'cycles');
		fs.mkdirSync(stateDir, { recursive: true });
		fs.writeFileSync(path.join(tmp, 'other.mjs'), 'export const v = 2;\n');
		git(['add', 'other.mjs']);
		git(['commit', '-m', 'second commit']);
		const head2 = git(['rev-parse', 'HEAD']).trim();
		const backlogFile = path.join(tmp, 'docs', 'improvement', 'BACKLOG.md');
		fs.writeFileSync(backlogFile, [
			'# Improvement Backlog',
			'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
			'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
			`| IC-001 | P1 | 6.0 | Security | Fix safe flag | app.mjs:1; std: none: judgement; goal: none | S | done | 001 |`,
			`| IC-002 | P1 | 4.0 | New features | Coauthored check | other.mjs:1; std: none: judgement; goal: none | S | done | 001 |`,
		].join('\n'));
		const reportOkPath = path.join(stateDir, '001-2026-12-27.md');
		fs.writeFileSync(reportOkPath, [
			'# Improvement Cycle 001',
			'## Results per item',
			'### IC-001 Fix safe flag',
			`- Commit: \`${head}\` \`improve(Security): fix app\``,
			'- Scope: `app.mjs`, `test-guard.mjs`, `vacuous.mjs`',
			"- Guard: `git grep -qF 'safe = true' app.mjs`",
			'- Status: done',
			'### IC-002 Add coauthored check',
			`- Commit: \`${head2}\` \`improve(New features): add other\``,
			'- Scope: `other.mjs`',
			'- Guard: `node test-guard.mjs`',
			'- Status: done',
			'## After metrics vs baseline',
		].join('\n'));
		// Make head2 modify test-guard.mjs too so co-authored script skip-red-check is exercised
		fs.appendFileSync(path.join(tmp, 'test-guard.mjs'), '// v2\n');
		git(['add', 'test-guard.mjs']);
		git(['commit', '--amend', '--no-edit']);
		const head2Amended = git(['rev-parse', 'HEAD']).trim();
		fs.writeFileSync(reportOkPath, [
			'# Improvement Cycle 001',
			'## Results per item',
			'### IC-001 Fix safe flag',
			`- Commit: \`${head}\` \`improve(Security): fix app\``,
			'- Scope: `app.mjs`, `test-guard.mjs`, `vacuous.mjs`',
			"- Guard: `git grep -qF 'safe = true' app.mjs`",
			'- Status: done',
			'### IC-002 Add coauthored check',
			`- Commit: \`${head2Amended}\` \`improve(New features): add other\``,
			'- Scope: `other.mjs`, `test-guard.mjs`',
			'- Guard: `node test-guard.mjs`',
			'- Status: done',
			'## After metrics vs baseline',
		].join('\n'));
		const repOk = verifyCycleReport({ repoDir: tmp, reportPath: reportOkPath, backlogPath: backlogFile });
		if (!repOk.ok || repOk.checked !== 2 || repOk.passed !== 2
			|| repOk.items[0].guard.verdict !== 'proven-red-green'
			|| repOk.items[1].guard.verdict !== 'skipped-coauthored (passed on commit)') {
			throw new Error(`expected 2-commit verifyCycleReport pass, got ${JSON.stringify(repOk)}`);
		}
		const repMd = formatCycleVerificationMarkdown(repOk);
		if (!repMd.includes('IC-001') || !repMd.includes('IC-002') || !repMd.includes('Result: PASS (2/2 items verified)')) {
			throw new Error(`unexpected verifyCycleReport markdown: ${repMd}`);
		}

		// Negative A: out-of-scope file changed
		const repOosPath = path.join(stateDir, 'bad-scope.md');
		fs.writeFileSync(repOosPath, [
			'## Results per item',
			'### IC-001 Wrong scope',
			`- Commit: \`${head}\``,
			'- Scope: `only-this.mjs`',
			"- Guard: `git grep -qF 'safe = true' app.mjs`",
			'- Status: done',
		].join('\n'));
		const repOos = verifyCycleReport({ repoDir: tmp, reportPath: repOosPath });
		if (repOos.ok || repOos.items[0].scopeOk || !repOos.items[0].outOfScope.includes('app.mjs')) {
			throw new Error(`expected out-of-scope failure, got ${JSON.stringify(repOos)}`);
		}

		// Negative B: unsafe guard command in report
		const repUnsafePath = path.join(stateDir, 'bad-guard.md');
		fs.writeFileSync(repUnsafePath, [
			'## Results per item',
			'### IC-001 Unsafe guard',
			`- Commit: \`${head}\``,
			'- Scope: `app.mjs`, `test-guard.mjs`, `vacuous.mjs`',
			'- Guard: `node -e "process.exit(0)"`',
			'- Status: done',
		].join('\n'));
		const repUnsafe = verifyCycleReport({ repoDir: tmp, reportPath: repUnsafePath });
		if (repUnsafe.ok || !repUnsafe.items[0].guard.verdict.startsWith('unsafe-guard')) {
			throw new Error(`expected unsafe-guard failure, got ${JSON.stringify(repUnsafe)}`);
		}

		// Negative C (IC-347): done item missing - Commit: fails with missing-commit; missing/none Scope fails scopeOk
		const repNoCommitPath = path.join(stateDir, 'no-commit.md');
		fs.writeFileSync(repNoCommitPath, [
			'## Results per item',
			'### IC-001 Missing commit',
			'- Scope: `app.mjs`',
			"- Guard: `git grep -qF 'safe = true' app.mjs`",
			'- Status: done',
		].join('\n'));
		const repNoCommit = verifyCycleReport({ repoDir: tmp, reportPath: repNoCommitPath });
		if (repNoCommit.ok || repNoCommit.checked !== 1 || repNoCommit.items[0].guard.verdict !== 'missing-commit') {
			throw new Error(`expected missing-commit failure for done item without Commit, got ${JSON.stringify(repNoCommit)}`);
		}
		for (const scopeLine of ['- Scope: none', '']) {
			const repNoScopePath = path.join(stateDir, 'no-scope.md');
			fs.writeFileSync(repNoScopePath, [
				'## Results per item',
				'### IC-001 Missing scope',
				`- Commit: \`${head2Amended}\``,
				scopeLine,
				'- Guard: `node test-guard.mjs`',
				'- Status: done',
			].filter(Boolean).join('\n'));
			const repNoScope = verifyCycleReport({ repoDir: tmp, reportPath: repNoScopePath });
			if (repNoScope.ok || repNoScope.items[0].scopeOk || !formatCycleVerificationMarkdown(repNoScope).includes('missing scope')) {
				throw new Error(`expected missing scope failure (${scopeLine || 'omitted'}), got ${JSON.stringify(repNoScope)}`);
			}
		}

		// Negative D (IC-354): explicit missing --backlog throws; non-git/invalid worktree returns cleanly
		let missBlErr = '';
		try {
			verifyCycleReport({ repoDir: tmp, reportPath: reportOkPath, backlogPath: path.join(tmp, 'no-such-backlog.md') });
		} catch (e) {
			missBlErr = e.message;
		}
		if (!missBlErr.includes('backlog not found')) {
			throw new Error(`expected backlog not found error for explicit --backlog, got "${missBlErr}"`);
		}
		const nonGitDir = path.join(tmp, 'non-git-dir');
		fs.mkdirSync(nonGitDir, { recursive: true });
		const badWt = proveGuard({ repoDir: nonGitDir, commit: 'HEAD', guardCmd: 'git status' });
		if (badWt.ok || !badWt.verdict) {
			throw new Error(`expected clean failure on non-git proveGuard, got ${JSON.stringify(badWt)}`);
		}

		// IC-357: --from-report - Overlay:, failing co-authored guard, nonexistent commit, empty report, CLI subprocesses
		const repOverlayPath = path.join(stateDir, 'overlay.md');
		fs.writeFileSync(repOverlayPath, [
			'## Results per item',
			'### IC-001 Overlay proof',
			`- Commit: \`${head}\``,
			'- Scope: `app.mjs`, `test-guard.mjs`, `vacuous.mjs`',
			'- Overlay: `test-guard.mjs`',
			'- Guard: `node test-guard.mjs`',
			'- Status: done',
		].join('\n'));
		const repOverlay = verifyCycleReport({ repoDir: tmp, reportPath: repOverlayPath });
		if (!repOverlay.ok || repOverlay.items[0].guard.verdict !== 'proven-red-green') {
			throw new Error(`expected overlay proven-red-green, got ${JSON.stringify(repOverlay)}`);
		}

		// The same command must prove the cart fix but fail in the other package.
		const cart = 'apps/cart';
		const shop = 'apps/shop ui';
		fs.mkdirSync(path.join(tmp, cart), { recursive: true });
		fs.writeFileSync(path.join(tmp, cart, 'flag.txt'), 'off\n');
		git(['add', 'apps']);
		git(['commit', '-m', 'cart before fix']);
		fs.mkdirSync(path.join(tmp, shop));
		fs.writeFileSync(path.join(tmp, cart, 'flag.txt'), 'on\n');
		fs.writeFileSync(path.join(tmp, cart, 'check.mjs'), "import fs from 'node:fs'; process.exit(fs.readFileSync('flag.txt', 'utf8').trim() === 'on' ? 0 : 1);\n");
		fs.writeFileSync(path.join(tmp, shop, 'check.mjs'), 'process.exit(1);\n');
		git(['add', 'apps']);
		git(['commit', '-m', 'fix cart and add package guards']);
		const packagesHead = git(['rev-parse', 'HEAD']).trim();
		const packagesPath = path.join(stateDir, 'packages.md');
		const pkgItem = (id, field, guard = 'node check.mjs', scope = 'apps') =>
			`### IC-${id}\n- Commit: ${packagesHead}\n- Scope: ${scope}\n${field}\n- Guard: \`${guard}\`\n- Status: done`;
		const badFields = [
			'', '``', '`apps/cart', '`apps/cart` `apps/shop ui`', 'apps/cart, apps/shop ui', 'apps/cart\n- Guard cwd: apps/cart',
			'../apps', 'apps/../apps/cart', 'apps\\..\\cart', '/apps/cart', 'C:\\apps\\cart', 'C:apps', '\\\\server\\share',
			'apps/ghost', 'apps/cart/flag.txt', 'escape', 'escape/nested',
		].map((value) => `- Guard cwd: ${value}`);
		badFields.push('- Guard cwd apps/cart', '- Guard: npm test\n- Guard cwd: apps/cart');
		const outside = path.join(fixture, 'outside');
		fs.mkdirSync(path.join(outside, 'nested'), { recursive: true });
		fs.symlinkSync(outside, path.join(tmp, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
		const badItems = badFields.map((field, i) => pkgItem(610 + i, field, 'git diff'));
		fs.writeFileSync(packagesPath, [
			'## Results per item',
			pkgItem('003', '- Overlay: `apps/cart/check.mjs`\n- Guard cwd: `apps/cart`'),
			pkgItem('004', `- Guard cwd: ${shop}`),
			pkgItem('005', `- Guard cwd: ${cart}`, 'git grep -qF on flag.txt'),
			...badItems,
		].join('\r\n'));
		const packages = verifyCycleReport({ repoDir: tmp, reportPath: packagesPath });
		const [fixed, failing, functional] = packages.items;
		if (packages.passed !== 2 || packages.failed !== 1 + badItems.length || !fixed.scopeOk || fixed.fileCount !== 3
			|| fixed.cwd !== cart || fixed.guard.verdict !== 'proven-red-green' || failing.cwd !== shop
			|| failing.guard.verdict !== 'fail-on-commit' || functional.guard.verdict !== 'proven-red-green'
			|| !formatCycleVerificationMarkdown(packages).includes('`apps/shop ui`')
			|| packages.items.slice(3).some(({ guard }) => !guard.verdict.startsWith('unsafe-guard-cwd') || guard.postExit !== null)) {
			throw new Error(`unexpected package proofs: ${JSON.stringify(packages)}`);
		}
		const noParentDir = proveGuard({ repoDir: tmp, commit: packagesHead, cwd: shop, guardCmd: 'git diff' });
		if (!noParentDir.verdict.includes('pre-fix worktree') || noParentDir.postExit !== null) {
			throw new Error(`expected no guard without the pre-fix package: ${JSON.stringify(noParentDir)}`);
		}

		const repMissCommitPath = path.join(stateDir, 'miss-commit.md');
		fs.writeFileSync(repMissCommitPath, [
			'## Results per item',
			'### IC-004 Missing hash',
			'- Commit: `deadbeef1234`',
			'- Scope: `app.mjs`',
			"- Guard: `git grep -qF 'safe = true' app.mjs`",
			'- Status: done',
		].join('\n'));
		const repMissCommit = verifyCycleReport({ repoDir: tmp, reportPath: repMissCommitPath });
		if (repMissCommit.ok || repMissCommit.items[0].guard.verdict !== 'missing-commit') {
			throw new Error(`expected missing-commit for deadbeef1234, got ${JSON.stringify(repMissCommit)}`);
		}

		const repEmptyPath = path.join(stateDir, 'empty.md');
		fs.writeFileSync(repEmptyPath, '## Results per item\n## After metrics vs baseline\n');
		const repEmpty = verifyCycleReport({ repoDir: tmp, reportPath: repEmptyPath });
		if (repEmpty.ok || repEmpty.checked !== 0) {
			throw new Error(`expected empty report failure with checked=0, got ${JSON.stringify(repEmpty)}`);
		}

		const selfPath = fileURLToPath(import.meta.url);
		const repCliPassPath = path.join(stateDir, 'cli-pass.md');
		fs.writeFileSync(repCliPassPath, [
			'## Results per item',
			'### IC-002 CLI pass',
			`- Commit: \`${head2Amended}\``,
			'- Scope: `other.mjs`, `test-guard.mjs`',
			'- Guard: `node test-guard.mjs`',
			'- Status: done',
		].join('\n'));
		const cliPass = spawnSync(process.execPath, [selfPath, '--from-report', repCliPassPath, '--backlog', backlogFile, '--format', 'md'], { cwd: tmp, encoding: 'utf8' });
		if (cliPass.status !== 0 || !cliPass.stdout.includes('Result: PASS')) {
			throw new Error(`expected CLI PASS for --from-report, got status=${cliPass.status} stdout=${cliPass.stdout} stderr=${cliPass.stderr}`);
		}
		const cliOos = spawnSync(process.execPath, [selfPath, '--from-report', repNoCommitPath], { cwd: tmp, encoding: 'utf8' });
		if (cliOos.status !== 1) {
			throw new Error(`expected CLI exit 1 for failing report, got ${cliOos.status}`);
		}
		const cliMissBl = spawnSync(process.execPath, [selfPath, '--from-report', reportOkPath, '--backlog', path.join(tmp, 'missing-bl.md')], { cwd: tmp, encoding: 'utf8' });
		if (cliMissBl.status !== 1 || !cliMissBl.stderr.includes('error:')) {
			throw new Error(`expected CLI exit 1 with error: for missing --backlog, got status=${cliMissBl.status} stderr=${cliMissBl.stderr}`);
		}
		const cliUnk = spawnSync(process.execPath, [selfPath, '--unknown'], { cwd: tmp, encoding: 'utf8' });
		if (cliUnk.status !== 2) {
			throw new Error(`expected CLI exit 2 for --unknown, got ${cliUnk.status}`);
		}

		// CLI parsing for --from-report, --backlog, --format and invalid combos
		const repCli = parseCliArgs(['--from-report', 'r.md', '--backlog', 'b.md', '--format', 'md', '--timeout', '9000']);
		if (repCli.fromReport !== 'r.md' || repCli.backlogPath !== 'b.md' || repCli.format !== 'md' || repCli.timeoutMs !== 9000) {
			throw new Error(`unexpected --from-report CLI parse: ${JSON.stringify(repCli)}`);
		}
		const direct = parseCliArgs(['--commit', packagesHead, '--guard', 'node check.mjs', '--cwd', '.\\apps\\shop ui']);
		if (direct.cwd !== shop) throw new Error(`unexpected direct package: ${direct.cwd}`);
		for (const badRep of [
			['--from-report', 'r.md', '--guard', 'node x.mjs'],
			['--from-report', 'r.md', '--commit', 'abc1234'],
			['--from-report', 'r.md', '--cwd', cart], ['--guard', 'npm test', '--cwd', '../outside'],
			['--guard', 'npm test', '--cwd', cart, '--cwd', shop],
			['--backlog', 'b.md', '--guard', 'node x.mjs'],
			['--format', 'yaml'],
		]) {
			let threw = false;
			try { parseCliArgs(badRep); } catch { threw = true; }
			if (!threw) throw new Error(`expected parseCliArgs to reject ${JSON.stringify(badRep)}`);
		}

		// A tracked script would leave a marker if the planner executed a report command.
		fs.writeFileSync(path.join(tmp, 'test-guard.mjs'), "import fs from 'node:fs'; fs.writeFileSync('guard-ran', 'yes');\n");
		fs.writeFileSync(backlogFile, [
			'| IC-030 | P2 | 3 | Stability | Regression of IC-006 | regression of IC-007 | S | proposed | 003 |',
			'## Archive',
			'| IC-002 | P0 | 9 | Security | tracked guard | test-guard.mjs:1 | S | done | 001 |',
			'| IC-003 | P2 | 3 | Security | safety | a:1; goal: baseline safety | S | done | 002 |',
			'| IC-004 | P2 | 3 | Stability | essential | b:2; goal: Must not fail: checkout | S | done | 002 |',
		].join('\n'));
		const report = (cycle, items) => fs.writeFileSync(path.join(stateDir, `${cycle}-2026-12-28.md`),
			['## Results per item', ...items].join('\n'));
		const done = (id, guard, scope = 'other.mjs') => `### IC-${id}\n- Scope: ${scope}\n- Guard: \`${guard}\`\n- Status: done`;
		report('002', [
			done('003', 'test -e safety'), done('004', 'test -e essential'),
			done('005', 'test -e critical') + '\n- Risk: critical',
			done('006', 'test -e regressed'), done('007', 'test -e again'),
			done('008', 'test -e shared', '`old/*`'), done('009', 'npm install bad'),
			'### IC-010\n- Status: done', '### IC-011\n- Guard: npm test\n- Status: blocked',
			done('012', 'node untracked.mjs'), done('013', 'git diff --output=bad'),
		]);
		report('003', [
			done('014', 'test -e shared'), done('015', 'test -e renamed', 'new/file.mjs'),
			...Array.from({ length: 21 }, (_, i) => done(100 + i, `test -e recent${i}`, 'oldish/')),
		]);
		report('004', [done('400', 'npm test', 'old/')]);
		report('005', [done('500', 'npm test', 'old/')]);
		const planArgs = ['--plan', '--state', path.dirname(stateDir), '--before-cycle', '004'];
		const cliPlan = spawnSync(process.execPath, [selfPath, ...planArgs, '--changed', 'new/file.mjs', '--changed', '.\\old\\deleted.mjs'], { cwd: tmp, encoding: 'utf8' });
		if (cliPlan.status !== 0 || fs.existsSync(path.join(tmp, 'guard-ran'))) throw new Error(`expected read-only guard plan: ${cliPlan.stderr}`);
		const { selected, uncovered } = JSON.parse(cliPlan.stdout);
		const ranks = selected.map((guard) => guard.rankedBy).join(',');
		if (selected.length !== 20 || new Set(selected.map((guard) => guard.command)).size !== 20
			|| !ranks.startsWith('IC-015,IC-008,IC-003,IC-004,IC-005,IC-002,IC-006,IC-007,IC-100,')
			|| selected[1].ids.join(',') !== 'IC-014,IC-008' || !selected[1].reasons.includes('scope overlap: old/deleted.mjs')
			|| selected.at(-1).rankedBy !== 'IC-111') throw new Error(`unexpected guard ranking: ${cliPlan.stdout}`);
		const gaps = new Map(uncovered.map(({ id, reason }) => [id, reason]));
		if (gaps.size !== 14 || !gaps.get('IC-112')?.startsWith('cap:') || !gaps.get('IC-001')?.startsWith('cap:')
			|| gaps.get('IC-010') !== 'missing guard' || !gaps.get('IC-012')?.includes('not tracked')
			|| !gaps.get('IC-009')?.includes('not allow-listed') || !gaps.get('IC-013')?.includes('writes files')) {
			throw new Error(`unexpected guard gaps: ${cliPlan.stdout}`);
		}
		report('006', [
			pkgItem('601', '- Guard cwd: `./apps/cart/`', 'node check.mjs', 'other.mjs'),
			pkgItem('602', '- Guard cwd: apps\\cart', 'node check.mjs', cart),
			pkgItem('603', `- Guard cwd: ${shop}`),
			pkgItem('604', `- Guard cwd: ${cart}`, 'node test-guard.mjs'),
			...badItems,
		]);
		const packagePlan = spawnSync(process.execPath, [selfPath, '--plan', '--state', path.dirname(stateDir), '--before-cycle', '007', '--changed', 'apps/cart/flag.txt'], { cwd: tmp, encoding: 'utf8' });
		if (packagePlan.status !== 0) throw new Error(`package plan failed: ${packagePlan.stderr}`);
		const plan = JSON.parse(packagePlan.stdout);
		const contexts = plan.selected.filter(({ command }) => command === 'node check.mjs');
		if (contexts.length !== 2 || contexts[0].cwd !== cart || contexts[0].rankedBy !== 'IC-602'
			|| contexts[0].ids.join(',') !== 'IC-601,IC-602' || contexts[1].cwd !== shop
			|| !plan.selected.some(({ cwd, command }) => cwd === '.' && command === 'node test-guard.mjs')
			|| !plan.uncovered.some(({ id, cwd, reason }) => id === 'IC-604' && cwd === cart && reason.includes('not tracked'))
			|| badItems.some((_, i) => !plan.uncovered.some(({ id, reason }) => id === `IC-${610 + i}` && reason.startsWith('unsafe guard cwd:')))) {
			throw new Error(`unexpected package plan: ${packagePlan.stdout}`);
		}
		for (const invalid of [
			['--plan'], ['--state', tmp], ['--guard', 'npm test', '--changed', 'a'], ['--before-cycle', '004'],
			[...planArgs, '--cwd', cart],
			[...planArgs, '--from-report', 'r.md'], [...planArgs, '--guard', 'npm test'], [...planArgs, '--selftest'],
			[...planArgs, '--changed', '../outside'], [...planArgs, '--changed', 'C:\\outside'],
			['--plan', '--state', tmp, '--before-cycle', '4'],
		]) {
			let threw = false;
			try { parseCliArgs(invalid); } catch { threw = true; }
			if (!threw) throw new Error(`expected invalid plan arguments: ${JSON.stringify(invalid)}`);
		}

		console.log('prove-guard selftest OK: allow-list, overlay red-green, grep red-green, vacuous detection, exec-error, from-report cycle proof, package cwd, read-only guard plan');
	} finally {
		fs.rmSync(fixture, { recursive: true, force: true });
	}
}

const PROVE_USAGE = 'usage: node scripts/prove-guard.mjs (--commit <hash> --guard "<cmd>" [--cwd <repo-relative-dir>] [--overlay <file>] | --from-report <path> [--backlog <path>]) [--format json|md] [--timeout <ms>] | --plan --state <dir> --before-cycle <NNN> [--changed <repo-relative-path>]... | --selftest | --help';

export function parseCliArgs(args) {
	const planning = args.includes('--plan');
	const opts = planning ? { changed: [] } : { commit: 'HEAD', seenCommit: false, guardCmd: '', overlays: [], fromReport: '', backlogPath: '', format: 'json', timeoutMs: DEFAULT_TIMEOUT_MS, selftest: false, help: false };
	const requireVal = (flag, idx) => {
		const v = args[idx + 1];
		if (!v || v.startsWith('-')) throw new Error(`option ${flag} requires a value`);
		return v;
	};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '-h' || a === '--help') opts.help = true;
		else if (planning) {
			if (a === '--plan' && !opts.plan) opts.plan = true;
			else if (a === '--state' && !opts.stateDir) opts.stateDir = requireVal(a, i++);
			else if (a === '--before-cycle' && !opts.beforeCycle) {
				opts.beforeCycle = requireVal(a, i++);
				if (!/^\d{3}$/.test(opts.beforeCycle) || opts.beforeCycle === '000') throw new Error('--before-cycle must be 001–999');
			} else if (a === '--changed') {
				const file = normRel(requireVal(a, i++));
				if (!file || /^(?:\/|[a-z]:)|[\0\r\n]/i.test(file) || file.split('/').some((part) => part === '..' || part === '.')) {
					throw new Error('--changed requires a repo-relative path');
				}
				opts.changed.push(file);
			} else throw new Error(`invalid or repeated option for --plan: ${a}`);
		}
		else if (a === '--selftest') opts.selftest = true;
		else if (a === '--commit') { opts.commit = requireVal(a, i); opts.seenCommit = true; i++; }
		else if (a === '--guard') { opts.guardCmd = requireVal(a, i); i++; }
		else if (a === '--cwd') {
			if (opts.cwd) throw new Error('duplicate --cwd');
			opts.cwd = normalizeGuardCwd(requireVal(a, i++));
			if (!opts.cwd) throw new Error('--cwd requires a repo-relative directory');
		}
		else if (a === '--overlay') { opts.overlays.push(requireVal(a, i)); i++; }
		else if (a === '--from-report') { opts.fromReport = requireVal(a, i); i++; }
		else if (a === '--backlog') { opts.backlogPath = requireVal(a, i); i++; }
		else if (a === '--format') {
			const fmt = requireVal(a, i);
			if (fmt !== 'json' && fmt !== 'md') throw new Error('--format must be json or md');
			opts.format = fmt;
			i++;
		}
		else if (a === '--timeout') {
			const raw = requireVal(a, i);
			const n = Number(raw);
			if (!/^\d+$/.test(raw) || !Number.isInteger(n) || n < 1) throw new Error('--timeout must be a positive integer (ms)');
			opts.timeoutMs = n;
			i++;
		}
		else if (a.startsWith('-')) throw new Error(`unknown option: ${a}`);
		else throw new Error(`unexpected argument: ${a}`);
	}
	if (planning && !opts.help && (!opts.stateDir || !opts.beforeCycle)) throw new Error('--plan requires --state and --before-cycle');
	if (opts.cwd && (!opts.guardCmd || opts.fromReport || opts.selftest)) throw new Error('--cwd requires a direct --guard');
	if (opts.fromReport && (opts.seenCommit || opts.guardCmd || opts.overlays.length > 0)) {
		throw new Error('cannot combine --from-report with --commit, --guard, or --overlay');
	}
	if (opts.backlogPath && !opts.fromReport) {
		throw new Error('--backlog requires --from-report');
	}
	return opts;
}

function main() {
	let opts;
	try {
		opts = parseCliArgs(process.argv.slice(2));
	} catch (err) {
		process.stderr.write(`error: ${err.message}\n${PROVE_USAGE}\n`);
		process.exit(2);
	}
	if (opts.help) {
		console.log(PROVE_USAGE);
		return;
	}
	if (opts.selftest) {
		runSelftest();
		return;
	}
	if (opts.plan) {
		try {
			console.log(JSON.stringify(planGuards(opts), null, 2));
		} catch (err) {
			process.stderr.write(`error: ${err.message}\n`);
			process.exitCode = 1;
		}
		return;
	}
	if (opts.fromReport) {
		try {
			const res = verifyCycleReport({ repoDir: process.cwd(), reportPath: opts.fromReport, backlogPath: opts.backlogPath || null, timeoutMs: opts.timeoutMs });
			console.log(opts.format === 'md' ? formatCycleVerificationMarkdown(res) : JSON.stringify(res, null, 2));
			process.exit(res.ok ? 0 : 1);
		} catch (err) {
			process.stderr.write(`error: ${err.message}\n`);
			process.exit(1);
		}
	}
	if (!opts.guardCmd) {
		process.stderr.write(`error: --guard "<cmd>" or --from-report <path> is required\n${PROVE_USAGE}\n`);
		process.exit(2);
	}
	try {
		const res = proveGuard({ repoDir: process.cwd(), commit: opts.commit, guardCmd: opts.guardCmd, cwd: opts.cwd, overlays: opts.overlays, timeoutMs: opts.timeoutMs });
		console.log(opts.format === 'md' ? `${res.ok ? 'PASS' : 'FAIL'}: ${res.verdict} (cwd: \`${res.cwd}\`)` : JSON.stringify(res, null, 2));
		process.exit(res.ok ? 0 : 1);
	} catch (err) {
		process.stderr.write(`error: ${err.message}\n`);
		process.exit(1);
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
