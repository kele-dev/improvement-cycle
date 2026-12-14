#!/usr/bin/env node
// Anti-tangle diff-budget & scope checker for Phase 4 commits (Node 18+, zero deps).
// Evaluates git diff --numstat against declared Effort (S|M|L) line/file caps and Scope paths.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

export function evaluateDiff({ entries, effort = 'S', scope = [], statePrefix = 'docs/improvement/' }) {
	const tier = EFFORT_BUDGETS[effort];
	if (!tier) throw new Error(`invalid effort "${effort}" (expected S, M, or L)`);
	const normPrefix = normRel(statePrefix).replace(/\/?$/, '/');
	const filtered = entries.filter((e) => !e.file.startsWith(normPrefix));
	const totalLines = filtered.reduce((acc, e) => acc + e.total, 0);
	const fileCount = filtered.length;
	const outOfScope = scope.length
		? filtered.filter((e) => !matchesScope(e.file, scope)).map((e) => e.file)
		: [];
	const warnings = [];
	if (totalLines > tier.maxLines) {
		warnings.push(`diff churn ${totalLines} lines exceeds Effort ${effort} cap (${tier.maxLines})`);
	}
	if (fileCount > tier.maxFiles) {
		warnings.push(`changed file count ${fileCount} exceeds Effort ${effort} cap (${tier.maxFiles})`);
	}
	return {
		ok: outOfScope.length === 0 && warnings.length === 0,
		effort,
		budget: tier,
		fileCount,
		totalLines,
		files: filtered.map((e) => e.file),
		outOfScope,
		warnings,
	};
}

export function buildGitDiffArgs(staged, base = 'HEAD') {
	return staged ? ['diff', '--cached', '--no-renames', '--numstat'] : ['diff', '--no-renames', '--numstat', base];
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
	console.log('check-diff-budget selftest OK: clean pass, scope violation, runaway churn cap, dir scope, no-op, no-renames');
}

function main() {
	const args = process.argv.slice(2);
	if (args.includes('--selftest')) {
		runSelftest();
		return;
	}
	let effort = 'S';
	const scope = [];
	let base = 'HEAD';
	let staged = false;
	let allowOverBudget = false;
	let statePrefix = 'docs/improvement/';

	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--effort' && args[i + 1]) effort = args[++i].toUpperCase();
		else if (a === '--scope' && args[i + 1]) scope.push(...args[++i].split(',').map((s) => s.trim()).filter(Boolean));
		else if (a === '--base' && args[i + 1]) base = args[++i];
		else if (a === '--state-prefix' && args[i + 1]) statePrefix = args[++i];
		else if (a === '--staged') staged = true;
		else if (a === '--allow-over-budget') allowOverBudget = true;
		else if (a === '--help' || a === '-h') {
			console.log('usage: node scripts/check-diff-budget.mjs [--effort S|M|L] [--scope a,b] [--staged] [--base HEAD] [--allow-over-budget] [--selftest]');
			return;
		}
	}

	const gitArgs = buildGitDiffArgs(staged, base);
	const raw = execFileSync('git', gitArgs, { encoding: 'utf8' });
	const res = evaluateDiff({ entries: parseNumstat(raw), effort, scope, statePrefix });
	console.log(JSON.stringify(res, null, 2));
	if (res.outOfScope.length > 0) {
		process.stderr.write(`FAIL: out-of-scope files: ${res.outOfScope.join(', ')}\n`);
		process.exit(2);
	}
	if (res.warnings.length > 0 && !allowOverBudget) {
		for (const w of res.warnings) process.stderr.write(`WARN: ${w}\n`);
		process.exit(1);
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
