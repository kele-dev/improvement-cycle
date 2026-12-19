#!/usr/bin/env node
// Stop hook (IC-271): shows at most one display-only systemMessage when the
// IC-269 cycle-due signal fires. Reads cycle state as data only; never blocks,
// never writes to the project, never fails the turn. Kill switch: IC_NEXT_STEP=0.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export async function nextStepMessage(projectDir, { env = process.env, now = new Date(), seenFile = null } = {}) {
	if (env.IC_NEXT_STEP === '0') return null;
	const stateDir = env.IC_STATE_DIR ? path.resolve(env.IC_STATE_DIR) : path.join(projectDir, 'docs', 'improvement');
	if (!fs.existsSync(path.join(stateDir, 'BACKLOG.md'))) return null;
	if (fs.existsSync(path.join(stateDir, '.audit-active'))) return null;

	const { gatherDueInputs, computeDue } = await import(new URL('../scripts/cycle-state.mjs', import.meta.url));
	const inputs = gatherDueInputs(stateDir, now);
	if (inputs.noReport || !inputs.ok) return null;
	const { due, reasons } = computeDue(inputs);
	if (!due) return null;

	const text = `improvement-cycle: a new cycle may be due (${reasons.join('; ')}). Ask for an improvement cycle when ready; set IC_NEXT_STEP=0 to hide this note.`;

	const file = seenFile || path.join(os.tmpdir(), `ic-next-step-${sha256(stateDir).slice(0, 12)}.txt`);
	const hash = sha256(text);
	try {
		if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === hash) return null;
	} catch {
		// unreadable dedupe file: treat as unseen
	}
	try {
		fs.writeFileSync(file, hash);
	} catch {
		// ignore write errors
	}
	return text;
}

async function selftest() {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-next-step-'));
	const seen = path.join(tmp, 'seen.txt');
	const stateDir = path.join(tmp, 'docs', 'improvement');
	const backlog = [
		'# Improvement Backlog',
		'',
		'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
		'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
		'| IC-010 | P2 | 3.0 | Security | Fix check | a.js:1; std: none: judgement; goal: none | S | proposed | 001 |',
		'',
	].join('\n');
	const fresh = () => path.join(tmp, `seen-${Math.random().toString(36).slice(2)}.txt`);
	const fail = (msg) => {
		throw new Error(msg);
	};
	try {
		fs.mkdirSync(path.join(stateDir, 'cycles'), { recursive: true });
		fs.writeFileSync(path.join(stateDir, 'BACKLOG.md'), backlog);
		fs.writeFileSync(path.join(stateDir, 'cycles', '001-2026-12-01.md'), '# Improvement Cycle 001\n');
		const due = new Date('2026-12-24T12:00:00Z');
		const notDue = new Date('2026-12-02T12:00:00Z');
		const { IC_NEXT_STEP: _ignored, ...baseEnv } = process.env;
		const run = (opts) => nextStepMessage(tmp, opts);

		const first = await run({ env: baseEnv, now: due, seenFile: seen });
		if (!first || !first.includes('days since cycle 001')) fail(`expected due note, got ${first}`);
		const second = await run({ env: baseEnv, now: due, seenFile: seen });
		if (second !== null) fail('expected dedupe to suppress repeat note');
		const killed = await run({ env: { ...baseEnv, IC_NEXT_STEP: '0' }, now: due, seenFile: fresh() });
		if (killed !== null) fail('expected kill switch to hide note');
		const early = await run({ env: baseEnv, now: notDue, seenFile: fresh() });
		if (early !== null) fail('expected no note when not due');
		fs.writeFileSync(path.join(stateDir, '.audit-active'), '');
		const audit = await run({ env: baseEnv, now: due, seenFile: fresh() });
		if (audit !== null) fail('expected no note while .audit-active exists');
		fs.rmSync(path.join(stateDir, '.audit-active'));
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
	console.log('next-step selftest OK: due note, dedupe, kill switch, not due, audit-active skip');
}

async function readStdin() {
	let data = '';
	for await (const chunk of process.stdin) data += chunk;
	return data;
}

async function main() {
	if (process.argv.includes('--selftest')) {
		await selftest();
		return;
	}
	try {
		let payload = {};
		try {
			payload = JSON.parse(await readStdin()) || {};
		} catch {
			payload = {};
		}
		const projectDir = process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
		const msg = await nextStepMessage(projectDir);
		if (msg) process.stdout.write(JSON.stringify({ systemMessage: msg }) + '\n');
	} catch {
		// never fail the turn
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main()
		.then(() => {
			process.exitCode = 0;
		})
		.catch((err) => {
			console.error(err.message);
			process.exitCode = 1;
		});
}
