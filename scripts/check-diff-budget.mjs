#!/usr/bin/env node
// Anti-tangle diff-budget, scope & untracked-leftover checker for Phase 4 commits (Node 18+, zero deps).
// Evaluates git diff --numstat (and optional git status untracked files) against Effort (S|M|L) caps and Scope paths.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const GIT_TIMEOUT_MS = 5000;

export const EFFORT_BUDGETS = {
	S: { maxLines: 250, maxFiles: 3 },
	M: { maxLines: 700, maxFiles: 8 },
	L: { maxLines: 1500, maxFiles: 20 },
};

export function normRel(p) {
	return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/');
}

export function parseNumstat(text) {
	const entries = [];
	for (const line of String(text || '').split(/\r?\n/)) {
		if (!line.trim()) continue;
		const parts = line.split('\t');
		if (parts.length < 3) continue;
		const added = parts[0] === '-' ? 0 : Number(parts[0]) || 0;
		const deleted = parts[1] === '-' ? 0 : Number(parts[1]) || 0;
		const file = normRel(parts.slice(2).join('\t'));
		entries.push({ file, added, deleted, total: added + deleted, binary: parts[0] === '-' });
	}
	return entries;
}

export function matchesScope(file, scopeList) {
	const nf = normRel(file);
	return scopeList.some((raw) => {
		const s = normRel(raw).replace(/\/$/, '');
		if (!s) return false;
		if (s.endsWith('/*')) return nf.startsWith(s.slice(0, -1));
		return nf === s || nf.startsWith(`${s}/`);
	});
}

export function parseUntrackedPorcelain(text) {
	const raw = String(text || '');
	if (!raw) return [];
	const out = [];
	if (raw.includes('\0')) {
		const parts = raw.split('\0');
		for (let i = 0; i < parts.length; i++) {
			const entry = parts[i];
			if (!entry) continue;
			const code = entry.slice(0, 2);
			if (code === '??' && entry[2] === ' ') {
				out.push(normRel(entry.slice(3)));
			} else if (code.includes('R') || code.includes('C')) {
				// In -z mode, rename/copy entries are followed by a second NUL-delimited original path.
				i++;
			}
		}
		return out;
	}
	for (const line of raw.split(/\r?\n/)) {
		if (!line.startsWith('?? ')) continue;
		const p = line.slice(3).trim();
		if (p) out.push(normRel(p));
	}
	return out;
}

export function evaluateDiff({
	entries,
	effort = 'S',
	scope = [],
	statePrefix = 'docs/improvement/',
	untracked = [],
	preexistingUntracked = [],
	requireScope = false,
}) {
	const tier = EFFORT_BUDGETS[effort];
	if (!tier) throw new Error(`invalid effort "${effort}" (expected S, M, or L)`);
	const normPrefix = normRel(statePrefix).replace(/\/?$/, '/');
	const filtered = entries.filter((e) => !e.file.startsWith(normPrefix));
	const totalLines = filtered.reduce((acc, e) => acc + e.total, 0);
	const fileCount = filtered.length;
	const outOfScope = scope.length
		? filtered.filter((e) => !matchesScope(e.file, scope)).map((e) => e.file)
		: (requireScope && filtered.length > 0 ? filtered.map((e) => e.file) : []);
	const preSet = new Set(preexistingUntracked.map((p) => normRel(p)).filter(Boolean));
	const leftoverUntracked = untracked
		.map((p) => normRel(p))
		.filter((p) => p && !p.startsWith(normPrefix) && !preSet.has(p))
		.filter((p) => (scope.length ? !matchesScope(p, scope) : true));
	const warnings = [];
	if (requireScope && scope.length === 0 && filtered.length > 0) {
		warnings.push('missing required Scope declaration');
	}
	if (totalLines > tier.maxLines) {
		warnings.push(`diff churn ${totalLines} lines exceeds Effort ${effort} cap (${tier.maxLines})`);
	}
	if (fileCount > tier.maxFiles) {
		warnings.push(`changed file count ${fileCount} exceeds Effort ${effort} cap (${tier.maxFiles})`);
	}
	return {
		ok: outOfScope.length === 0 && leftoverUntracked.length === 0 && warnings.length === 0,
		effort,
		budget: tier,
		fileCount,
		totalLines,
		files: filtered.map((e) => e.file),
		outOfScope,
		leftoverUntracked,
		warnings,
	};
}

export function buildGitDiffArgs(staged, base = 'HEAD') {
	return staged ? ['diff', '--cached', '--no-renames', '--numstat'] : ['diff', '--no-renames', '--numstat', base];
}

export function buildGitStatusArgs() {
	return ['status', '--porcelain=v1', '-z', '-uall'];
}

export function buildGitExecOpts() {
	return { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: GIT_TIMEOUT_MS };
}

function runSelftest() {
	const numstat = [
		'12\t3\tsrc/app.js',
		'40\t5\tdocs/improvement/BACKLOG.md',
		'8\t2\ttests/app.test.js',
	].join('\n');
	const entries = parseNumstat(numstat);
	const pass = evaluateDiff({ entries, effort: 'S', scope: ['src/app.js', 'tests/app.test.js'] });
	if (!pass.ok || pass.fileCount !== 2 || pass.totalLines !== 25) {
		throw new Error(`expected pass on clean S diff, got ${JSON.stringify(pass)}`);
	}

	const oos = evaluateDiff({ entries, effort: 'S', scope: ['src/app.js'] });
	if (oos.ok || oos.outOfScope.length !== 1 || oos.outOfScope[0] !== 'tests/app.test.js') {
		throw new Error(`expected out-of-scope failure, got ${JSON.stringify(oos)}`);
	}

	const bloatEntries = parseNumstat('260\t10\tsrc/app.js');
	const bloat = evaluateDiff({ entries: bloatEntries, effort: 'S', scope: ['src/app.js'] });
	if (bloat.ok || bloat.warnings.length !== 1 || !bloat.warnings[0].includes('exceeds Effort S cap')) {
		throw new Error(`expected churn warning on runaway S diff, got ${JSON.stringify(bloat)}`);
	}

	const dirScope = evaluateDiff({ entries, effort: 'M', scope: ['src', 'tests/*'] });
	if (!dirScope.ok) {
		throw new Error(`expected directory/glob scope pass, got ${JSON.stringify(dirScope)}`);
	}

	const empty = evaluateDiff({ entries: [], effort: 'S', scope: ['src/app.js'] });
	if (!empty.ok || empty.fileCount !== 0) {
		throw new Error(`expected clean no-op pass, got ${JSON.stringify(empty)}`);
	}
	if (!buildGitDiffArgs(true).includes('--no-renames') || !buildGitDiffArgs(false, 'HEAD').includes('--no-renames')) {
		throw new Error('expected --no-renames in git diff args (IC-256)');
	}
	const statusArgs = buildGitStatusArgs();
	if (!statusArgs.includes('--porcelain=v1') || !statusArgs.includes('-z') || !statusArgs.includes('-uall')) {
		throw new Error(`expected --porcelain=v1 -z -uall in status args, got ${JSON.stringify(statusArgs)}`);
	}
	const zPorcelain = ' M src/app.js\0R  new.js\0?? decoy.txt\0?? tmp/debug log.txt\0?? docs/improvement/.audit-active\0?? local-notes.md\0?? tests/new.test.js\0';
	const parsedZ = parseUntrackedPorcelain(zPorcelain);
	if (parsedZ.length !== 4 || parsedZ.includes('decoy.txt') || !parsedZ.includes('tmp/debug log.txt')) {
		throw new Error(`unexpected -z porcelain parse: ${JSON.stringify(parsedZ)}`);
	}
	const parsedLines = parseUntrackedPorcelain(' M src/app.js\n?? scratch.sh\n');
	if (parsedLines.length !== 1 || parsedLines[0] !== 'scratch.sh') {
		throw new Error(`unexpected line porcelain parse: ${JSON.stringify(parsedLines)}`);
	}
	const withLeftover = evaluateDiff({
		entries,
		effort: 'S',
		scope: ['src/app.js', 'tests/*'],
		untracked: parsedZ,
		preexistingUntracked: ['local-notes.md'],
	});
	if (withLeftover.ok || withLeftover.leftoverUntracked.length !== 1 || withLeftover.leftoverUntracked[0] !== 'tmp/debug log.txt') {
		throw new Error(`expected single untracked leftover after excluding state, preexisting, and in-scope files; got ${JSON.stringify(withLeftover)}`);
	}
	const cleanUntracked = evaluateDiff({
		entries,
		effort: 'S',
		scope: ['src/app.js', 'tests/*'],
		untracked: ['docs/improvement/.audit-active', 'local-notes.md', 'tests/new.test.js'],
		preexistingUntracked: ['local-notes.md'],
	});
	if (!cleanUntracked.ok || cleanUntracked.leftoverUntracked.length !== 0) {
		throw new Error(`expected clean pass when only state/preexisting/in-scope untracked files exist; got ${JSON.stringify(cleanUntracked)}`);
	}
	const parsedCli = parseCliArgs(['--effort', 'm', '--scope', 'src/a.js,tests/*', '--check-untracked', '--preexisting', 'notes.md']);
	if (parsedCli.effort !== 'M' || parsedCli.scope.length !== 2 || !parsedCli.checkUntracked || parsedCli.preexisting[0] !== 'notes.md') {
		throw new Error(`unexpected parseCliArgs result: ${JSON.stringify(parsedCli)}`);
	}
	for (const badArgs of [['--check-untrackd'], ['--scope'], ['--effort'], ['--effort', 'XL'], ['--scope', '--check-untracked'], ['--preexisting']]) {
		let threw = false;
		try { parseCliArgs(badArgs); } catch { threw = true; }
		if (!threw) throw new Error(`expected parseCliArgs to reject ${JSON.stringify(badArgs)}`);
	}
	if (buildGitExecOpts().timeout !== GIT_TIMEOUT_MS) {
		throw new Error('expected GIT_TIMEOUT_MS on buildGitExecOpts');
	}
	const selfPath = fileURLToPath(import.meta.url);
	const badEffSub = spawnSync(process.execPath, [selfPath, '--effort', 'XL'], { encoding: 'utf8', timeout: 10000 });
	if (badEffSub.status !== 2 || !badEffSub.stderr.includes('invalid effort') || badEffSub.stderr.includes('    at ')) {
		throw new Error(`unexpected --effort XL subprocess output: status=${badEffSub.status} stderr=${badEffSub.stderr}`);
	}
	const badGitSub = spawnSync(process.execPath, [selfPath, '--base', 'nonexistent-ref-ic287'], { encoding: 'utf8', timeout: 10000 });
	if (badGitSub.status !== 1 || !badGitSub.stderr.includes('error: git command failed') || badGitSub.stderr.includes('    at ')) {
		throw new Error(`unexpected bad-git subprocess output: status=${badGitSub.status} stderr=${badGitSub.stderr}`);
	}
	const reqScopeFail = evaluateDiff({ entries: [{ file: 'a.js', added: 1, deleted: 0, total: 1 }], scope: [], requireScope: true });
	if (reqScopeFail.ok || !reqScopeFail.outOfScope.includes('a.js')) {
		throw new Error(`expected requireScope failure on empty scope, got ${JSON.stringify(reqScopeFail)}`);
	}
	console.log('check-diff-budget selftest OK: clean pass, scope violation, runaway churn cap, dir scope, no-op, no-renames, untracked leftovers, strict CLI args');
}

const USAGE = 'usage: node scripts/check-diff-budget.mjs [--effort S|M|L] [--scope a,b] [--staged] [--base HEAD] [--check-untracked] [--preexisting a,b] [--allow-over-budget] [--selftest]';

export function parseCliArgs(args) {
	const opts = {
		effort: 'S',
		scope: [],
		preexisting: [],
		base: 'HEAD',
		staged: false,
		checkUntracked: false,
		allowOverBudget: false,
		statePrefix: 'docs/improvement/',
		help: false,
		selftest: false,
	};
	const requireVal = (flag, idx) => {
		const v = args[idx + 1];
		if (!v || v.startsWith('-')) throw new Error(`option ${flag} requires a value`);
		return v;
	};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--effort') {
			const eff = requireVal(a, i).toUpperCase();
			if (!Object.hasOwn(EFFORT_BUDGETS, eff)) throw new Error(`invalid effort "${eff}" (expected S, M, or L)`);
			opts.effort = eff;
			i++;
		}
		else if (a === '--scope') { opts.scope.push(...requireVal(a, i).split(',').map((s) => s.trim()).filter(Boolean)); i++; }
		else if (a === '--preexisting') { opts.preexisting.push(...requireVal(a, i).split(',').map((s) => s.trim()).filter(Boolean)); i++; }
		else if (a === '--base') { opts.base = requireVal(a, i); i++; }
		else if (a === '--state-prefix') { opts.statePrefix = requireVal(a, i); i++; }
		else if (a === '--staged') opts.staged = true;
		else if (a === '--check-untracked') opts.checkUntracked = true;
		else if (a === '--allow-over-budget') opts.allowOverBudget = true;
		else if (a === '--selftest') opts.selftest = true;
		else if (a === '--help' || a === '-h') opts.help = true;
		else throw new Error(`unknown option: ${a}`);
	}
	return opts;
}

function main() {
	let opts;
	try {
		opts = parseCliArgs(process.argv.slice(2));
	} catch (err) {
		process.stderr.write(`error: ${err.message}\n${USAGE}\n`);
		process.exit(2);
	}
	if (opts.help) {
		console.log(USAGE);
		return;
	}
	if (opts.selftest) {
		runSelftest();
		return;
	}

	const gitOpts = buildGitExecOpts();
	let raw;
	let untracked = [];
	try {
		const gitArgs = buildGitDiffArgs(opts.staged, opts.base);
		raw = execFileSync('git', gitArgs, gitOpts);
		untracked = opts.checkUntracked
			? parseUntrackedPorcelain(execFileSync('git', buildGitStatusArgs(), gitOpts))
			: [];
	} catch (err) {
		const detail = err?.stderr ? String(err.stderr).trim().split(/\r?\n/)[0] : (err?.message || 'unknown error');
		process.stderr.write(`error: git command failed (${detail})\n`);
		process.exit(1);
	}
	const res = evaluateDiff({
		entries: parseNumstat(raw),
		effort: opts.effort,
		scope: opts.scope,
		statePrefix: opts.statePrefix,
		untracked,
		preexistingUntracked: opts.preexisting,
	});
	console.log(JSON.stringify(res, null, 2));
	if (res.outOfScope.length > 0 || res.leftoverUntracked.length > 0) {
		if (res.outOfScope.length > 0) {
			process.stderr.write(`FAIL: out-of-scope files: ${res.outOfScope.join(', ')}\n`);
		}
		if (res.leftoverUntracked.length > 0) {
			process.stderr.write(`FAIL: leftover untracked files: ${res.leftoverUntracked.join(', ')}\n`);
		}
		process.exit(2);
	}
	if (res.warnings.length > 0 && !opts.allowOverBudget) {
		for (const w of res.warnings) process.stderr.write(`WARN: ${w}\n`);
		process.exit(1);
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
