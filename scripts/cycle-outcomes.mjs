#!/usr/bin/env node
// Read-only outcome history. Recompute results; a reported verdict alone is not proof.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listCycleReports, readSafeStateFile, resolveStateDir } from './cycle-state.mjs';
import { parseCycleReportItems } from './prove-guard.mjs';

function numeric(value) {
	return /^-?\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value));
}

function known(value) {
	return value && !/^(?:[-?—]+$|<.*>$|n\/?a\b|none\b|unknown\b|unavailable\b|missing\b|unverified\b|skipped\b|tbd\b|not (?:measured|available|applicable|run)\b)/i.test(value);
}

function evidencePresent(value) {
	return known(value) && !/^(?:pass|ok|done|met|true)$|^(?:partial|fail(?:ed)?|no evidence|not verified)\b|\bsyntax[- ]only\b/i.test(value);
}

function meets(target, actual) {
	const goal = Number(target.slice(2));
	return target.startsWith('<=') ? Number(actual) <= goal : Number(actual) >= goal;
}

function movement(target, from, to) {
	if (Number(from) === Number(to)) return 'unchanged';
	return (Number(to) < Number(from)) === target.startsWith('<=') ? 'improved' : 'deteriorated';
}

function classify(before, target, actual) {
	const bound = /^(?:<=|>=)\s*(.+)$/.exec(target);
	if (!bound || ![before, actual, bound[1]].every(numeric)) return 'unverified';
	const change = movement(target, before, actual);
	if (change === 'deteriorated') return 'regressed';
	if (meets(target, actual)) return meets(target, before) ? 'maintained' : 'met';
	return change === 'improved' ? 'improved' : 'missed';
}

// Reject both copies, even if one is malformed. Never pick a convenient measurement.
function table(section, cycle, kind, widths, warnings) {
	const rows = new Map();
	if (!section) return rows;
	for (const line of section.split(/\r?\n/)) {
		const id = /^\s*\|\s*(IC-\d+)\b/.exec(line)?.[1];
		if (!id) continue;
		const cells = line.trim().split('|').slice(1, -1).map((s) => s.trim());
		if (rows.has(id) || cells[0] !== id || !/\|\s*$/.test(line) || !widths.includes(cells.length)) {
			warnings.push(`${cycle} ${id}: duplicate or malformed ${kind}`);
			rows.set(id, null);
		} else rows.set(id, cells);
	}
	return rows;
}

function reportItems(text, results) {
	const items = new Map();
	for (const item of parseCycleReportItems(text)) items.set(item.id, items.has(item.id) ? null : item);
	// The shared parser retains only the first word of Status, not the revert reason.
	for (const block of (results || '').split(/^###[ \t]+/m)) {
		const item = items.get(/^IC-\d+\b/.exec(block)?.[0]);
		if (!item) continue;
		const statuses = block.match(/^-[ \t]+Status:.*$/gim) || [];
		if (statuses.length !== 1) item.status = 'unknown';
		else if (item.status === 'blocked' && /\brevert/i.test(statuses[0])) item.status = 'reverted';
		else if (item.status === 'done' && (!/Status:\s*done\s*$/i.test(statuses[0]) || block.match(/^-[ \t]+Verify:/gim)?.length !== 1)) item.status = 'unknown';
	}
	return items;
}

function addMeasurement(row, { cycle, actual, evidence }, alerts) {
	const { id, before, target, followUps } = row;
	const previous = followUps.at(-1) || row;
	const vsOriginal = movement(target, row.actual, actual);
	const vsBaseline = movement(target, before, actual);
	const trend = movement(target, previous.actual, actual);
	let drift;
	if (vsBaseline === 'deteriorated') drift = 'regressed';
	else if (vsBaseline === 'unchanged') drift = vsOriginal === 'deteriorated' ? 'lost' : 'unchanged';
	else if (vsOriginal === 'deteriorated') drift = 'eroded';
	else drift = vsOriginal === 'improved' ? 'improved' : 'retained';
	const targetMet = meets(target, actual);
	const targetBreached = !targetMet && (row.targetMet || previous.targetMet);
	const checkpoint = row.nextCheckpoint && cycle - row.cycle >= row.nextCheckpoint ? row.nextCheckpoint : null;
	if (checkpoint) row.nextCheckpoint = checkpoint === 1 ? 3 : null;
	followUps.push({ cycle, actual, evidence, checkpoint, vsOriginal, vsBaseline, drift, trend, targetMet, targetBreached });
	if (targetBreached) alerts.push({ type: 'target-breach', id, cycle, actual, target });
	if (trend === 'deteriorated' && previous.trend === 'deteriorated') {
		alerts.push({ type: 'repeated-deterioration', id, cycle, since: followUps.at(-3)?.cycle || row.cycle });
	}
}

function history(stateDir) {
	const reports = listCycleReports(stateDir);
	const origins = new Map();
	const measurements = [];
	const warnings = [];
	const alerts = [];
	const recheckCandidates = [];
	for (const [index, { cycleNum: cycle, fullPath }] of reports.entries()) {
		if (reports[index - 1]?.cycleNum === cycle || reports[index + 1]?.cycleNum === cycle) {
			if (reports[index - 1]?.cycleNum !== cycle) warnings.push(`${cycle}: duplicate cycle reports ignored`);
			continue;
		}
		const text = readSafeStateFile(fullPath, undefined, stateDir);
		// Older cycles can finish several slices of one ID without recording any measurements.
		if (!/^##[ \t]+(?:Outcomes|Follow-up measurements)[ \t]*\r?$/m.test(text)) continue;
		if (/^- (?:Options|Branch):.*\baudit-only\b/im.test(text)) continue;
		const sections = new Map();
		for (const [number, body] of text.split(/^##[ \t]+/m).entries()) {
			if (!number) continue;
			const title = body.split('\n', 1)[0].trim();
			if (sections.has(title)) warnings.push(`${cycle}: duplicate section ${title} ignored`);
			sections.set(title, sections.has(title) ? null : body);
		}
		const verdicts = sections.get('After metrics vs baseline')?.match(/^-[ \t]+Verification verdict:.*$/gim);
		const passed = verdicts?.length === 1 && /Verification verdict:\s*pass\s*$/i.test(verdicts[0]);
		const results = sections.get('Results per item');
		const items = reportItems(text, results);
		const outcomes = table(sections.get('Outcomes'), cycle, 'outcome', [9, 10], warnings);
		for (const [id, item] of items) {
			if (!item) warnings.push(`${cycle} ${id}: duplicate item results`);
			if (!item || (item.status === 'done' && !outcomes.has(id))) outcomes.set(id, null);
		}
		for (const [id, cells] of outcomes) {
			if (origins.has(id)) {
				warnings.push(`${cycle} ${id}: ambiguous outcome across reports`);
				origins.set(id, null);
				continue;
			}
			origins.set(id, null);
			if (!cells) continue;
			const [, cause, approach, signal, before, target, actual, reported, evidence, conditions = null] = cells;
			if (!cause || !approach || !signal) {
				warnings.push(`${cycle} ${id}: missing cause, approach or signal`);
				continue;
			}
			const item = items.get(id);
			const status = item?.status || 'unknown';
			const command = /^(.+)->\s*pass\s*$/i.exec(item?.verify)?.[1].trim().replace(/^`|`$/g, '');
			const comparable = known(conditions) && /^\w[\w.:-]*$/.test(conditions);
			const measured = passed && results && status === 'done' && known(command) && !/syntax[- ]only|->\s*(?:fail|partial)\b/i.test(command)
				&& evidencePresent(evidence) && (!conditions || comparable) && [cause, approach, signal].every(known)
				&& /^(met|maintained|improved|missed|regressed)$/.test(reported);
			const result = measured ? classify(before, target, actual) : 'unverified';
			if (reported !== result && !(result === 'unverified' && reported === 'n/a')) warnings.push(`${cycle} ${id}: expected ${result}, not ${reported}`);
			const historyOnly = result === 'unverified' || !comparable;
			const targetMet = historyOnly ? null : meets(target, actual);
			origins.set(id, { cycle, id, cause, approach, signal, before, target, actual, result, evidence, status, conditions,
				historyOnly, targetMet, nextCheckpoint: historyOnly ? null : 1, followUps: [] });
		}
		for (const [id, cells] of table(sections.get('Follow-up measurements'), cycle, 'follow-up', [5], warnings)) {
			if (!cells) continue;
			const [, signal, conditions, actual, evidence] = cells;
			if (!passed || !numeric(actual) || !evidencePresent(evidence)) warnings.push(`${cycle} ${id}: unverified follow-up`);
			else measurements.push({ cycle, id, signal, conditions, actual, evidence });
		}
	}

	// Resolve after indexing every origin: a later duplicate invalidates earlier joins too.
	for (const measurement of measurements) {
		const { id, cycle, signal, conditions } = measurement;
		const row = origins.get(id);
		if (!row || row.historyOnly || cycle <= row.cycle || signal !== row.signal || conditions !== row.conditions) {
			warnings.push(`${cycle} ${id}: no comparable earlier verified outcome`);
		} else addMeasurement(row, measurement, alerts);
	}
	const causes = new Map();
	const nextCycle = Number(reports.at(-1)?.cycleNum) + 1;
	for (const row of origins.values()) {
		if (!row) continue;
		const { cause, id, cycle, status, signal, conditions, before, target, actual, nextCheckpoint } = row;
		if (!causes.has(cause)) causes.set(cause, []);
		causes.get(cause).push(row);
		if (status === 'blocked' || status === 'reverted') alerts.push({ type: status, cause, id, cycle });
		if (nextCheckpoint && nextCycle - cycle >= nextCheckpoint) {
			recheckCandidates.push({ id, cycle, cause, signal, conditions, before, target, actual, checkpoint: nextCheckpoint });
		}
	}
	for (const [cause, rows] of causes) {
		const attempts = [];
		const misses = new Map();
		for (const { cycle, id, approach, signal, conditions, target, targetMet, historyOnly } of rows) {
			if (historyOnly) continue;
			attempts.push({ cycle, id });
			if (targetMet) continue;
			const key = JSON.stringify([approach, signal, conditions, target.slice(0, 2)]);
			if (!misses.has(key)) misses.set(key, []);
			misses.get(key).push({ cycle, id });
		}
		if (attempts.some((r) => r.cycle !== attempts[0].cycle)) alerts.push({ type: 'recurring-cause', cause, attempts });
		for (const group of misses.values()) {
			if (group.some((r) => r.cycle !== group[0].cycle)) alerts.push({ type: 'repeated-miss', cause, attempts: group });
		}
	}
	return { untrustedData: true, causes: Object.fromEntries(causes), alerts, recheckCandidates, warnings };
}

function selftest() {
	assert.equal(classify('80', '<=70', '70'), 'met');
	assert.equal(classify('0', '>=1', '1'), 'met');
	assert.equal(classify('1', '>=1', '1'), 'maintained');
	assert.equal(classify('1', '>=3', '2'), 'improved');
	assert.equal(classify('1', '>=3', '1'), 'missed');
	assert.equal(classify('2', '<=4', '3'), 'regressed');
	for (const unknown of ['', 'n/a', 'NaN', '1 ms']) assert.equal(classify('2', '<=1', unknown), 'unverified');
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-outcomes-'));
	try {
		const dir = path.join(tmp, 'cycles');
		fs.mkdirSync(dir);
		const report = [
			'## Results per item', '### IC-101 Test', '- Verify: `npm test` -> pass', '- Status: done',
			'## After metrics vs baseline', '- Verification verdict: pass', '## Outcomes',
			'| IC-101 | catalog:batch | batch | queries | 9 | <=2 | 2 | met | 8 products, test #1 |',
			'## Goal progress', '| IC-999 | not an outcome |',
		].join('\r\n');
		const save = (n, text) => fs.writeFileSync(path.join(dir, `${String(n).padStart(3, '0')}-2026-01-01.md`), text);
		const attempt = (n) => report.replaceAll('IC-101', `IC-${n}`).replace('test #1 |', 'test #1 | cart-20-cold |');
		const check = (actual, id = 'IC-109', signal = 'queries', conditions = 'cart-20-cold', evidence = 'trace #3') =>
			`| ${id} | ${signal} | ${conditions} | ${actual} | ${evidence} |`;
		const follow = (...rows) => ['## After metrics vs baseline', '- Verification verdict: pass', '## Follow-up measurements',
			'| ID | Signal | Conditions | Actual | Evidence |', ...rows].join('\n');
		const legacy = report.split('## Outcomes')[0].replace('IC-101 Test', 'IC-234 First slice');
		save(1, legacy);
		save(2, legacy.replace('First slice', 'Second slice'));
		assert.deepEqual(history(tmp).warnings, []);
		assert.deepEqual(history(tmp).causes, {});
		save(2, report);
		save(3, attempt(102).replace('<=2 | 2', '<=2 | 6'));
		save(4, attempt(103).replace('verdict: pass', 'verdict: partial (missing check)'));
		save(5, attempt(104).replace('Status: done', 'Status: blocked (reverted)'));
		save(6, attempt(105).replace('-> pass', '-> fail'));
		save(7, '- Options: quick, audit-only\n' + attempt(106));
		save(8, attempt(107).replace('-> pass', '-> pass (syntax-only)'));
		const data = history(tmp);
		assert.deepEqual(Object.keys(data.causes), ['catalog:batch']);
		assert.deepEqual(data.causes['catalog:batch'].map((r) => r.result), ['met', 'improved', 'unverified', 'unverified', 'unverified', 'unverified']);
		assert.ok(data.warnings.includes('003 IC-102: expected improved, not met'));
		assert.deepEqual(data.recheckCandidates.map((r) => r.id), ['IC-102']);
		assert.deepEqual(data.alerts.map((a) => a.type), ['reverted']);

		save(9, attempt(109) + '\n## Follow-up measurements\n' + check(1));
		save(10, '- Options: audit-only\n' + follow(check(1)));
		save(11, follow(check(1)).replace('verdict: pass', 'verdict: partial'));
		save(12, follow(check(1), check(3)));
		save(13, follow(check(1, 'IC-109', 'queries/s')));
		save(14, follow(check(1, 'IC-109', 'queries', 'cart-20-hot')));
		save(15, follow(check(1, 'IC-109', 'queries', 'cart-20-cold', 'N/A: unavailable')));
		save(16, follow(check('unknown'), check(1, 'IC-101'), check(1, 'IC-103')));
		save(17, follow(check(4)));
		const late = history(tmp).recheckCandidates.find((r) => r.id === 'IC-109');
		assert.equal(late.checkpoint, 3);
		save(18, follow(check(9)));
		save(19, follow(check(10)));
		save(20, attempt(110).replace('9 | <=2 | 2', '0 | >=3 | 4').replaceAll('queries', 'hits'));
		save(21, follow(check(4, 'IC-110', 'hits')));
		assert.ok(!history(tmp).recheckCandidates.some((r) => r.id === 'IC-110'));
		save(22, follow(check(5, 'IC-110', 'hits')));
		save(23, follow(check(2, 'IC-110', 'hits')));
		save(24, attempt(111).replace('<=2 | 2', '<=2 | 9'));
		save(25, attempt(112).replace('Status: done', 'Status: blocked (test failed)'));
		save(26, attempt(113));
		save(27, follow(check(5, 'IC-113')));
		save(28, attempt(113).replace('test #1', 'test #1 | extra'));
		save(29, attempt(114).replace('## Goal progress', check(1, 'IC-114') + '\n## Goal progress'));
		save(30, attempt(115).replace('8 products, test #1', 'unknown'));
		save(31, attempt(116).replace('cart-20-cold', 'N/A'));
		save(32, attempt(117).replace('`npm test`', '`n/a`'));
		save(33, follow(check(1)).replace('verdict: pass', 'verdict: partial: pass'));
		save(34, attempt(118).replace('## After metrics', '### IC-118 duplicate\n- Status: done\n## After metrics'));
		const { causes, alerts, recheckCandidates, warnings } = history(tmp);
		const rows = causes['catalog:batch'];
		const lower = rows.find((r) => r.id === 'IC-109').followUps;
		assert.deepEqual(lower.map((r) => [r.cycle, r.checkpoint, r.drift]), [['017', 1, 'eroded'], ['018', 3, 'lost'], ['019', null, 'regressed']]);
		assert.deepEqual([lower[0].vsOriginal, lower[0].vsBaseline, lower[0].targetBreached], ['deteriorated', 'improved', true]);
		const higher = rows.find((r) => r.id === 'IC-110').followUps;
		assert.deepEqual(higher.map((r) => [r.checkpoint, r.trend, r.targetMet]), [[1, 'unchanged', true], [null, 'improved', true], [3, 'deteriorated', false]]);
		assert.deepEqual(higher.map((r) => r.drift), ['retained', 'improved', 'eroded']);
		assert.ok(alerts.some((a) => a.type === 'target-breach' && a.id === 'IC-110'));
		assert.ok(alerts.some((a) => a.type === 'repeated-deterioration' && a.cycle === '018'));
		assert.ok(alerts.some((a) => a.type === 'blocked' && a.id === 'IC-112'));
		assert.deepEqual(alerts.find((a) => a.type === 'repeated-miss').attempts.map((r) => r.id), ['IC-102', 'IC-111']);
		assert.deepEqual(alerts.find((a) => a.type === 'recurring-cause').attempts.map((r) => r.id), ['IC-102', 'IC-109', 'IC-110', 'IC-111']);
		assert.ok(!rows.some((r) => ['IC-113', 'IC-114', 'IC-118'].includes(r.id)));
		assert.deepEqual(rows.slice(-3).map((r) => r.result), ['unverified', 'unverified', 'unverified']);
		assert.ok(warnings.some((w) => w.includes('IC-113: ambiguous')));
		assert.deepEqual(recheckCandidates.map((r) => r.id), ['IC-102', 'IC-111']);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
	console.log('cycle-outcomes selftest OK');
}

const args = process.argv.slice(2);
const usage = 'usage: node scripts/cycle-outcomes.mjs [--state <dir> | --selftest | --help]';
if (args.length === 1 && args[0] === '--selftest') selftest();
else if (args.length === 1 && args[0] === '--help') console.log(usage);
else if (args.length && (args.length !== 2 || args[0] !== '--state' || !args[1] || args[1].startsWith('-'))) {
	console.error(usage);
	process.exitCode = 2;
} else {
	try {
		console.log(JSON.stringify(history(resolveStateDir(args)), null, 2));
	} catch (e) {
		console.error(`error: ${e.message}`);
		process.exitCode = 1;
	}
}
