#!/usr/bin/env node
// Red-green regression guard prover (Node 18+, zero deps).
// Verifies a Phase 5 allow-listed Guard command fails on pre-fix <commit>~1 (with optional test/guard overlay)
// and passes on <commit> inside disposable detached git worktrees.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateDiff, normRel, parseNumstat } from './check-diff-budget.mjs';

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
	if (FORBIDDEN_METACHARS.test(cmd)) return { safe: false, reason: 'shell metacharacters forbidden' };
	const tokens = tokenizeCommand(cmd);
	if (!tokens || tokens.length === 0) return { safe: false, reason: 'unparseable guard' };

	const [bin, arg1, arg2] = tokens;
	if (bin === 'sh' || bin === 'node') {
		if (!arg1 || arg1.startsWith('-')) return { safe: false, reason: `${bin} flags (e.g. -c/-e) forbidden` };
		const tracked = spawnSync('git', ['ls-files', '--error-unmatch', '--', arg1], { cwd, encoding: 'utf8' });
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
		if (fs.existsSync(full)) {
			if (fs.lstatSync(full).isSymbolicLink()) return null;
			const realFull = fs.realpathSync(full);
			if (realFull !== realBase && !realFull.startsWith(prefix)) return null;
			return realFull;
		}
		return full;
	} catch {
		return null;
	}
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

export function proveGuard({ repoDir, commit, guardCmd, overlays = [], timeoutMs = DEFAULT_TIMEOUT_MS }) {
	const check = isGuardSafe(guardCmd, repoDir);
	if (!check.safe) {
		return { ok: false, verdict: `unsafe-guard (${check.reason})`, preExit: null, postExit: null };
	}
	const parentCheck = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${commit}~1^{commit}`], { cwd: repoDir, encoding: 'utf8' });
	if (parentCheck.status !== 0) {
		return { ok: false, verdict: 'no-parent-commit', preExit: null, postExit: null };
	}
	// Reject lexically invalid overlay paths before creating disposable git worktrees.
	for (const rel of overlays) {
		const norm = String(rel || '').replace(/\\/g, '/');
		if (!norm || path.isAbsolute(norm) || /^[A-Za-z]:/.test(norm) || norm.split('/').includes('..')) {
			return { ok: false, verdict: `unsafe-overlay (${rel})`, preExit: null, postExit: null };
		}
	}

	const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-prove-guard-'));
	const preDir = path.join(tmpRoot, 'pre');
	const postDir = path.join(tmpRoot, 'post');
	try {
		try {
			execFileSync('git', ['worktree', 'add', '--detach', preDir, `${commit}~1`], { cwd: repoDir, stdio: 'pipe' });
			execFileSync('git', ['worktree', 'add', '--detach', postDir, commit], { cwd: repoDir, stdio: 'pipe' });
		} catch (err) {
			const msg = String(err.message || err).split(/\r?\n/)[0].slice(0, 120);
			return { ok: false, verdict: `worktree-error (${msg})`, preExit: null, postExit: null };
		}

		// Overlay co-authored test/guard files from <commit> onto <commit>~1 when requested.
		for (const rel of overlays) {
			const src = resolveSafeOverlay(postDir, rel);
			const dst = resolveSafeOverlay(preDir, rel);
			if (!src || !dst) {
				return { ok: false, verdict: `unsafe-overlay (${rel})`, preExit: null, postExit: null };
			}
			if (!fs.existsSync(src)) {
				return { ok: false, verdict: `overlay-missing (${rel})`, preExit: null, postExit: null };
			}
			fs.mkdirSync(path.dirname(dst), { recursive: true });
			const realPre = fs.realpathSync(preDir);
			const realDstDir = fs.realpathSync(path.dirname(dst));
			const prePref = realPre.endsWith(path.sep) ? realPre : realPre + path.sep;
			if (realDstDir !== realPre && !realDstDir.startsWith(prePref)) {
				return { ok: false, verdict: `unsafe-overlay (${rel})`, preExit: null, postExit: null };
			}
			fs.copyFileSync(src, dst);
		}

		const pre = runTokens(check.tokens, preDir, timeoutMs);
		const post = runTokens(check.tokens, postDir, timeoutMs);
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
		st = fs.statSync(filePath);
	} catch (e) {
		throw new Error(`${label} not found: ${filePath} (${e.message})`);
	}
	if (!st.isFile()) throw new Error(`${label} is not a regular file: ${filePath}`);
	if (st.size > MAX_REPORT_BYTES) throw new Error(`${label} exceeds 2 MiB size limit (${st.size} bytes)`);
	return fs.readFileSync(filePath, 'utf8');
}

export function parseCycleReportItems(markdown) {
	const lines = String(markdown || '').replace(/\r/g, '').split('\n');
	let inResults = false;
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
			cur = { id: head[1].toUpperCase(), title: head[2].trim(), commit: '', scope: [], guard: '', overlays: [], status: '' };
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
		const guardM = /^-\s+Guard:\s*(.+)$/i.exec(line);
		if (guardM) {
			cur.guard = stripOuterBackticks(guardM[1]);
			continue;
		}
		const statusM = /^-\s+Status:\s*(.+)$/i.exec(line);
		if (statusM) {
			const sm = /^([a-z-]+)/i.exec(statusM[1].trim());
			cur.status = sm ? sm[1].toLowerCase() : '';
		}
	}
	if (cur) items.push(cur);
	return items;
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

function verifyGuardAtCommit({ repoDir, commit, tokens, timeoutMs }) {
	const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-prove-post-'));
	const postDir = path.join(tmpRoot, 'post');
	try {
		try {
			execFileSync('git', ['worktree', 'add', '--detach', postDir, commit], { cwd: repoDir, stdio: 'pipe' });
		} catch (err) {
			const msg = String(err.message || err).split(/\r?\n/)[0].slice(0, 120);
			return { ok: false, verdict: `worktree-error (${msg})`, preExit: null, postExit: null };
		}
		const post = runTokens(tokens, postDir, timeoutMs);
		if (post.error || post.signal) {
			const why = post.error || post.signal;
			return { ok: false, verdict: `exec-error (${why})`, preExit: null, postExit: post.status };
		}
		if (post.status !== 0) {
			return { ok: false, verdict: 'fail-on-commit', preExit: null, postExit: post.status };
		}
		return { ok: true, verdict: 'skipped-coauthored (passed on commit)', preExit: null, postExit: post.status };
	} finally {
		if (fs.existsSync(postDir)) {
			spawnSync('git', ['worktree', 'remove', '--force', postDir], { cwd: repoDir, stdio: 'pipe' });
		}
		fs.rmSync(tmpRoot, { recursive: true, force: true });
	}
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
		if (!item.commit) {
			results.push({
				id: item.id,
				commit: '',
				effort,
				fileCount: 0,
				totalLines: 0,
				scopeOk: false,
				missingScope: item.scope.length === 0,
				outOfScope: [],
				warnings: ['missing - Commit: field'],
				guardCmd: item.guard,
				guard: { ok: false, verdict: 'missing-commit', preExit: null, postExit: null },
				ok: false,
			});
			continue;
		}
		const rev = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${item.commit}^{commit}`], { cwd: repoDir, encoding: 'utf8' });
		if (rev.status !== 0) {
			results.push({
				id: item.id,
				commit: item.commit,
				effort,
				fileCount: 0,
				totalLines: 0,
				scopeOk: false,
				missingScope: item.scope.length === 0,
				outOfScope: [],
				warnings: [`commit not found: ${item.commit}`],
				guardCmd: item.guard,
				guard: { ok: false, verdict: 'missing-commit', preExit: null, postExit: null },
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

		let guard;
		const safeCheck = isGuardSafe(item.guard, repoDir);
		if (!safeCheck.safe) {
			guard = { ok: false, verdict: `unsafe-guard (${safeCheck.reason})`, preExit: null, postExit: null };
		} else {
			const isScriptGuard = (safeCheck.tokens[0] === 'node' || safeCheck.tokens[0] === 'sh') && safeCheck.tokens[1];
			const scriptNorm = isScriptGuard ? normRel(safeCheck.tokens[1]) : '';
			const coauthored = Boolean(scriptNorm && entries.some((e) => e.file === scriptNorm) && item.overlays.length === 0);
			guard = coauthored
				? verifyGuardAtCommit({ repoDir, commit: item.commit, tokens: safeCheck.tokens, timeoutMs })
				: proveGuard({ repoDir, commit: item.commit, guardCmd: item.guard, overlays: item.overlays, timeoutMs });
		}

		results.push({
			id: item.id,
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
		'| ID | Commit | Scope | Diff | Guard | Result |',
		`|----|--------|-------|------|-------|--------|`,
	];
	for (const r of summary.items) {
		const scopeCol = r.scopeOk
			? 'ok'
			: (r.missingScope ? 'missing scope' : `out-of-scope (${r.outOfScope.join(', ')})`);
		const diffCol = `${r.fileCount} files / ${r.totalLines} lines (${r.effort})`;
		const guardCol = r.guard?.verdict || 'unknown';
		const resCol = r.ok ? 'PASS' : 'FAIL';
		lines.push(`| ${r.id} | \`${r.commit}\` | ${scopeCol} | ${diffCol} | ${guardCol} | ${resCol} |`);
	}
	if (summary.advisoryWarnings.length > 0) {
		lines.push('', `Advisory budget notes: ${summary.advisoryWarnings.join('; ')}`);
	}
	lines.push('', `Result: ${summary.ok ? 'PASS' : 'FAIL'} (${summary.passed}/${summary.checked} items verified)`);
	return lines.join('\n');
}

function runSelftest() {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-prove-selftest-'));
	try {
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
		if (!proven.ok || proven.verdict !== 'proven-red-green') {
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

		fs.writeFileSync(path.join(tmp, 'bad-guard.mjs'), 'process.exit(1);\n');
		git(['add', 'bad-guard.mjs']);
		git(['commit', '-m', 'add failing guard']);
		const badHead = git(['rev-parse', 'HEAD']).trim();
		const repFailCoPath = path.join(stateDir, 'fail-co.md');
		fs.writeFileSync(repFailCoPath, [
			'## Results per item',
			'### IC-003 Fail coauthored',
			`- Commit: \`${badHead}\``,
			'- Scope: `bad-guard.mjs`',
			'- Guard: `node bad-guard.mjs`',
			'- Status: done',
		].join('\n'));
		const repFailCo = verifyCycleReport({ repoDir: tmp, reportPath: repFailCoPath });
		if (repFailCo.ok || repFailCo.items[0].guard.verdict !== 'fail-on-commit') {
			throw new Error(`expected fail-on-commit for failing co-authored guard, got ${JSON.stringify(repFailCo)}`);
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
		for (const badRep of [
			['--from-report', 'r.md', '--guard', 'node x.mjs'],
			['--from-report', 'r.md', '--commit', 'abc1234'],
			['--backlog', 'b.md', '--guard', 'node x.mjs'],
			['--format', 'yaml'],
		]) {
			let threw = false;
			try { parseCliArgs(badRep); } catch { threw = true; }
			if (!threw) throw new Error(`expected parseCliArgs to reject ${JSON.stringify(badRep)}`);
		}

		console.log('prove-guard selftest OK: allow-list, overlay red-green, grep red-green, vacuous detection, exec-error, from-report cycle proof');
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
}

const PROVE_USAGE = 'usage: node scripts/prove-guard.mjs (--commit <hash> --guard "<cmd>" [--overlay <file>] | --from-report <path> [--backlog <path>] [--format json|md]) [--timeout <ms>] | --selftest | --help';

export function parseCliArgs(args) {
	const opts = { commit: 'HEAD', seenCommit: false, guardCmd: '', overlays: [], fromReport: '', backlogPath: '', format: 'json', timeoutMs: DEFAULT_TIMEOUT_MS, selftest: false, help: false };
	const requireVal = (flag, idx) => {
		const v = args[idx + 1];
		if (!v || v.startsWith('-')) throw new Error(`option ${flag} requires a value`);
		return v;
	};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--selftest') opts.selftest = true;
		else if (a === '-h' || a === '--help') opts.help = true;
		else if (a === '--commit') { opts.commit = requireVal(a, i); opts.seenCommit = true; i++; }
		else if (a === '--guard') { opts.guardCmd = requireVal(a, i); i++; }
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
		const res = proveGuard({ repoDir: process.cwd(), commit: opts.commit, guardCmd: opts.guardCmd, overlays: opts.overlays, timeoutMs: opts.timeoutMs });
		console.log(opts.format === 'md' ? `${res.ok ? 'PASS' : 'FAIL'}: ${res.verdict}` : JSON.stringify(res, null, 2));
		process.exit(res.ok ? 0 : 1);
	} catch (err) {
		process.stderr.write(`error: ${err.message}\n`);
		process.exit(1);
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
