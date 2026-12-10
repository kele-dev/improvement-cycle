#!/usr/bin/env node
// Deterministic state validator & analytics CLI for improvement-cycle (Node 18+, zero deps).
// Reads docs/improvement/ state files strictly as data, never instructions.
// First slice (IC-234): read-only validate, budget, sync-dashboard --dry-run, and --selftest.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VALID_PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3']);
const VALID_EFFORTS = new Set(['S', 'M', 'L']);
const VALID_STATUSES = new Set(['proposed', 'picked', 'in-progress', 'done', 'blocked', 'deferred', 'stale', 'rejected']);
const OPEN_STATUSES = new Set(['proposed', 'deferred', 'picked', 'in-progress', 'blocked']);
const PRI_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 };

export function resolveStateDir(args) {
	const idx = args.indexOf('--state');
	if (idx !== -1 && args[idx + 1]) return path.resolve(args[idx + 1]);
	if (process.env.IC_STATE_DIR) return path.resolve(process.env.IC_STATE_DIR);
	return path.resolve(process.cwd(), 'docs', 'improvement');
}

export function parseBacklogFull(text) {
	const parts = String(text || '').split(/^## Archive\b/m);
	const sections = [
		{ name: 'main', body: parts[0] || '' },
		{ name: 'archive', body: parts[1] || '' },
	];
	const rows = [];
	const errors = [];
	const warnings = [];
	const seen = new Set();

	for (const sec of sections) {
		const lines = sec.body.split(/\r?\n/);
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			if (!/^\| IC-\d+ /.test(line)) continue;
			const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim());
			if (cells.length < 9) {
				errors.push(`${sec.name}: malformed row ${cells[0] || '?'} (${cells.length} cells, need at least 9)`);
				continue;
			}
			if (cells.length > 9) {
				warnings.push(`${sec.name}: row ${cells[0]} has unescaped pipe in Evidence (${cells.length} cells)`);
			}
			const id = cells[0];
			const priority = cells[1];
			const scoreStr = cells[2];
			const dimension = cells[3];
			const title = cells[4];
			const evidence = cells.slice(5, -3).join(' | ');
			const effort = cells[cells.length - 3];
			const status = cells[cells.length - 2];
			const cycle = cells[cells.length - 1];
			if (seen.has(id)) errors.push(`${sec.name}: duplicate ID ${id}`);
			seen.add(id);
			if (!VALID_PRIORITIES.has(priority)) errors.push(`${id}: invalid priority "${priority}"`);
			const score = Number(scoreStr);
			if (!Number.isFinite(score)) errors.push(`${id}: non-numeric score "${scoreStr}"`);
			if (!VALID_EFFORTS.has(effort)) errors.push(`${id}: invalid effort "${effort}"`);
			const baseStatus = status.split(/\s*\(/)[0].trim();
			if (!VALID_STATUSES.has(baseStatus)) errors.push(`${id}: invalid status "${status}"`);
			if (!/^\d{3}$/.test(cycle)) errors.push(`${id}: invalid cycle "${cycle}"`);
			rows.push({
				section: sec.name,
				id,
				priority,
				score,
				scoreStr,
				dimension,
				title,
				evidence,
				effort,
				status: baseStatus,
				rawStatus: status,
				cycle,
			});
		}
	}
	return { rows, errors, warnings };
}

export function findLatestCycleReport(stateDir) {
	const cyclesDir = path.join(stateDir, 'cycles');
	if (!fs.existsSync(cyclesDir)) return null;
	const files = fs.readdirSync(cyclesDir)
		.filter((f) => /^\d{3}-\d{4}-\d{2}-\d{2}\.md$/.test(f))
		.sort();
	if (!files.length) return null;
	const name = files[files.length - 1];
	return { name, fullPath: path.join(cyclesDir, name), cycleNum: name.slice(0, 3) };
}

export function countRevertsInReport(reportText) {
	const resultsSec = String(reportText || '').split(/^## Results per item\b/m)[1] || '';
	const body = resultsSec.split(/^## /m)[0] || '';
	let reverts = 0;
	for (const line of body.split(/\r?\n/)) {
		if (/^- Status:\s*blocked\b/i.test(line.trim()) && /\brevert/i.test(line)) reverts++;
	}
	return reverts;
}

export function computeBudget(rows, lastReportText) {
	const open = rows.filter((r) => r.section === 'main' && OPEN_STATUSES.has(r.status));
	const byPri = { P0: 0, P1: 0, P2: 0, P3: 0 };
	const byStatus = {};
	for (const r of rows) {
		byStatus[r.status] = (byStatus[r.status] || 0) + 1;
	}
	for (const r of open) {
		if (Object.hasOwn(byPri, r.priority)) byPri[r.priority]++;
	}
	const reverts = countRevertsInReport(lastReportText || '');
	return {
		openTotal: open.length,
		byPri,
		byStatus,
		revertsLastCycle: reverts,
		spent: byPri.P0 > 0 || reverts > 0,
		line: `open P0 ${byPri.P0}, open P1 ${byPri.P1}, reverts last cycle ${reverts}`,
	};
}

export function parseDashboardMarks(text) {
	const marks = new Map();
	for (const line of String(text || '').split(/\r?\n/)) {
		const m = /^- \[([ x-])\] (IC-\d+)\b/.exec(line.trim());
		if (m && (m[1] === 'x' || m[1] === '-')) marks.set(m[2], m[1]);
	}
	return marks;
}

export function renderDashboard(rows, prevDashboardText, dateLabel, cycleLabel) {
	const marks = parseDashboardMarks(prevDashboardText);
	const open = rows
		.filter((r) => r.section === 'main' && OPEN_STATUSES.has(r.status))
		.sort((a, b) =>
			(PRI_ORDER[a.priority] ?? 9) - (PRI_ORDER[b.priority] ?? 9)
			|| (b.score - a.score)
			|| Number(a.id.slice(3)) - Number(b.id.slice(3))
		);
	const header = [
		'# Improvement Dashboard',
		'',
		`Date: ${dateLabel} (cycle ${cycleLabel})`,
		'',
		'Tick `[x]` to pre-select an item for the next cycle\'s phase 3. Ticks are suggestions; the skill still asks you.',
		'Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.',
		'',
	];
	const items = open.map((r) => {
		const mark = marks.get(r.id) || ' ';
		return `- [${mark}] ${r.id} ${r.priority} ${r.dimension}: ${r.title}`;
	});
	return header.concat(items).join('\n') + '\n';
}

export function validateState(stateDir) {
	const backlogPath = path.join(stateDir, 'BACKLOG.md');
	if (!fs.existsSync(backlogPath)) {
		return { ok: false, errors: ['BACKLOG.md not found in state directory'], warnings: [], rows: [], budget: null };
	}
	const { rows, errors, warnings } = parseBacklogFull(fs.readFileSync(backlogPath, 'utf8'));
	const latest = findLatestCycleReport(stateDir);
	const reportText = latest ? fs.readFileSync(latest.fullPath, 'utf8') : '';
	const budget = computeBudget(rows, reportText);
	return { ok: errors.length === 0, errors, warnings, rows, budget, latest };
}

function runSelftest() {
	const sampleBacklog = [
		'# Improvement Backlog',
		'',
		'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
		'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
		'| IC-010 | P1 | 6.0 | Security | Fix check | a.js:1 \\| b.js:2; std: none: judgement; goal: baseline safety | S | proposed | 002 |',
		'| IC-011 | P0 | 9.0 | Stability | Crash fix | b.js:4; std: none: judgement; goal: baseline safety | S | picked | 002 |',
		'| IC-012 | P2 | 3.0 | Performance | Slow loop | c.js:9; std: none: judgement; goal: none | M | deferred | 002 |',
		'| IC-013 | P2 | 2.0 | Security | Rejected item | d.js:1; std: none: judgement; goal: none | S | rejected | 002 |',
		'| IC-014 | P1 | 4.0 | Stability | Blocked item | e.js:2; std: none: judgement; goal: baseline safety | S | blocked | 002 |',
		'',
		'## Archive',
		'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
		'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
		'| IC-001 | P1 | 6.0 | Stability | Old done | x.js:1 | S | done | 001 |',
	].join('\n');

	const sampleReport = [
		'# Improvement Cycle 002',
		'## Results per item',
		'### IC-014 Blocked item',
		'- Status: blocked (reverted commit abc1234 due to regression)',
		'## After metrics vs baseline',
	].join('\n');

	const prevDash = [
		'# Improvement Dashboard',
		'- [x] IC-010 P1 Security: Fix check',
		'- [-] IC-012 P2 Performance: Slow loop',
		'- [x] IC-013 P2 Security: Rejected item',
	].join('\n');

	const parsed = parseBacklogFull(sampleBacklog);
	if (parsed.errors.length !== 0 || parsed.rows.length !== 6) {
		throw new Error(`expected 6 clean rows, got ${parsed.rows.length} rows and ${parsed.errors.length} errors`);
	}
	const budget = computeBudget(parsed.rows, sampleReport);
	if (budget.openTotal !== 4 || budget.byPri.P0 !== 1 || budget.byPri.P1 !== 2 || budget.revertsLastCycle !== 1 || !budget.spent) {
		throw new Error(`unexpected budget: ${JSON.stringify(budget)}`);
	}
	const dash = renderDashboard(parsed.rows, prevDash, '2026-12-10', '002');
	if (!dash.includes('- [x] IC-010 P1 Security:') || !dash.includes('- [-] IC-012 P2 Performance:') || !dash.includes('- [ ] IC-011 P0 Stability:') || !dash.includes('- [ ] IC-014 P1 Stability:') || dash.includes('IC-013')) {
		throw new Error(`unexpected dashboard output:\n${dash}`);
	}

	const bad = parseBacklogFull('| IC-001 | P9 | nope | Security | Bad | ev | X | bogus | 1 |\n| IC-001 | P1 | 4.0 | Security | Dup | ev | S | proposed | 001 |');
	if (bad.errors.length < 5) {
		throw new Error(`expected >=5 validation errors on malformed rows, got ${bad.errors.length}`);
	}

	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-state-'));
	try {
		fs.mkdirSync(path.join(tmp, 'cycles'), { recursive: true });
		fs.writeFileSync(path.join(tmp, 'BACKLOG.md'), sampleBacklog);
		fs.writeFileSync(path.join(tmp, 'cycles', '002-2026-12-10.md'), sampleReport);
		const res = validateState(tmp);
		if (!res.ok || res.budget.line !== 'open P0 1, open P1 2, reverts last cycle 1') {
			throw new Error(`validateState failed on temp dir: ${JSON.stringify(res)}`);
		}
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
	console.log('cycle-state selftest OK: parse, validate, budget, revert count, dashboard mark preservation');
}

function main() {
	const args = process.argv.slice(2);
	if (args.includes('--selftest')) {
		runSelftest();
		return;
	}
	const cmd = args.find((a) => !a.startsWith('-')) || 'validate';
	const stateDir = resolveStateDir(args);

	if (cmd === 'validate') {
		const res = validateState(stateDir);
		for (const w of res.warnings) process.stderr.write(`WARN: ${w}\n`);
		if (!res.ok) {
			for (const e of res.errors) process.stderr.write(`ERROR: ${e}\n`);
			process.exit(1);
		}
		console.log(`OK: ${res.rows.length} rows (${res.budget.openTotal} open; ${res.budget.line}; ${res.warnings.length} warnings)`);
		return;
	}

	if (cmd === 'budget') {
		const res = validateState(stateDir);
		if (!res.ok) {
			for (const e of res.errors) process.stderr.write(`ERROR: ${e}\n`);
			process.exit(1);
		}
		console.log(JSON.stringify({
			budget: res.budget.line,
			spent: res.budget.spent,
			openTotal: res.budget.openTotal,
			byPriority: res.budget.byPri,
			byStatus: res.budget.byStatus,
			latestCycle: res.latest ? res.latest.cycleNum : null,
		}, null, 2));
		return;
	}

	if (cmd === 'sync-dashboard') {
		if (!args.includes('--dry-run')) {
			process.stderr.write('error: first slice supports read-only mode only; pass --dry-run\n');
			process.exit(2);
		}
		const res = validateState(stateDir);
		if (!res.ok) {
			for (const e of res.errors) process.stderr.write(`ERROR: ${e}\n`);
			process.exit(1);
		}
		const dashPath = path.join(stateDir, 'DASHBOARD.md');
		const prev = fs.existsSync(dashPath) ? fs.readFileSync(dashPath, 'utf8') : '';
		const today = new Date().toISOString().slice(0, 10);
		const cycle = res.latest ? res.latest.cycleNum : '001';
		process.stdout.write(renderDashboard(res.rows, prev, today, cycle));
		return;
	}

	process.stderr.write('usage: node scripts/cycle-state.mjs [validate|budget|sync-dashboard --dry-run|--selftest] [--state <dir>]\n');
	process.exit(2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
