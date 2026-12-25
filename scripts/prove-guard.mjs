#!/usr/bin/env node
// Red-green regression guard prover (Node 18+, zero deps).
// Verifies a Phase 5 allow-listed Guard command fails on pre-fix <commit>~1 (with optional test/guard overlay)
// and passes on <commit> inside disposable detached git worktrees.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FORBIDDEN_METACHARS = /[;&|<>`$\r\n]/;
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

	const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-prove-guard-'));
	const preDir = path.join(tmpRoot, 'pre');
	const postDir = path.join(tmpRoot, 'post');
	try {
		execFileSync('git', ['worktree', 'add', '--detach', preDir, `${commit}~1`], { cwd: repoDir, stdio: 'pipe' });
		execFileSync('git', ['worktree', 'add', '--detach', postDir, commit], { cwd: repoDir, stdio: 'pipe' });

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

function runSelftest() {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-prove-selftest-'));
	try {
		const git = (args) => execFileSync('git', args, { cwd: tmp, stdio: 'pipe', encoding: 'utf8' });
		git(['init']);
		git(['config', 'user.email', 'test@example.com']);
		git(['config', 'user.name', 'Test']);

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

		console.log('prove-guard selftest OK: allow-list, overlay red-green, grep red-green, vacuous detection, exec-error');
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
}

const PROVE_USAGE = 'usage: node scripts/prove-guard.mjs --commit <hash> --guard "<cmd>" [--overlay <file>] [--timeout <ms>] | --selftest | --help';

export function parseCliArgs(args) {
	const opts = { commit: 'HEAD', guardCmd: '', overlays: [], timeoutMs: DEFAULT_TIMEOUT_MS, selftest: false, help: false };
	const requireVal = (flag, idx) => {
		const v = args[idx + 1];
		if (!v || v.startsWith('-')) throw new Error(`option ${flag} requires a value`);
		return v;
	};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--selftest') opts.selftest = true;
		else if (a === '-h' || a === '--help') opts.help = true;
		else if (a === '--commit') { opts.commit = requireVal(a, i); i++; }
		else if (a === '--guard') { opts.guardCmd = requireVal(a, i); i++; }
		else if (a === '--overlay') { opts.overlays.push(requireVal(a, i)); i++; }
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
	if (!opts.guardCmd) {
		process.stderr.write(`error: --guard "<cmd>" is required\n${PROVE_USAGE}\n`);
		process.exit(2);
	}
	const res = proveGuard({ repoDir: process.cwd(), commit: opts.commit, guardCmd: opts.guardCmd, overlays: opts.overlays, timeoutMs: opts.timeoutMs });
	console.log(JSON.stringify(res, null, 2));
	process.exit(res.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
