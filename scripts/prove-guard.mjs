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
		return { safe: true, tokens };
	}
	return { safe: false, reason: `leading command "${bin}" not allow-listed` };
}

function runTokens(tokens, cwd) {
	const bin = tokens[0] === 'node' ? process.execPath : tokens[0];
	const res = spawnSync(bin, tokens.slice(1), { cwd, encoding: 'utf8', timeout: 30000 });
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

export function proveGuard({ repoDir, commit, guardCmd, overlays = [] }) {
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
			const src = path.join(postDir, rel);
			const dst = path.join(preDir, rel);
			if (!fs.existsSync(src)) {
				return { ok: false, verdict: `overlay-missing (${rel})`, preExit: null, postExit: null };
			}
			fs.mkdirSync(path.dirname(dst), { recursive: true });
			fs.copyFileSync(src, dst);
		}

		const pre = runTokens(check.tokens, preDir);
		const post = runTokens(check.tokens, postDir);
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
			'grep a app.mjs; rm -rf .',
			'node untracked.mjs',
		];
		for (const u of unsafeCases) {
			if (isGuardSafe(u, tmp).safe) throw new Error(`unsafe guard accepted: ${u}`);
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

		// 6. Strict CLI arg parsing (IC-286)
		const cliOk = parseCliArgs(['--commit', 'abc1234', '--guard', 'node x.mjs', '--overlay', 'a.mjs']);
		if (cliOk.commit !== 'abc1234' || cliOk.guardCmd !== 'node x.mjs' || cliOk.overlays[0] !== 'a.mjs') {
			throw new Error(`unexpected parseCliArgs: ${JSON.stringify(cliOk)}`);
		}
		if (!parseCliArgs(['--help']).help) throw new Error('expected --help');
		for (const bad of [['--bogus'], ['--commit'], ['--guard', '--selftest'], ['--overlay'], ['pos']]) {
			let threw = false;
			try { parseCliArgs(bad); } catch { threw = true; }
			if (!threw) throw new Error(`expected parseCliArgs to reject ${JSON.stringify(bad)}`);
		}

		console.log('prove-guard selftest OK: allow-list, overlay red-green, grep red-green, vacuous detection, exec-error');
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
}

const PROVE_USAGE = 'usage: node scripts/prove-guard.mjs --commit <hash> --guard "<cmd>" [--overlay <file>] | --selftest | --help';

export function parseCliArgs(args) {
	const opts = { commit: 'HEAD', guardCmd: '', overlays: [], selftest: false, help: false };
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
	const res = proveGuard({ repoDir: process.cwd(), commit: opts.commit, guardCmd: opts.guardCmd, overlays: opts.overlays });
	console.log(JSON.stringify(res, null, 2));
	process.exit(res.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
