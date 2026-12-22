#!/usr/bin/env node
// Stop hook (IC-271): shows at most one display-only systemMessage when the
// IC-269 cycle-due signal fires. Reads cycle state as data only; never blocks,
// never writes to the project, never fails the turn. Kill switch: IC_NEXT_STEP=0.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const MAX_STDIN_BYTES = 65536;

function readSeenSafe(file) {
	try {
		const st = fs.lstatSync(file);
		if (st.isSymbolicLink() || !st.isFile()) return null;
		return fs.readFileSync(file, 'utf8');
	} catch {
		return null;
	}
}

function writeSeenSafe(file, hash) {
	try {
		let st = null;
		try {
			st = fs.lstatSync(file);
		} catch {
			st = null;
		}
		if (st && (st.isSymbolicLink() || !st.isFile())) return false;
		const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | (fs.constants.O_NOFOLLOW || 0);
		const fd = fs.openSync(file, flags, 0o600);
		try {
			fs.writeFileSync(fd, hash, 'utf8');
		} finally {
			fs.closeSync(fd);
		}
		return true;
	} catch {
		return false;
	}
}

export async function nextStepMessage(projectDir, { env = process.env, now = new Date(), seenFile = null, touchedFn = null } = {}) {
	if (env.IC_NEXT_STEP === '0') return null;
	const stateDir = env.IC_STATE_DIR ? path.resolve(env.IC_STATE_DIR) : path.join(projectDir, 'docs', 'improvement');
	const backlogPath = path.join(stateDir, 'BACKLOG.md');
	if (!fs.existsSync(backlogPath)) return null;
	if (fs.existsSync(path.join(stateDir, '.audit-active'))) return null;

	const { gatherDueInputs, computeDue } = await import(new URL('../scripts/cycle-state.mjs', import.meta.url));
	const inputs = gatherDueInputs(stateDir, now);
	if (inputs.noReport || !inputs.ok) return null;
	const { due, reasons } = computeDue(inputs);
	let touched = [];
	if (inputs.openTotal > 0) {
		try {
			if (touchedFn) {
				touched = touchedFn() || [];
			} else {
				const { findTouchedOpenItems } = await import(new URL('../scripts/fingerprint-backlog.mjs', import.meta.url));
				touched = findTouchedOpenItems(projectDir, backlogPath);
			}
		} catch {
			touched = [];
		}
	}
	if (!due && touched.length === 0) return null;

	const parts = [];
	if (due) parts.push(`a new cycle may be due (${reasons.join('; ')})`);
	if (touched.length > 0) {
		const preview = touched.slice(0, 3).map((t) => `${t.id} (${t.reasons.join(', ')})`).join(', ');
		const extra = touched.length > 3 ? ` (+${touched.length - 3} more)` : '';
		parts.push(`open backlog items touched by edits: ${preview}${extra}`);
	}
	const text = `improvement-cycle: ${parts.join('; ')}. Ask for an improvement cycle when ready; set IC_NEXT_STEP=0 to hide this note.`;

	const file = seenFile || path.join(os.tmpdir(), `ic-next-step-${sha256(stateDir).slice(0, 12)}.txt`);
	const hash = sha256(text);
	if (readSeenSafe(file) === hash) return null;
	writeSeenSafe(file, hash);
	return text;
}

async function selftest() {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-next-step-'));
	const seen = path.join(tmp, 'seen.txt');
	const stateDir = path.join(tmp, 'docs', 'improvement');
	const defaultSeen = path.join(os.tmpdir(), `ic-next-step-${sha256(stateDir).slice(0, 12)}.txt`);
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
		fs.writeFileSync(path.join(tmp, 'a.js'), 'check();\n');
		fs.writeFileSync(path.join(stateDir, 'BACKLOG.md'), backlog);
		fs.writeFileSync(path.join(stateDir, 'cycles', '001-2026-12-01.md'), '# Improvement Cycle 001\n');
		const due = new Date('2026-12-24T12:00:00Z');
		const notDue = new Date('2026-12-02T12:00:00Z');
		const { CLAUDE_PROJECT_DIR: _cp, IC_STATE_DIR: _isd, IC_NEXT_STEP: _ignored, ...baseEnv } = process.env;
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

		// Symlink protection on seenFile (CWE-59)
		const victim = path.join(tmp, 'victim.txt');
		const symSeen = path.join(tmp, 'sym-seen.txt');
		fs.writeFileSync(victim, 'keep-me');
		let symCreated = false;
		try {
			fs.symlinkSync(victim, symSeen);
			symCreated = true;
		} catch (e) {
			if (!e || (e.code !== 'EPERM' && e.code !== 'EACCES')) throw e;
		}
		if (symCreated) {
			await run({ env: baseEnv, now: due, seenFile: symSeen });
			if (fs.readFileSync(victim, 'utf8') !== 'keep-me') fail('expected symlink seenFile not to overwrite victim');
		}

		// Touched-only note when not due, plus dedupe and injected touchedFn
		fs.rmSync(path.join(tmp, 'a.js'));
		const touchedSeen = fresh();
		const touchedNote = await run({ env: baseEnv, now: notDue, seenFile: touchedSeen });
		if (!touchedNote || !touchedNote.includes('open backlog items touched by edits: IC-010 (anchor file missing)') || touchedNote.includes('may be due')) {
			fail(`expected touched-only note, got ${touchedNote}`);
		}
		const touchedRepeat = await run({ env: baseEnv, now: notDue, seenFile: touchedSeen });
		if (touchedRepeat !== null) fail('expected dedupe to suppress repeat touched note');
		const touchedInj = await run({ env: baseEnv, now: notDue, seenFile: fresh(), touchedFn: () => [{ id: 'IC-099', file: 'x.js', line: 5, reasons: ['edited'] }] });
		if (!touchedInj || !touchedInj.includes('IC-099 (edited)')) fail(`expected injected touched note, got ${touchedInj}`);

		// CLI stdin entrypoint (payload.cwd, stdout JSON, CLI dedupe, 64 KiB cap, malformed JSON; IC-294)
		const selfPath = fileURLToPath(import.meta.url);
		const runCli = (stdinStr) => spawnSync(process.execPath, [selfPath], { input: stdinStr, env: baseEnv, encoding: 'utf8', timeout: 10000 });
		const cli1 = runCli(JSON.stringify({ cwd: tmp }));
		if (cli1.status !== 0) fail(`CLI first run failed: ${cli1.status} ${cli1.stderr}`);
		let parsedCli = null;
		try { parsedCli = JSON.parse((cli1.stdout || '').trim()); } catch {}
		if (!parsedCli || typeof parsedCli.systemMessage !== 'string' || !parsedCli.systemMessage.startsWith('improvement-cycle: ')) {
			fail(`expected systemMessage JSON on CLI stdout, got ${cli1.stdout}`);
		}
		const cli2 = runCli(JSON.stringify({ cwd: tmp }));
		if (cli2.status !== 0 || cli2.stdout !== '') fail(`expected CLI dedupe empty stdout, got ${cli2.stdout}`);
		const cliBig = runCli('x'.repeat(MAX_STDIN_BYTES + 4096));
		if (cliBig.status !== 0 || cliBig.stderr !== '') fail(`expected clean exit 0 on >64KiB stdin, got ${cliBig.status} ${cliBig.stderr}`);
		const cliBad = runCli('{bad json');
		if (cliBad.status !== 0 || cliBad.stderr !== '') fail(`expected clean exit 0 on invalid JSON stdin, got ${cliBad.status} ${cliBad.stderr}`);
	} finally {
		fs.rmSync(defaultSeen, { force: true });
		fs.rmSync(tmp, { recursive: true, force: true });
	}
	console.log('next-step selftest OK: due note, dedupe, kill switch, not due, audit-active skip, symlink guard, touched note, CLI stdin');
}

async function readStdin() {
	if (process.stdin.isTTY) return '';
	const chunks = [];
	let total = 0;
	for await (const chunk of process.stdin) {
		const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
		const take = Math.min(buf.length, MAX_STDIN_BYTES - total);
		if (take > 0) {
			chunks.push(buf.subarray(0, take));
			total += take;
		}
		if (total >= MAX_STDIN_BYTES) break;
	}
	return Buffer.concat(chunks).toString('utf8');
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
