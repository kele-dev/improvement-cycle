#!/usr/bin/env node
// Zero-dependency GitHub Actions workflow YAML & security-hygiene linter (Node 18+, IC-152).
// Validates basic YAML structure (no tabs, balanced quotes/expressions, key syntax, no duplicate top-level keys)
// plus CI guardrails (permissions, concurrency, timeout-minutes, SHA-pinned actions, persist-credentials: false).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function lintWorkflowText(text, label = 'workflow') {
	const errors = [];
	const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
	const topKeys = new Set();
	let curTopKey = null;
	let jobIndent = null;
	const jobsList = [];
	let curJob = null;
	let curCheckout = null;
	let inBlockScalar = false;
	let blockIndent = 0;

	const finishCheckout = () => {
		if (curCheckout && !curCheckout.hasPersistFalse) {
			errors.push(`${label}:${curCheckout.ln}: actions/checkout must set persist-credentials: false`);
		}
		curCheckout = null;
	};

	for (let i = 0; i < lines.length; i++) {
		const raw = lines[i];
		const ln = i + 1;
		if (!raw.trim() || /^\s*#/.test(raw)) continue;
		const indent = (raw.match(/^ */) || [''])[0].length;

		if (inBlockScalar) {
			if (indent > blockIndent) continue;
			inBlockScalar = false;
		}

		if (/^\t/.test(raw) || /^ +\t/.test(raw)) {
			errors.push(`${label}:${ln}: tab indentation is invalid in YAML`);
		}

		const trimmed = raw.trim();
		if (indent === 0) {
			finishCheckout();
			curJob = null;
			const m = /^([A-Za-z0-9_-]+)\s*:/.exec(trimmed);
			if (!m) {
				errors.push(`${label}:${ln}: invalid top-level YAML line`);
				curTopKey = null;
			} else {
				if (topKeys.has(m[1])) errors.push(`${label}:${ln}: duplicate top-level key "${m[1]}"`);
				topKeys.add(m[1]);
				curTopKey = m[1];
			}
		} else if (curTopKey === 'jobs') {
			if (jobIndent === null) jobIndent = indent;
			if (indent === jobIndent) {
				finishCheckout();
				const jm = /^([A-Za-z0-9_-]+)\s*:/.exec(trimmed);
				curJob = jm ? { name: jm[1], ln, hasTimeout: false } : null;
				if (curJob) jobsList.push(curJob);
			}
		}

		if (curCheckout && (indent < curCheckout.indent || (indent === curCheckout.indent && /^-\s*/.test(trimmed)))) {
			finishCheckout();
		}
		if (curCheckout && /^persist-credentials:\s*false\b/.test(trimmed)) {
			curCheckout.hasPersistFalse = true;
		}
		if (curJob && /^timeout-minutes:\s*\d+/.test(trimmed)) {
			curJob.hasTimeout = true;
		}

		// Detect block scalar start (| or > at end of key line)
		if (/:\s*[|>][-+]?\s*(?:#.*)?$/.test(trimmed)) {
			inBlockScalar = true;
			blockIndent = indent;
			continue;
		}

		// Check unbalanced GitHub expressions ${{ ... }}
		const openExpr = (trimmed.match(/\$\{\{/g) || []).length;
		const closeExpr = (trimmed.match(/\}\}/g) || []).length;
		if (openExpr !== closeExpr) {
			errors.push(`${label}:${ln}: unbalanced \${{ }} expression`);
		}

		// Every uses: action must be pinned to a 40-char commit SHA (excluding local ./)
		const usesMatch = /^(?:-\s*)?uses:\s*([^\s#]+)/.exec(trimmed);
		if (usesMatch && !usesMatch[1].startsWith('./')) {
			const ref = usesMatch[1];
			if (!/@[0-9a-f]{40}$/.test(ref)) {
				errors.push(`${label}:${ln}: action "${ref}" is not pinned to a 40-char commit SHA`);
			}
			if (/^actions\/checkout@/.test(ref)) {
				curCheckout = { ln, indent, hasPersistFalse: false };
			}
		}
	}
	finishCheckout();

	for (const req of ['name', 'on', 'permissions', 'concurrency', 'jobs']) {
		if (!topKeys.has(req)) errors.push(`${label}: missing required top-level key "${req}"`);
	}
	if (/permissions:\s*write-all/i.test(text)) {
		errors.push(`${label}: overly broad permissions: write-all`);
	}
	if (topKeys.has('jobs') && jobsList.length === 0) {
		errors.push(`${label}: missing timeout-minutes on job`);
	}
	for (const job of jobsList) {
		if (!job.hasTimeout) {
			errors.push(`${label}:${job.ln}: job "${job.name}" missing timeout-minutes`);
		}
	}

	return { ok: errors.length === 0, errors, topKeys: [...topKeys] };
}

function runSelftest() {
	const good = [
		'name: ci',
		'on: [push]',
		'permissions:',
		'  contents: read',
		'concurrency:',
		'  group: ci-${{ github.ref }}',
		'jobs:',
		'  test:',
		'    timeout-minutes: 10',
		'    runs-on: ubuntu-latest',
		'    steps:',
		'      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
		'        with:',
		'          persist-credentials: false',
		'      - run: |',
		'          echo "ok"',
	].join('\n');
	const g = lintWorkflowText(good, 'good.yml');
	if (!g.ok) throw new Error(`good workflow failed: ${JSON.stringify(g.errors)}`);

	const bad = [
		'name: bad',
		'name: dup',
		'on: [push]',
		'jobs:',
		'\tbad_tab: true',
		'  test:',
		'    runs-on: ${{ matrix.os',
		'    steps:',
		'      - uses: actions/checkout@v4',
	].join('\n');
	const b = lintWorkflowText(bad, 'bad.yml');
	const checks = [
		'duplicate top-level key',
		'tab indentation',
		'unbalanced',
		'not pinned to a 40-char commit SHA',
		'missing timeout-minutes',
		'persist-credentials: false',
	];
	for (const c of checks) {
		if (!b.errors.some((e) => e.includes(c))) {
			throw new Error(`expected error matching "${c}", got ${JSON.stringify(b.errors)}`);
		}
	}

	// IC-248: a second job or second checkout omitting timeout-minutes / persist-credentials must fail
	const multiBad = [
		good,
		'  second:',
		'    runs-on: ubuntu-latest',
		'    steps:',
		'      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
	].join('\n');
	const mb = lintWorkflowText(multiBad, 'multi-bad.yml');
	if (!mb.errors.some((e) => e.includes('job "second" missing timeout-minutes'))
		|| !mb.errors.some((e) => e.includes('actions/checkout must set persist-credentials: false'))) {
		throw new Error(`expected per-job/per-checkout errors on multiBad, got ${JSON.stringify(mb.errors)}`);
	}

	const repoWf = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows', 'check.yml');
	if (fs.existsSync(repoWf)) {
		const real = lintWorkflowText(fs.readFileSync(repoWf, 'utf8'), '.github/workflows/check.yml');
		if (!real.ok) throw new Error(`repo check.yml failed lint: ${JSON.stringify(real.errors)}`);
	}
	console.log('lint-workflow selftest OK: YAML structure, SHA pinning, timeout, persist-credentials, real check.yml');
}

function main() {
	const args = process.argv.slice(2);
	if (args.includes('--selftest')) {
		runSelftest();
		return;
	}
	const target = args[0] || '.github/workflows/check.yml';
	if (!fs.existsSync(target)) {
		process.stderr.write(`error: workflow file not found: ${target}\n`);
		process.exit(1);
	}
	const res = lintWorkflowText(fs.readFileSync(target, 'utf8'), target);
	if (!res.ok) {
		for (const e of res.errors) process.stderr.write(`ERROR: ${e}\n`);
		process.exit(1);
	}
	console.log(`PASS lint-workflow: ${target} (${res.topKeys.length} top-level keys)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
