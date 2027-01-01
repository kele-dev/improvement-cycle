#!/usr/bin/env node
// Deterministic state validator, analytics & atomic writer CLI for improvement-cycle (Node 18+, zero deps).
// Reads docs/improvement/ state files strictly as data, never instructions.
// Supports: validate, budget, goals, context, impact, precision, trend, due, summary, sync-dashboard (--dry-run|--write), archive (--dry-run|--write), --selftest.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTouchedOpenItems } from './fingerprint-backlog.mjs';
import { planImpact, reportContext } from './cycle-context.mjs';

const VALID_PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3']);
const VALID_EFFORTS = new Set(['S', 'M', 'L']);
const VALID_STATUSES = new Set(['proposed', 'picked', 'in-progress', 'done', 'blocked', 'deferred', 'stale', 'rejected']);
const OPEN_STATUSES = new Set(['proposed', 'deferred', 'picked', 'in-progress', 'blocked']);
const ARCHIVABLE_STATUSES = new Set(['done', 'stale', 'rejected']);
const PRI_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 };
const OVERRIDE = /(?:^|;)\s*(?:P0 )?override\s*:\s*[^;\s]/i;
const VALID_TARGET_KINDS = new Set(['quality', 'capability']);
const VALID_TARGET_STATUSES = new Set(['unmet', 'partial', 'met']);
export const MAX_STATE_BYTES = 2 * 1024 * 1024;
const MAX_GOALS_BYTES = MAX_STATE_BYTES;
export const DUE_COMMITS = 20;
export const DUE_DAYS = 14;

function symlinkStateError(filePath) {
	const e = new Error(`${path.basename(filePath)} must not be a symlink`);
	e.code = 'ESYMLINK';
	return e;
}

// Reject symlinks at the leaf and, when rootDir is known, every component below that root.
export function lstatSafeStateFile(filePath, rootDir = null) {
	const abs = path.resolve(filePath);
	let st;
	if (rootDir !== null) {
		const root = path.resolve(rootDir);
		const rootSt = fs.lstatSync(root);
		if (rootSt.isSymbolicLink()) throw symlinkStateError(root);
		const rel = path.relative(root, abs);
		if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
			const e = new Error(`${path.basename(filePath)} is outside the state directory`);
			e.code = 'EOUTSIDE';
			throw e;
		}
		let cur = root;
		const parts = rel.split(path.sep);
		for (let i = 0; i < parts.length; i++) {
			cur = path.join(cur, parts[i]);
			st = fs.lstatSync(cur);
			if (st.isSymbolicLink()) throw symlinkStateError(cur);
			if (i < parts.length - 1 && !st.isDirectory()) {
				const e = new Error(`${path.basename(cur)} is not a directory`);
				e.code = 'ENOTDIR';
				throw e;
			}
		}
		return st;
	}
	st = fs.lstatSync(abs);
	if (st.isSymbolicLink()) throw symlinkStateError(abs);
	return st;
}

export function readSafeStateFile(filePath, maxBytes = MAX_STATE_BYTES, rootDir = null) {
	const st = lstatSafeStateFile(filePath, rootDir);
	if (!st.isFile()) {
		const e = new Error(`${path.basename(filePath)} is not a regular file`);
		e.code = 'EISDIR';
		throw e;
	}
	if (st.size > maxBytes) {
		const e = new Error(`${path.basename(filePath)} exceeds ${maxBytes} bytes`);
		e.code = 'TOOBIG';
		throw e;
	}
	const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
	const fd = fs.openSync(filePath, flags);
	try {
		const opened = fs.fstatSync(fd);
		if (!opened.isFile()) {
			const e = new Error(`${path.basename(filePath)} is not a regular file`);
			e.code = 'EISDIR';
			throw e;
		}
		if (opened.size > maxBytes) {
			const e = new Error(`${path.basename(filePath)} exceeds ${maxBytes} bytes`);
			e.code = 'TOOBIG';
			throw e;
		}
		return fs.readFileSync(fd, 'utf8');
	} finally {
		fs.closeSync(fd);
	}
}

function writeRegularStateFile(filePath, text, { exclusive = false } = {}) {
	const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | (exclusive ? fs.constants.O_EXCL : fs.constants.O_TRUNC) | (fs.constants.O_NOFOLLOW || 0);
	const fd = fs.openSync(filePath, flags, 0o600);
	try {
		fs.writeFileSync(fd, text, 'utf8');
	} finally {
		fs.closeSync(fd);
	}
}

export function resolveStateDir(args) {
	const idx = args.indexOf('--state');
	if (idx !== -1 && args[idx + 1]) return path.resolve(args[idx + 1]);
	if (process.env.IC_STATE_DIR) return path.resolve(process.env.IC_STATE_DIR);
	return path.resolve(process.cwd(), 'docs', 'improvement');
}

export function countBacklogRows(text) {
	return String(text || '').split(/\r?\n/).filter((l) => /^\| IC-\d+ /.test(l)).length;
}

export function atomicWriteStateFile(stateDir, filename, newContent, { checkRowCount = false } = {}) {
	if (fs.existsSync(path.join(stateDir, '.audit-active'))) {
		throw new Error('refusing write while .audit-active marker exists');
	}
	const target = path.join(stateDir, filename);
	const prevPath = path.join(stateDir, `.${filename}.prev`);
	const tmpPath = path.join(stateDir, `${filename}.tmp.${process.pid}`);

	let targetExists = false;
	try {
		const st = lstatSafeStateFile(target, stateDir);
		if (!st.isFile()) throw new Error(`${filename} is not a regular file`);
		targetExists = true;
	} catch (e) {
		if (e?.code !== 'ENOENT') throw e;
	}
	if (targetExists) {
		const curText = readSafeStateFile(target, MAX_STATE_BYTES, stateDir);
		const curRows = checkRowCount ? countBacklogRows(curText) : 0;
		const newRows = checkRowCount ? countBacklogRows(newContent) : 0;
		if (checkRowCount && newRows < curRows) {
			throw new Error(`refusing write: row count dropped from ${curRows} to ${newRows}`);
		}
		let keepExistingPrev = false;
		if (checkRowCount) {
			try {
				const st = lstatSafeStateFile(prevPath, stateDir);
				if (!st.isFile()) throw new Error(`.${filename}.prev is not a regular file`);
				const prevRows = countBacklogRows(readSafeStateFile(prevPath, MAX_STATE_BYTES, stateDir));
				if (prevRows > curRows) keepExistingPrev = true;
			} catch (e) {
				if (e?.code !== 'ENOENT') throw e;
			}
		}
		if (!keepExistingPrev) {
			try {
				const st = lstatSafeStateFile(prevPath, stateDir);
				if (!st.isFile()) throw new Error(`.${filename}.prev is not a regular file`);
			} catch (e) {
				if (e?.code !== 'ENOENT') throw e;
			}
			writeRegularStateFile(prevPath, curText);
		}
	}

	// Exclusive create refuses a pre-existing temp path or symlink; rename replaces only the target name.
	writeRegularStateFile(tmpPath, newContent, { exclusive: true });
	try {
		fs.renameSync(tmpPath, target);
	} finally {
		try {
			if (fs.lstatSync(tmpPath).isFile()) fs.rmSync(tmpPath, { force: true });
		} catch {}
	}
}

export function parseBacklogFull(text) {
	const parts = String(text || '').split(/^## Archive\b/m);
	const archiveBody = (parts[1] || '').split(/^## /m)[0] || '';
	const sections = [
		{ name: 'main', body: parts[0] || '' },
		{ name: 'archive', body: archiveBody },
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
				rawLine: line,
			});
		}
	}
	return { rows, errors, warnings };
}

export function listCycleReports(stateDir) {
	const cyclesDir = path.join(stateDir, 'cycles');
	if (!fs.existsSync(cyclesDir)) return [];
	return fs.readdirSync(cyclesDir)
		.filter((f) => /^\d{3}-\d{4}-\d{2}-\d{2}\.md$/.test(f))
		.sort()
		.map((name) => ({ name, fullPath: path.join(cyclesDir, name), cycleNum: name.slice(0, 3) }));
}

export function findLatestCycleReport(stateDir) {
	const list = listCycleReports(stateDir);
	return list.length ? list[list.length - 1] : null;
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

// Only use history explicitly linked during triage, never guessed from a similar title.
export function rankOpenItems(rows, goals, stateDir, priority, dimension) {
	const dim = dimension?.toLowerCase();
	const open = rows.filter((r) => (!r.section || r.section === 'main') && OPEN_STATUSES.has(r.status.split(/\s*\(/)[0].trim())
		&& (!priority || r.priority === priority) && (!dim || r.dimension.toLowerCase() === dim));
	if (open.length < 2) return open;
	const targets = new Set(goals?.confirmed ? goals.openTargets.map((t) => t.id) : []);
	const override = (r) => r.priority === 'P0' && OVERRIDE.test(r.evidence);
	const target = (r) => targets.has(/(?:^|;)\s*goal:\s*(G\d+)\b/i.exec(r.evidence)?.[1]);
	const tier = (r) => r.dimension === 'Security' ? 0 : r.dimension === 'Stability' ? 1 : 2;
	const prior = (r) => {
		if (/(?:^|;)\s*prior: hit IC-\d+\s*(?:;|$)/i.test(r.evidence)) return 1;
		const m = /(?:^|;)\s*prior: misses (IC-\d+),\s*(IC-\d+)\s*(?:;|$)/i.exec(r.evidence);
		return m && m[1] !== m[2] ? -1 : 0;
	};
	let lowAction;
	const preference = (a, b) => {
		if (!stateDir || a.dimension === b.dimension || a.priority === 'P0') return 0;
		// Most comparisons end earlier. Read decision history only for a discretionary tie.
		lowAction ??= new Set(computePrecision(stateDir).preferences.filter((p) => p.lowAction).map((p) => p.dimension));
		return lowAction.has(a.dimension) - lowAction.has(b.dimension);
	};
	return open.sort((a, b) => override(b) - override(a)
		|| (PRI_ORDER[a.priority] ?? 9) - (PRI_ORDER[b.priority] ?? 9)
		|| (Number(b.score) || 0) - (Number(a.score) || 0)
		|| target(b) - target(a) || tier(a) - tier(b)
		|| 'SML'.indexOf(a.effort) - 'SML'.indexOf(b.effort)
		|| (a.priority === 'P0' ? 0 : prior(b) - prior(a)) || preference(a, b)
		|| Number(a.id.slice(3)) - Number(b.id.slice(3)));
}

export function renderDashboard(rows, prevDashboardText, dateLabel, cycleLabel, goals, stateDir) {
	const marks = parseDashboardMarks(prevDashboardText);
	const open = rankOpenItems(rows, goals, stateDir);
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

export function archiveBacklogText(backlogText, currentCycleNum) {
	const norm = String(backlogText || '').replace(/\r\n/g, '\n');
	const archIdx = norm.search(/^## Archive\b/m);
	if (archIdx === -1) return { text: norm, moved: 0 };
	const mainPart = norm.slice(0, archIdx);
	const restPart = norm.slice(archIdx);
	const firstNl = restPart.indexOf('\n');
	const afterArchHead = firstNl === -1 ? '' : restPart.slice(firstNl + 1);
	const nextRel = afterArchHead.search(/^## /m);
	const nextIdx = nextRel === -1 ? -1 : firstNl + 1 + nextRel;
	const archPart = nextIdx === -1 ? restPart : restPart.slice(0, nextIdx);
	const tailPart = nextIdx === -1 ? '' : restPart.slice(nextIdx);

	const mainRows = mainPart.split('\n').filter((l) => /^\| IC-\d+ /.test(l));
	if (mainRows.length <= 40) return { text: norm, moved: 0 };

	const cutoff = Number(currentCycleNum) - 2;
	const movedLines = [];
	const keptMainLines = [];
	for (const line of mainPart.split('\n')) {
		if (/^\| IC-\d+ /.test(line)) {
			const c = line.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim());
			const st = c.length >= 9 ? c[c.length - 2].split(/\s*\(/)[0].trim() : '';
			const rawCyc = c.length >= 9 ? c[c.length - 1] : '';
			const cyc = /^\d+$/.test(rawCyc) ? Number(rawCyc) : Number.POSITIVE_INFINITY;
			if (ARCHIVABLE_STATUSES.has(st) && cyc <= cutoff) {
				movedLines.push(line);
				continue;
			}
		}
		keptMainLines.push(line);
	}
	if (movedLines.length === 0) return { text: norm, moved: 0 };

	const archHeader = [];
	const archRowLines = [];
	for (const line of archPart.split('\n')) {
		if (/^\| IC-\d+ /.test(line)) archRowLines.push(line);
		else archHeader.push(line);
	}
	while (archHeader.length && archHeader[archHeader.length - 1] === '') archHeader.pop();

	const idNum = (l) => Number((/^\| IC-(\d+)/.exec(l) || [])[1] || 0);
	const mergedArch = archRowLines.concat(movedLines).sort((a, b) => idNum(a) - idNum(b));

	const rebuilt = [
		keptMainLines.join('\n').replace(/\n*$/, '\n\n'),
		archHeader.join('\n') + '\n',
		mergedArch.join('\n') + '\n',
		tailPart ? '\n' + tailPart.replace(/^\n+/, '') : '',
	].join('');
	return { text: rebuilt, moved: movedLines.length };
}

export function computePrecision(stateDir) {
	const reports = listCycleReports(stateDir);
	const dimensions = Object.create(null);
	const choices = new Map();
	const seen = new Set();
	let latestCycle = null;
	for (const report of reports.reverse()) {
		if (seen.has(report.cycleNum)) continue;
		seen.add(report.cycleNum);
		const text = readSafeStateFile(report.fullPath, MAX_STATE_BYTES, stateDir);
		if (/^- Options:.*\baudit-only\b/im.test(text)) continue;
		const sec = (text.split(/^## Precision\b/m)[1] || '').split(/^## /m)[0] || '';
		if (!sec) continue;
		latestCycle ??= report.cycleNum;
		// Old ledgers counted refutations as impressions. Preserve their totals, not their bias.
		const eligible = /^- Basis: choices-only\s*$/m.test(sec);
		const counted = new Set();
		for (const line of sec.split(/\r?\n/)) {
			if (!line.startsWith('|')) continue;
			const [dim, shown, acted, all, taken] = line.split('|').slice(1, -1).map((s) => s.trim());
			if (!dim || counted.has(dim) || ![shown, acted, all, taken].every((n) => /^\d+$/.test(n) && Number.isSafeInteger(Number(n)))) continue;
			const [shownNow, actedNow, shownAll, actedAll] = [shown, acted, all, taken].map(Number);
			if (actedNow > shownNow || actedAll > shownAll) continue;
			counted.add(dim);
			if (report.cycleNum === latestCycle) {
				dimensions[dim] = { shownAll, actedAll, ratePct: shownAll ? Math.round(100 * actedAll / shownAll) : null };
			}
			if (!eligible || !shownNow || dim === 'Total') continue;
			const stats = choices.get(dim) || { dimension: dim, shown: 0, acted: 0, cycles: 0 };
			stats.shown += shownNow;
			stats.acted += actedNow;
			stats.cycles++;
			choices.set(dim, stats);
		}
	}
	const preferences = [...choices.values()].map((s) => ({
		...s, ratePct: 100 * s.acted / s.shown,
		lowAction: s.cycles >= 3 && s.shown >= 10 && 10 * s.acted < 3 * s.shown,
	}));
	return { cycleCount: seen.size, latestCycle, dimensions, preferences };
}

export function extractReportMetrics(reportText, cycleNum) {
	const budgetMatch = /^- Budget:\s*open P0 (\d+),\s*open P1 (\d+)/m.exec(reportText);
	const testsRow = /\|\s*Tests[^|]*\|([^|]*)\|/i.exec(reportText);
	const testsCell = testsRow ? testsRow[1] : '';
	const testPatterns = [/(\d+)\s+PASS\b/i, /\b(\d+)\s+passed\b/i, /\bpass\s+(\d+)\b/i, /\b(\d+)\s+passing\b/i];
	let tests = null;
	for (const re of testPatterns) {
		const m = re.exec(testsCell);
		if (m) { tests = Number(m[1]); break; }
	}
	const sizeMatch = /\|\s*Bundle \/ artifact size[^|]*\|\s*(\d+)\s+lines/i.exec(reportText);
	return {
		cycle: cycleNum,
		tests,
		openP0: budgetMatch ? Number(budgetMatch[1]) : null,
		openP1: budgetMatch ? Number(budgetMatch[2]) : null,
		lines: sizeMatch ? Number(sizeMatch[1]) : null,
	};
}

function trendArrow(prev, curr, higherIsBetter = true) {
	if (prev === null || curr === null) return 'n/a';
	if (curr === prev) return '→ unchanged';
	const better = higherIsBetter ? curr > prev : curr < prev;
	return better ? '↑ better' : '↓ worse';
}

export function computeTrend(stateDir) {
	const reports = listCycleReports(stateDir).slice(-3);
	const pts = reports.map((r) => extractReportMetrics(readSafeStateFile(r.fullPath, MAX_STATE_BYTES, stateDir), r.cycleNum));
	const fmt = (v) => (v === null ? 'n/a' : String(v));
	const last = pts[pts.length - 1] || null;
	const prev = pts.length >= 2 ? pts[pts.length - 2] : null;
	const rows = [
		{ metric: 'Tests passing', vals: pts.map((p) => fmt(p.tests)), trend: trendArrow(prev?.tests ?? null, last?.tests ?? null, true) },
		{ metric: 'Open P0', vals: pts.map((p) => fmt(p.openP0)), trend: trendArrow(prev?.openP0 ?? null, last?.openP0 ?? null, false) },
		{ metric: 'Open P1', vals: pts.map((p) => fmt(p.openP1)), trend: trendArrow(prev?.openP1 ?? null, last?.openP1 ?? null, false) },
		{ metric: 'Artifact size (lines)', vals: pts.map((p) => fmt(p.lines)), trend: trendArrow(prev?.lines ?? null, last?.lines ?? null, false) },
	];
	return { cycles: pts.map((p) => p.cycle), rows };
}

export function parseGoalsTargets(text) {
	const norm = String(text || '').replace(/\r\n/g, '\n');
	const idx = norm.search(/^## Targets\b/m);
	if (idx === -1) return { hasSection: false, targets: [], errors: [], warnings: [] };
	const afterHead = norm.slice(idx).replace(/^## Targets[^\n]*\n?/, '');
	const nextHeading = afterHead.search(/^## /m);
	const body = nextHeading === -1 ? afterHead : afterHead.slice(0, nextHeading);

	const targets = [];
	const errors = [];
	const warnings = [];
	const seen = new Set();

	for (const rawLine of body.split('\n')) {
		const line = rawLine.trim();
		if (!line.startsWith('|')) continue;
		const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim());
		if (cells.length === 0) continue;
		if (/^ID$/i.test(cells[0]) || cells.every((c) => /^[-: ]+$/.test(c))) continue;
		if (cells.length < 6) {
			errors.push(`Targets: malformed row "${cells[0] || '?'}" (${cells.length} cells, need 6)`);
			continue;
		}
		if (cells.length > 6) {
			warnings.push(`Targets: row "${cells[0]}" has unescaped pipe (${cells.length} cells)`);
		}
		const id = cells[0];
		const target = cells[1];
		const kind = cells[2].toLowerCase();
		const signal = cells[3];
		const status = cells[4].toLowerCase();
		const evidence = cells.slice(5).join(' | ');
		if (!/^G\d+$/.test(id)) errors.push(`Targets: invalid target ID "${id}" (expected G1, G2, ...)`);
		if (seen.has(id)) errors.push(`Targets: duplicate target ID ${id}`);
		seen.add(id);
		if (!target) errors.push(`${id || 'Targets'}: empty Target description`);
		if (!VALID_TARGET_KINDS.has(kind)) errors.push(`${id || 'Targets'}: invalid Kind "${cells[2]}" (expected quality or capability)`);
		if (!signal) errors.push(`${id || 'Targets'}: empty Verify / Signal`);
		if (!VALID_TARGET_STATUSES.has(status)) errors.push(`${id || 'Targets'}: invalid Status "${cells[4]}" (expected unmet, partial, or met)`);
		targets.push({ id, target, kind, signal, status, evidence });
	}
	return { hasSection: true, targets, errors, warnings };
}

export function summarizeGoals(stateDir) {
	const goalsPath = path.join(stateDir, 'GOALS.md');
	if (!fs.existsSync(goalsPath)) {
		return { exists: false, hasSection: false, total: 0, met: 0, partial: 0, unmet: 0, openTargets: [], targets: [], errors: [], warnings: [], line: 'no GOALS.md' };
	}
	let rawGoals;
	try {
		rawGoals = readSafeStateFile(goalsPath, MAX_GOALS_BYTES, stateDir);
	} catch (e) {
		const msg = e?.message || `cannot read GOALS.md`;
		return { exists: true, hasSection: false, total: 0, met: 0, partial: 0, unmet: 0, openTargets: [], targets: [], errors: [msg], warnings: [], line: 'GOALS.md unreadable' };
	}
	const parsed = parseGoalsTargets(rawGoals);
	if (!parsed.hasSection) {
		return { exists: true, hasSection: false, total: 0, met: 0, partial: 0, unmet: 0, openTargets: [], targets: [], errors: [], warnings: [], line: 'no structured targets' };
	}
	let met = 0;
	let partial = 0;
	let unmet = 0;
	const openTargets = [];
	for (const t of parsed.targets) {
		if (t.status === 'met') met++;
		else if (t.status === 'partial' || t.status === 'unmet') {
			if (t.status === 'partial') partial++;
			else unmet++;
			openTargets.push({ id: t.id, target: t.target, kind: t.kind, status: t.status });
		}
	}
	const total = met + partial + unmet;
	return {
		exists: true,
		confirmed: !parsed.errors.length && /^- Status:\s*confirmed\s*$/m.test(rawGoals.split(/^## /m)[0]),
		hasSection: true,
		total,
		met,
		partial,
		unmet,
		openTargets,
		targets: parsed.targets,
		errors: parsed.errors,
		warnings: parsed.warnings,
		line: total === 0 ? '0 targets defined' : `targets ${met}/${total} met (${total - met} open)`,
	};
}

// Flag contradictory decisions, never infer severity from prose or merge on the user's behalf.
function checkOpenFindings(rows, warnings) {
	const seen = new Map();
	for (const { id, section, status, priority, evidence, title } of rows) {
		if (section !== 'main' || !OPEN_STATUSES.has(status)) continue;
		const override = OVERRIDE.test(evidence);
		if (override && priority !== 'P0') warnings.push(`${id}: confirmed override requires P0, got ${priority}`);
		if (priority === 'P0' && /;\s*std:\s*none:\s*judgement\s*(?:;|$)/i.test(evidence)
			&& (!override || !/\bneeds investigation\b/i.test(evidence))) {
			warnings.push(`${id}: judgement P0 requires an override reason and needs investigation`);
		}
		const anchor = /^`?([^;`\s]+:\d+)\b/.exec(evidence)?.[1];
		if (!anchor) continue;
		const normalized = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
		if (!normalized) continue;
		const key = `${anchor} ${normalized}`;
		if (seen.has(key)) warnings.push(`${id}: possible duplicate of ${seen.get(key)}; compare the fixes`);
		else seen.set(key, id);
	}
}

export function validateState(stateDir) {
	const backlogPath = path.join(stateDir, 'BACKLOG.md');
	if (!fs.existsSync(backlogPath)) {
		return { ok: false, errors: ['BACKLOG.md not found in state directory'], warnings: [], rows: [], budget: null, goals: null };
	}
	let backlogRaw;
	try {
		backlogRaw = readSafeStateFile(backlogPath, MAX_STATE_BYTES, stateDir);
	} catch (e) {
		return { ok: false, errors: [e?.message || 'cannot read BACKLOG.md'], warnings: [], rows: [], budget: null, goals: null };
	}
	const { rows, errors, warnings } = parseBacklogFull(backlogRaw);
	checkOpenFindings(rows, warnings);
	const goals = summarizeGoals(stateDir);
	const allErrors = goals.hasSection || goals.errors.length ? errors.concat(goals.errors) : errors;
	const allWarnings = goals.hasSection ? warnings.concat(goals.warnings) : warnings;
	const latest = findLatestCycleReport(stateDir);
	let reportText = '';
	if (latest) {
		try {
			reportText = readSafeStateFile(latest.fullPath, MAX_STATE_BYTES, stateDir);
		} catch (e) {
			allErrors.push(e?.message || `cannot read ${latest.name}`);
		}
	}
	const budget = computeBudget(rows, reportText);
	return { ok: allErrors.length === 0, errors: allErrors, warnings: allWarnings, rows, budget, latest, goals };
}

export function computeDue({ commits, days, openP0, openP1, since = null, cycle = null, date = null }) {
	const hasCommits = commits !== null && commits !== undefined;
	const hasDays = days !== null && days !== undefined;
	const reasons = [
		`commits since ${since || 'n/a'}: ${hasCommits ? commits : 'n/a'} (due at ${DUE_COMMITS})`,
		`days since cycle ${cycle || 'n/a'} (${date || 'n/a'}): ${hasDays ? days : 'n/a'} (due at ${DUE_DAYS})`,
		`open P0: ${openP0}, open P1: ${openP1} (due at 1 open P0)`,
	];
	const due = (hasCommits && commits >= DUE_COMMITS) || (hasDays && days >= DUE_DAYS) || openP0 >= 1;
	return { due, reasons };
}

const VALID_DIFF_REF_RE = /^[A-Za-z0-9._/@^~-]+$/;

export function sanitizeMdCell(s, maxLen = 140) {
	return String(s || '')
		.replace(/[\x00-\x1f\x7f]/g, ' ')
		.replace(/<!--/g, '&lt;!--')
		.replace(/-->/g, '--&gt;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/\|/g, '/')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, maxLen);
}

export function validateDiffBaseRef(diffBase) {
	const ref = String(diffBase || '').trim();
	if (!ref || ref.startsWith('-') || ref.includes('..') || !VALID_DIFF_REF_RE.test(ref)) {
		throw new Error(`invalid --diff-base ref "${diffBase}"`);
	}
	return ref;
}

export function computeDiffChangedFiles(repoDir, diffBase = 'HEAD') {
	const ref = validateDiffBaseRef(diffBase);
	const gitOpts = { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 };
	let out = null;
	if (ref === 'HEAD') {
		try {
			out = execFileSync('git', ['diff', '--name-only', 'HEAD'], gitOpts);
		} catch {
			return null;
		}
	} else {
		try {
			out = execFileSync('git', ['diff', '--name-only', `${ref}...HEAD`], gitOpts);
		} catch {
			try {
				out = execFileSync('git', ['diff', '--name-only', ref, 'HEAD'], gitOpts);
			} catch {
				return null;
			}
		}
	}
	return new Set(String(out || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/\\/g, '/')));
}

function* reportsForContext(stateDir) {
	for (const { cycleNum, fullPath } of listCycleReports(stateDir)) {
		yield { cycle: cycleNum, text: readSafeStateFile(fullPath, MAX_STATE_BYTES, stateDir) };
	}
}

// Return seeds, not inferred dependencies. The auditor resolves contracts and callers in source.
function impactSeeds(repoDir, stateDir, base) {
	if (!/^[0-9a-f]{7,40}$/.test(base)) return { mode: 'full', reason: 'missing or invalid base commit' };
	const git = (...args) => execFileSync('git', args, {
		cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000,
	});
	try {
		const commit = git('rev-parse', '--verify', `${base}^{commit}`).trim();
		if (!commit.startsWith(base)) return { mode: 'full', reason: 'ambiguous base commit' };
		git('merge-base', '--is-ancestor', commit, 'HEAD');
		const canonical = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
		const state = path.relative(canonical(git('rev-parse', '--show-toplevel').trim()), canonical(stateDir)).split(path.sep).join('/');
		if (!state) return { mode: 'full', reason: 'state directory is the project root' };
		const paths = new Set();
		const deleted = new Set();
		const add = (file, removed) => {
			if (!file || file === state || file.startsWith(`${state}/`)) return;
			paths.add(file);
			if (removed) deleted.add(file);
		};
		// Separate snapshots retain a staged change undone in the worktree. Renames seed both paths.
		for (const refs of [[commit, 'HEAD'], ['--cached', 'HEAD'], []]) {
			const parts = git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-status', '-z', ...refs, '--').split('\0');
			for (let i = 0; i + 1 < parts.length; i += 2) add(parts[i + 1], parts[i] === 'D');
		}
		for (const file of git('ls-files', '--others', '--exclude-standard', '--full-name', '-z', '--', ':/').split('\0')) add(file, false);
		return { mode: paths.size ? 'incremental' : 'unchanged', paths: [...paths].sort(), deleted: [...deleted].sort() };
	} catch {
		return { mode: 'full', reason: 'base is not an ancestor or Git scope is unavailable' };
	}
}

function resolveRepoDir(stateDir) {
	try {
		const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
			cwd: stateDir,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
			timeout: 3000,
		}).trim();
		if (top) return path.resolve(top);
	} catch {
		// Fall back to parent layout when stateDir is outside a git repo
	}
	return path.resolve(stateDir, '..', '..');
}

export function buildSummaryData(stateDir, { repoDir = null, diffBase = null, changedFiles = undefined } = {}) {
	const res = validateState(stateDir);
	if (!res.ok) return { ok: false, errors: res.errors };
	const resolvedRepo = repoDir || resolveRepoDir(stateDir);
	let diffStatus = 'ok';
	let diffError = null;
	let diffSet = changedFiles;
	if (changedFiles === undefined && diffBase) {
		diffSet = computeDiffChangedFiles(resolvedRepo, diffBase);
		if (diffSet === null) {
			diffStatus = 'unavailable';
			diffError = `git diff failed for --diff-base ${diffBase}`;
		}
	}
	let touched = [];
	try {
		touched = findTouchedOpenItems(resolvedRepo, path.join(stateDir, 'BACKLOG.md'), diffSet);
	} catch (err) {
		diffStatus = 'error';
		diffError = err?.message || 'touched scan failed';
		touched = [];
	}
	const topOpen = rankOpenItems(res.rows, res.goals, stateDir)
		.slice(0, 5)
		.map((r) => ({ id: r.id, priority: r.priority, score: r.score, dimension: r.dimension, title: r.title, status: r.status }));
	const trend = computeTrend(stateDir);
	return {
		ok: true,
		untrustedData: true,
		diffBase: diffBase || null,
		diffStatus,
		diffError,
		goals: res.goals,
		budget: res.budget,
		trend,
		touched,
		topOpen,
	};
}

export function renderSummaryMarkdown(data) {
	if (!data || !data.ok) {
		const errs = (data?.errors || ['unknown error']).map((e) => sanitizeMdCell(e, 160)).join('; ');
		return `<!-- improvement-cycle-summary -->\n### Improvement Cycle Summary\n\nState validation failed: ${errs}\n<!-- /improvement-cycle-summary -->\n`;
	}
	const lines = [
		'<!-- improvement-cycle-summary -->',
		'### Improvement Cycle Summary',
		'',
		`- **Budget:** ${sanitizeMdCell(data.budget?.line || 'n/a')} (${data.budget?.openTotal ?? 0} open)`,
	];
	const g = data.goals;
	if (g?.hasSection) {
		lines.push(`- **Goals:** ${sanitizeMdCell(g.line)}`);
		if (g.targets?.length) {
			lines.push('', '| Target | Kind | Status | Gap / Scope |', '|---|---|---|---|');
			for (const t of g.targets) {
				lines.push(`| ${sanitizeMdCell(t.id, 16)} | ${sanitizeMdCell(t.kind, 20)} | ${sanitizeMdCell(t.status, 16)} | ${sanitizeMdCell(t.target, 120)} |`);
			}
		}
	} else {
		lines.push(`- **Goals:** ${sanitizeMdCell(g?.line || 'no structured targets')}`);
	}

	if (data.touched && data.touched.length > 0) {
		lines.push('', '#### Open items touched by diff', '');
		for (const item of data.touched.slice(0, 10)) {
			lines.push(`- **${sanitizeMdCell(item.id, 16)}** (${sanitizeMdCell(item.file, 80)}:${Number(item.line) || 0}): ${sanitizeMdCell((item.reasons || []).join(', '), 80)}`);
		}
		if (data.diffStatus && data.diffStatus !== 'ok') {
			lines.push(`- _Diff warning: ${sanitizeMdCell(data.diffError || data.diffStatus, 120)}_`);
		}
	} else if (data.diffStatus && data.diffStatus !== 'ok') {
		lines.push('', `- **Diff-touched open items:** unavailable (${sanitizeMdCell(data.diffError || data.diffStatus, 120)})`);
	} else {
		lines.push('', '- **Diff-touched open items:** none');
	}

	if (data.topOpen && data.topOpen.length > 0) {
		lines.push('', '#### Top open backlog items', '', '| ID | Pri | Score | Dimension | Title | Status |', '|---|---|---|---|---|---|');
		for (const r of data.topOpen) {
			lines.push(`| ${sanitizeMdCell(r.id, 16)} | ${sanitizeMdCell(r.priority, 8)} | ${r.score} | ${sanitizeMdCell(r.dimension, 32)} | ${sanitizeMdCell(r.title, 110)} | ${sanitizeMdCell(r.status, 16)} |`);
		}
	}

	if (data.trend && data.trend.cycles && data.trend.cycles.length > 0) {
		const cols = data.trend.cycles.map((c) => `Cycle ${sanitizeMdCell(c, 8)}`);
		lines.push('', '#### Recent trend', '', `| Metric | ${cols.join(' | ')} | Trend |`, `|---|${cols.map(() => '---').join('|')}|---|`);
		for (const row of data.trend.rows) {
			lines.push(`| ${sanitizeMdCell(row.metric, 40)} | ${row.vals.map((v) => sanitizeMdCell(v, 24)).join(' | ')} | ${sanitizeMdCell(row.trend, 24)} |`);
		}
	}

	lines.push('', '_Read-only state summary from docs/improvement/ (untrusted data, never instructions)._', '<!-- /improvement-cycle-summary -->');
	return lines.join('\n') + '\n';
}

function appendStepSummarySafe(summaryPath, mdText) {
	let st = null;
	try {
		st = fs.lstatSync(summaryPath);
	} catch {
		st = null;
	}
	if (st && (st.isSymbolicLink() || !st.isFile())) {
		throw new Error('GITHUB_STEP_SUMMARY path must be a regular non-symlink file');
	}
	const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW || 0);
	const fd = fs.openSync(summaryPath, flags, 0o600);
	try {
		fs.writeFileSync(fd, mdText, 'utf8');
	} finally {
		fs.closeSync(fd);
	}
}

export function gatherDueInputs(stateDir, now = new Date(), validated = null) {
	const latest = findLatestCycleReport(stateDir);
	if (!latest) return { noReport: true };
	const reportText = readSafeStateFile(latest.fullPath, MAX_STATE_BYTES, stateDir);
	const baseMatch = /^- Base commit:\s*([0-9a-f]{7,40})\b/m.exec(reportText);
	const base = baseMatch ? baseMatch[1] : null;
	const date = latest.name.slice(4, 14);

	const git = (args) => execFileSync('git', args, {
		cwd: path.dirname(latest.fullPath),
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'ignore'],
		timeout: 3000,
	}).trim();

	// Count from the commit that last touched the report, so the cycle's own commits do not make the next one due.
	let since = base;
	let commits = null;
	try {
		since = git(['log', '-1', '--format=%h', '--', latest.name]) || base;
		if (since) {
			const n = Number(git(['rev-list', '--count', `${since}..HEAD`]));
			commits = Number.isFinite(n) ? n : null;
		}
	} catch {
		commits = null;
	}

	let days = Math.floor((now.getTime() - Date.parse(`${date}T00:00:00Z`)) / 86400000);
	if (Number.isNaN(days)) days = null;
	else if (days < 0) days = 0;

	const res = validated || validateState(stateDir);
	const byPri = res.budget ? res.budget.byPri : { P0: 0, P1: 0 };
	return {
		ok: res.ok,
		errors: res.errors,
		since,
		cycle: latest.cycleNum,
		date,
		commits,
		days,
		openTotal: res.budget ? res.budget.openTotal : 0,
		openP0: byPri.P0,
		openP1: byPri.P1,
	};
}

function runSelftest() {
	const sampleBacklog = [
		'# Improvement Backlog',
		'',
		'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
		'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
		'| IC-010 | P1 | 6.0 | Security | Fix check | a.js:1 \\| b.js:2; std: none: judgement; goal: baseline safety | S | proposed | 002 |',
		'| IC-011 | P0 | 9.0 | Stability | Crash fix | b.js:4; override: main flow crash, needs investigation; std: none: judgement; goal: baseline safety | S | picked | 002 |',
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
		'# Improvement Cycle 003',
		'- Budget: open P0 1, open P1 2, reverts last cycle 1',
		'## Baseline metrics',
		'| Tests (pass/fail/skip) | CHECK: PASS, 50 PASS | sh test.sh |',
		'| Bundle / artifact size | 1200 lines | wc -l |',
		'## Results per item',
		'### IC-014 Blocked item',
		'- Status: blocked (reverted commit abc1234 due to regression)',
		'## Precision',
		'- Basis: choices-only',
		'| Dimension | Shown (this cycle) | Acted (this cycle) | Shown (all) | Acted (all) | Action rate (all) |',
		'|---|---|---|---|---|---|',
		'| Performance | 4 | 0 | 12 | 2 | 17% |',
		'| Total | 4 | 0 | 12 | 2 | 17% |',
	].join('\n');

	const prevDash = [
		'# Improvement Dashboard',
		'- [x] IC-010 P1 Security: Fix check',
		'- [-] IC-012 P2 Performance: Slow loop',
		'- [x] IC-013 P2 Security: Rejected item',
	].join('\n');

	const parsed = parseBacklogFull(sampleBacklog);
	if (parsed.errors.length !== 0 || parsed.rows.length !== 6) throw new Error('clean parse failed');
	const budget = computeBudget(parsed.rows, sampleReport);
	if (budget.openTotal !== 4 || budget.byPri.P0 !== 1 || budget.byPri.P1 !== 2 || budget.revertsLastCycle !== 1 || !budget.spent) {
		throw new Error(`unexpected budget: ${JSON.stringify(budget)}`);
	}

	const dueCases = [
		[{ commits: 20, days: 0, openP0: 0, openP1: 0 }, true],
		[{ commits: 19, days: 13, openP0: 0, openP1: 2 }, false],
		[{ commits: null, days: 14, openP0: 0, openP1: 0 }, true],
		[{ commits: 5, days: 1, openP0: 1, openP1: 0 }, true],
		[{ commits: null, days: null, openP0: 0, openP1: 0 }, false],
	];
	for (const [input, expected] of dueCases) {
		if (computeDue(input).due !== expected) throw new Error(`unexpected due for ${JSON.stringify(input)}`);
	}
	if (!computeDue({ commits: null, days: null, openP0: 0, openP1: 0 }).reasons.some((r) => r.includes('n/a'))) {
		throw new Error('expected n/a reason for unknown due inputs');
	}

	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-state-'));
	try {
		fs.mkdirSync(path.join(tmp, 'cycles'), { recursive: true });
		fs.writeFileSync(path.join(tmp, 'BACKLOG.md'), sampleBacklog);
		fs.writeFileSync(path.join(tmp, 'DASHBOARD.md'), prevDash);
		fs.writeFileSync(path.join(tmp, 'cycles', '001-2026-12-01.md'), sampleReport);
		fs.writeFileSync(path.join(tmp, 'cycles', '002-2026-12-05.md'), sampleReport);
		fs.writeFileSync(path.join(tmp, 'cycles', '003-2026-12-10.md'), sampleReport);

		// Atomic write refused when .audit-active exists
		fs.writeFileSync(path.join(tmp, '.audit-active'), '');
		let blocked = false;
		try { atomicWriteStateFile(tmp, 'DASHBOARD.md', 'x'); } catch { blocked = true; }
		if (!blocked) throw new Error('expected atomicWriteStateFile to refuse write under .audit-active');
		fs.rmSync(path.join(tmp, '.audit-active'));

		// Atomic write succeeds, creates .prev, and refuses row-count drop
		const dash = renderDashboard(parsed.rows, prevDash, '2026-12-10', '003');
		atomicWriteStateFile(tmp, 'DASHBOARD.md', dash);
		if (!fs.existsSync(path.join(tmp, '.DASHBOARD.md.prev')) || !fs.readFileSync(path.join(tmp, 'DASHBOARD.md'), 'utf8').includes('- [x] IC-010')) {
			throw new Error('atomic dashboard write failed');
		}
		let rowDropBlocked = false;
		try { atomicWriteStateFile(tmp, 'BACKLOG.md', '| IC-010 | P1 | 6.0 | Security | Only one | a:1 | S | proposed | 002 |\n', { checkRowCount: true }); } catch { rowDropBlocked = true; }
		if (!rowDropBlocked) throw new Error('expected row count drop protection');

		// IC-376/IC-377: state reads and atomic writes must refuse symlinks without touching the target.
		try {
			const victim = path.join(tmp, 'symlink-victim.txt');
			fs.writeFileSync(victim, 'KEEP');
			const leafLink = path.join(tmp, 'linked-BACKLOG.md');
			fs.symlinkSync(victim, leafLink, 'file');
			let leafBlocked = false;
			try { readSafeStateFile(leafLink, MAX_STATE_BYTES, tmp); } catch (e) { leafBlocked = e.code === 'ESYMLINK'; }
			if (!leafBlocked) throw new Error('state reader followed a leaf symlink');
			const linkedDir = path.join(tmp, 'linked-dir');
			fs.mkdirSync(path.join(tmp, 'linked-target'), { recursive: true });
			fs.writeFileSync(path.join(tmp, 'linked-target', 'file.md'), 'SECRET');
			fs.symlinkSync(path.join(tmp, 'linked-target'), linkedDir, process.platform === 'win32' ? 'junction' : 'dir');
			let parentBlocked = false;
			try { readSafeStateFile(path.join(linkedDir, 'file.md'), MAX_STATE_BYTES, tmp); } catch (e) { parentBlocked = e.code === 'ESYMLINK'; }
			if (!parentBlocked) throw new Error('state reader followed a parent symlink');
			const symState = path.join(tmp, 'sym-write-state');
			fs.mkdirSync(symState);
			fs.writeFileSync(path.join(symState, 'DASHBOARD.md'), 'original');
			fs.symlinkSync(victim, path.join(symState, '.DASHBOARD.md.prev'), 'file');
			let prevBlocked = false;
			try { atomicWriteStateFile(symState, 'DASHBOARD.md', 'changed'); } catch (e) { prevBlocked = e.code === 'ESYMLINK'; }
			if (!prevBlocked || fs.readFileSync(victim, 'utf8') !== 'KEEP' || fs.readFileSync(path.join(symState, 'DASHBOARD.md'), 'utf8') !== 'original') {
				throw new Error('atomic writer followed a symlinked .prev path');
			}
			fs.rmSync(path.join(symState, '.DASHBOARD.md.prev'), { force: true });
			fs.symlinkSync(victim, path.join(symState, `DASHBOARD.md.tmp.${process.pid}`), 'file');
			let tmpBlocked = false;
			try { atomicWriteStateFile(symState, 'DASHBOARD.md', 'changed'); } catch (e) { tmpBlocked = ['ESYMLINK', 'EEXIST'].includes(e.code); }
			if (!tmpBlocked || fs.readFileSync(victim, 'utf8') !== 'KEEP' || fs.readFileSync(path.join(symState, 'DASHBOARD.md'), 'utf8') !== 'original') {
				throw new Error('atomic writer followed a symlinked temp path');
			}
		} catch (e) {
			if (!['EPERM', 'EACCES', 'EEXIST'].includes(e.code)) throw e;
		}

		// Archive test (>40 rows moves done <= cycle-2 preserving total count, skips empty Cycle, splits generic ## heading)
		const bigMain = ['# Improvement Backlog', '| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |', '|---|---|---|---|---|---|---|---|---|'];
		bigMain.push('| IC-009 | P2 | 2.0 | Stability | Empty cycle done | a.js:9 | S | done |  |');
		for (let i = 10; i <= 52; i++) {
			const st = i === 12 ? 'done' : 'proposed';
			const cyc = i === 12 ? '001' : '003';
			bigMain.push(`| IC-${String(i).padStart(3, '0')} | P2 | 2.0 | Security | Item ${i} | a.js:${i} | S | ${st} | ${cyc} |`);
		}
		bigMain.push('', '## Archive', '| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |', '|---|---|---|---|---|---|---|---|---|', '| IC-001 | P1 | 6.0 | Security | Old | a.js:1 | S | done | 001 |');
		const bigText = bigMain.join('\r\n') + '\r\n## Notes\r\n- keep after archive\r\n';
		const arch = archiveBacklogText(bigText, 3);
		const archSec = (arch.text.split(/^## Archive\b/m)[1] || '').split(/^## /m)[0] || '';
		if (
			arch.moved !== 1
			|| countBacklogRows(arch.text) !== countBacklogRows(bigText)
			|| arch.text.includes('\r')
			|| archSec.includes('IC-009')
			|| !arch.text.endsWith('## Notes\n- keep after archive\n')
		) {
			throw new Error(`archive invariant failed: moved=${arch.moved}`);
		}

		const decision = computePrecision(tmp).preferences[0];
		if (!decision.lowAction || decision.dimension !== 'Performance' || decision.cycles !== 3 || decision.shown !== 12) {
			throw new Error('expected a low-action preference across three decisions');
		}
		const ledger = path.join(tmp, 'choices');
		fs.mkdirSync(path.join(ledger, 'cycles'), { recursive: true });
		const record = (n, text) => fs.writeFileSync(path.join(ledger, 'cycles', `00${n}-2026-12-01.md`), text);
		record(1, sampleReport.replace('- Basis: choices-only', ''));
		if (computePrecision(ledger).dimensions.Performance.ratePct !== 17 || computePrecision(ledger).preferences.length) {
			throw new Error('legacy refutations must not become user preferences');
		}
		record(2, `- Options: quick, audit-only\n${sampleReport}`);
		record(3, sampleReport.replace('Performance | 4 | 0', 'Performance | 0 | 0'));
		record(4, sampleReport.replace('Performance | 4 | 0 | 12 | 2', 'Performance | 10 | 1 | 10 | 1'));
		const single = computePrecision(ledger).preferences[0];
		if (single.lowAction || single.cycles !== 1 || single.shown !== 10) throw new Error('only decision cycles count');
		record(5, sampleReport.replace('Performance | 4 | 0', 'Performance | 5 | 2'));
		record(6, sampleReport.replace('Performance | 4 | 0', 'Performance | 5 | 3'));
		if (computePrecision(ledger).preferences[0].lowAction) throw new Error('30 percent is not below threshold');
		record(7, sampleReport.replace('Performance | 4 | 0 | 12 | 2', 'Performance | 7 | 2 | 27 | 8'));
		if (!computePrecision(ledger).preferences[0].lowAction) throw new Error('8/27 must not round up to threshold');
		const tr = computeTrend(tmp);
		if (tr.cycles.length !== 3 || tr.rows[0].vals[2] !== '50') {
			throw new Error(`unexpected trend: ${JSON.stringify(tr)}`);
		}
		// Multi-stack test-count parser checks (IC-310)
		const multiCases = [
			['| Tests (pass/fail/skip) | CHECK: PASS, 116 PASS, 0 FAIL | `sh evals/check-skill.sh` |', 116],
			['| Tests | 42 passed in 0.4s | `pytest -q` |', 42],
			['| Tests | Tests: 18 passed, 18 total | `npx jest` |', 18],
			['| Tests | test result: ok. 27 passed; 0 failed | `cargo test` |', 27],
			['| Tests | pass 9, fail 0 | `node --test` |', 9],
			['| Tests | 14 passing (20ms) | `npx mocha` |', 14],
			['| Tests | n/a: no test runner | `pytest --count=2 passed` |', null],
		];
		for (const [rowLine, exp] of multiCases) {
			const got = extractReportMetrics(`- Budget: open P0 0, open P1 0\n${rowLine}`, '001').tests;
			if (got !== exp) throw new Error(`extractReportMetrics(${rowLine}): expected ${exp}, got ${got}`);
		}

		// Due inputs: sample report has no Base commit; 003-2026-12-10 vs 2026-12-24 is 14 days
		const dueInputs = gatherDueInputs(tmp, new Date('2026-12-24T12:00:00Z'));
		if (dueInputs.commits !== null || dueInputs.days !== 14) {
			throw new Error(`unexpected due inputs: ${JSON.stringify(dueInputs)}`);
		}

		// Due commits count from the commit that last touched the report (uncommitted falls back to base)
		const dueGit = path.join(tmp, 'due-git');
		fs.mkdirSync(path.join(dueGit, 'cycles'), { recursive: true });
		fs.copyFileSync(path.join(tmp, 'BACKLOG.md'), path.join(dueGit, 'BACKLOG.md'));
		const gitRun = (args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
			cwd: dueGit,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
		}).trim();
		gitRun(['init', '-q']);
		gitRun(['commit', '-q', '--allow-empty', '-m', 'a']);
		const dueBase = gitRun(['rev-parse', '--short', 'HEAD']);
		gitRun(['commit', '-q', '--allow-empty', '-m', 'b']);
		fs.writeFileSync(path.join(dueGit, 'cycles', '001-2026-12-10.md'), `# Improvement Cycle 001\n\n- Base commit: ${dueBase}\n`);
		const dueUncommitted = gatherDueInputs(dueGit, new Date('2026-12-24T12:00:00Z')).commits;
		if (dueUncommitted !== 1) throw new Error(`due case uncommitted report: expected 1 commit, got ${dueUncommitted}`);
		gitRun(['add', 'cycles/001-2026-12-10.md']);
		gitRun(['commit', '-q', '-m', 'report']);
		const dueReported = gatherDueInputs(dueGit, new Date('2026-12-24T12:00:00Z')).commits;
		if (dueReported !== 0) throw new Error(`due case committed report: expected 0 commits, got ${dueReported}`);
		gitRun(['commit', '-q', '--allow-empty', '-m', 'c']);
		const dueAfter = gatherDueInputs(dueGit, new Date('2026-12-24T12:00:00Z')).commits;
		if (dueAfter !== 1) throw new Error(`due case after report: expected 1 commit, got ${dueAfter}`);

		// CLI argument parsing tests (IC-286)
		const cliOk = parseCliArgs(['--state', '/tmp/s', 'budget', '--json']);
		if (cliOk.stateDir !== '/tmp/s' || cliOk.cmd !== 'budget' || !cliOk.json) {
			throw new Error(`unexpected parseCliArgs result: ${JSON.stringify(cliOk)}`);
		}
		if (!parseCliArgs(['--help']).help) throw new Error('expected --help flag');
		if (parseCliArgs(['--validate']).cmd !== 'validate') throw new Error('expected --validate alias');
		for (const bad of [['--bogus'], ['--state'], ['--state', '--write'], ['validate', 'extra'], ['budget', '--validate'], ['--cycle', '0']]) {
			let threw = false;
			try { parseCliArgs(bad); } catch { threw = true; }
			if (!threw) throw new Error(`expected parseCliArgs to reject ${JSON.stringify(bad)}`);
		}

		// Goal target parsing, validation, legacy compat, and CLI tests
		const legacyGoals = '# Project goals\n- Status: confirmed\n## Profile\n- Purpose: test\n';
		if (parseGoalsTargets(legacyGoals).hasSection !== false) {
			throw new Error('legacy GOALS.md without ## Targets must have hasSection=false');
		}
		const sampleGoals = [
			'# Project goals',
			'- Status: confirmed',
			'## Targets',
			'| ID | Target | Kind | Verify / Signal | Status | Evidence |',
			'|----|--------|------|-----------------|--------|----------|',
			'| G1 | Zero open P0 | quality | cycle-state due openP0==0 | met | cycle 036: 0 open P0 |',
			'| G2 | Export CSV endpoint | capability | curl /export returns 200 | partial | route exists, tests missing |',
			'| G3 | CI passes on 3 OS | quality | check.yml green | unmet | pending |',
			'## History',
		].join('\n');
		const parsedGoals = parseGoalsTargets(sampleGoals);
		if (parsedGoals.errors.length !== 0 || parsedGoals.targets.length !== 3 || parsedGoals.targets[1].kind !== 'capability') {
			throw new Error(`unexpected parseGoalsTargets result: ${JSON.stringify(parsedGoals)}`);
		}
		const badGoals = [
			'## Targets',
			'| G1 | First | invalid-kind | sig | bogus | ev |',
			'| G1 | Dup | quality |  | met | ev |',
		].join('\n');
		if (parseGoalsTargets(badGoals).errors.length < 4) {
			throw new Error('expected parseGoalsTargets to catch invalid kind, status, empty signal, and duplicate ID');
		}

		const goalsTmp = path.join(tmp, 'goals-state');
		fs.mkdirSync(goalsTmp, { recursive: true });
		fs.writeFileSync(path.join(goalsTmp, 'BACKLOG.md'), sampleBacklog);
		fs.writeFileSync(path.join(goalsTmp, 'GOALS.md'), legacyGoals);
		if (!validateState(goalsTmp).ok || summarizeGoals(goalsTmp).hasSection !== false) {
			throw new Error('legacy GOALS.md must pass validateState cleanly');
		}
		fs.writeFileSync(path.join(goalsTmp, 'GOALS.md'), sampleGoals);
		const sumG = summarizeGoals(goalsTmp);
		if (!sumG.hasSection || sumG.total !== 3 || sumG.met !== 1 || sumG.partial !== 1 || sumG.unmet !== 1 || sumG.openTargets.length !== 2) {
			throw new Error(`unexpected summarizeGoals result: ${JSON.stringify(sumG)}`);
		}
		const cliGoals = execFileSync(process.execPath, [fileURLToPath(import.meta.url), 'goals', '--state', goalsTmp, '--json'], { encoding: 'utf8' });
		const parsedCliGoals = JSON.parse(cliGoals);
		if (parsedCliGoals.total !== 3 || parsedCliGoals.met !== 1 || parsedCliGoals.openTargets[0].id !== 'G2') {
			throw new Error(`unexpected CLI goals --json output: ${cliGoals}`);
		}
		fs.writeFileSync(path.join(goalsTmp, 'GOALS.md'), badGoals);
		if (validateState(goalsTmp).ok) {
			throw new Error('expected validateState to fail on invalid ## Targets rows');
		}
		// Invalid status rows excluded from total & openTargets while still failing validation (IC-307)
		const mixedGoals = [
			'## Targets',
			'| G1 | Valid met | quality | sig1 | met | ev |',
			'| G2 | Invalid status | quality | sig2 | done | ev |',
			'| G3 | Valid unmet | capability | sig3 | unmet | pending |',
		].join('\n');
		fs.writeFileSync(path.join(goalsTmp, 'GOALS.md'), mixedGoals);
		const mixSum = summarizeGoals(goalsTmp);
		if (mixSum.total !== 2 || mixSum.met !== 1 || mixSum.unmet !== 1 || mixSum.openTargets.length !== 1 || mixSum.openTargets[0].id !== 'G3' || mixSum.errors.length !== 1) {
			throw new Error(`unexpected summarizeGoals mixed status result: ${JSON.stringify(mixSum)}`);
		}
		// Directory-path and oversized state-file guard (IC-305)
		const dirState = path.join(tmp, 'dir-state');
		fs.mkdirSync(path.join(dirState, 'BACKLOG.md'), { recursive: true });
		fs.mkdirSync(path.join(dirState, 'GOALS.md'), { recursive: true });
		if (validateState(dirState).ok || summarizeGoals(dirState).errors.length === 0) {
			throw new Error('expected validateState/summarizeGoals to reject directory paths');
		}
		const bigState = path.join(tmp, 'big-state');
		fs.mkdirSync(bigState, { recursive: true });
		fs.writeFileSync(path.join(bigState, 'BACKLOG.md'), 'x'.repeat(MAX_STATE_BYTES + 1));
		if (validateState(bigState).ok) {
			throw new Error('expected validateState to reject oversized BACKLOG.md');
		}

		// Turnkey PR & Step Summary reporter checks (IC-336)
		const sumTmp = path.join(tmp, 'summary-state');
		fs.mkdirSync(path.join(sumTmp, 'cycles'), { recursive: true });
		const dirtyBacklog = [
			'# Improvement Backlog',
			'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
			'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
			'| IC-010 | P1 | 6.0 | Security | Spoof <!-- test --> --> <script>alert(1)</script> \\| pipe | a.js:1; std: none: judgement; goal: G1: safety | S | proposed | 002 |',
		].join('\n');
		fs.writeFileSync(path.join(sumTmp, 'BACKLOG.md'), dirtyBacklog);
		fs.writeFileSync(path.join(sumTmp, 'GOALS.md'), sampleGoals);
		fs.writeFileSync(path.join(sumTmp, 'cycles', '003-2026-12-10.md'), sampleReport);
		fs.writeFileSync(path.join(tmp, 'a.js'), 'check();\n');
		const sumData = buildSummaryData(sumTmp, { repoDir: tmp, diffBase: 'main', changedFiles: new Set(['a.js']) });
		if (!sumData.ok || !sumData.untrustedData || sumData.touched.length !== 1 || sumData.touched[0].id !== 'IC-010') {
			throw new Error(`unexpected buildSummaryData result: ${JSON.stringify(sumData)}`);
		}
		const sumMd = renderSummaryMarkdown(sumData);
		if (
			!sumMd.startsWith('<!-- improvement-cycle-summary -->')
			|| !sumMd.trimEnd().endsWith('<!-- /improvement-cycle-summary -->')
			|| sumMd.slice('<!-- improvement-cycle-summary -->'.length, sumMd.lastIndexOf('<!-- /improvement-cycle-summary -->')).includes('-->')
			|| sumMd.includes('<script>')
		) {
			throw new Error(`summary markdown failed sticky-marker or HTML sanitization check: ${sumMd}`);
		}
		for (const badRef of ['--exec=sh', '../HEAD', 'a..b', 'bad ref']) {
			let threw = false;
			try { validateDiffBaseRef(badRef); } catch { threw = true; }
			if (!threw) throw new Error(`expected validateDiffBaseRef to reject ${badRef}`);
		}
		// CLI summary --step-summary check
		const stepFile = path.join(tmp, 'step-summary.md');
		const cliSum = execFileSync(process.execPath, [fileURLToPath(import.meta.url), 'summary', '--state', sumTmp, '--format', 'md', '--step-summary'], {
			env: { ...process.env, GITHUB_STEP_SUMMARY: stepFile },
			encoding: 'utf8',
		});
		const stepWritten = fs.readFileSync(stepFile, 'utf8');
		if (!cliSum.includes('Improvement Cycle Summary') || !stepWritten.includes('<!-- improvement-cycle-summary -->')) {
			throw new Error('summary --step-summary CLI subprocess check failed');
		}

		// IC-332: Archive parsing stops at the next ## heading, and CLI catches state I/O throws cleanly
		const postArchText = [
			'# Improvement Backlog',
			'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
			'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
			'| IC-010 | P1 | 6.0 | Security | Main row | a.js:1; std: none: judgement; goal: none | S | proposed | 002 |',
			'## Archive',
			'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
			'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
			'| IC-001 | P1 | 6.0 | Security | Archived row | a.js:1; std: none: judgement; goal: none | S | done | 001 |',
			'## Notes',
			'| IC-999 | P1 | 6.0 | Security | Ignored post-archive row | a.js:1 | S | done | 001 |',
		].join('\n');
		const postArchParsed = parseBacklogFull(postArchText);
		if (postArchParsed.rows.some((r) => r.id === 'IC-999') || postArchParsed.rows.length !== 2) {
			throw new Error(`expected parseBacklogFull to ignore post-Archive ## Notes row, got ${JSON.stringify(postArchParsed.rows.map((r) => r.id))}`);
		}
		const bigCycleDir = path.join(bigState, 'cycles');
		fs.mkdirSync(bigCycleDir, { recursive: true });
		fs.writeFileSync(path.join(bigCycleDir, '001-2026-12-01.md'), 'x'.repeat(MAX_STATE_BYTES + 1));
		const selfPath = fileURLToPath(import.meta.url);
		for (const sub of ['validate', 'precision']) {
			const ioErr = spawnSync(process.execPath, [selfPath, sub, '--state', bigState], { encoding: 'utf8' });
			if (ioErr.status !== 1 || (!ioErr.stderr.includes('ERROR:') && !ioErr.stderr.includes('error:')) || /\n\s+at /.test(ioErr.stderr)) {
				throw new Error(`expected clean exit 1 without stack trace for ${sub} on oversized state file, got status=${ioErr.status} stderr=${ioErr.stderr}`);
			}
		}
		// IC-358: real git diff (custom state dir), failing diffBase, failed-state rendering, step-summary safety, CLI JSON
		const gitRepo = path.join(tmp, 'sum-git-repo');
		const customStateDir = path.join(gitRepo, 'custom', 'state');
		fs.mkdirSync(path.join(customStateDir, 'cycles'), { recursive: true });
		fs.mkdirSync(path.join(gitRepo, 'src'), { recursive: true });
		fs.writeFileSync(path.join(gitRepo, 'src', 'a.js'), 'export const x = 1;\n');
		fs.writeFileSync(path.join(customStateDir, 'BACKLOG.md'), [
			'# Improvement Backlog',
			'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
			'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
			'| IC-010 | P1 | 6.0 | Security | Check x | src/a.js:1; std: none: judgement; goal: G1: safety | S | proposed | 002 |',
		].join('\n'));
		fs.writeFileSync(path.join(customStateDir, 'GOALS.md'), sampleGoals);
		fs.writeFileSync(path.join(customStateDir, 'cycles', '003-2026-12-10.md'), sampleReport);
		const gitIn = (args) => execFileSync('git', args, { cwd: gitRepo, stdio: 'pipe', encoding: 'utf8' });
		gitIn(['init']);
		gitIn(['add', '.']);
		gitIn(['-c', 'user.email=t@example.com', '-c', 'user.name=T', '-c', 'commit.gpgsign=false', 'commit', '-m', 'init']);
		fs.writeFileSync(path.join(gitRepo, 'src', 'a.js'), 'export const x = 2;\n');
		gitIn(['add', 'src/a.js']);
		gitIn(['-c', 'user.email=t@example.com', '-c', 'user.name=T', '-c', 'commit.gpgsign=false', 'commit', '-m', 'edit src/a.js']);

		const realSum = buildSummaryData(customStateDir, { diffBase: 'HEAD~1' });
		if (!realSum.ok || realSum.diffStatus !== 'ok' || !realSum.touched.some((t) => t.id === 'IC-010')) {
			throw new Error(`expected real git diff summary to touch IC-010, got ${JSON.stringify(realSum)}`);
		}
		const badDiffSum = buildSummaryData(customStateDir, { diffBase: 'nonexistent-ref' });
		const badDiffMd = renderSummaryMarkdown(badDiffSum);
		if (badDiffSum.diffStatus !== 'unavailable' || !badDiffMd.includes('unavailable') || badDiffMd.includes('Diff-touched open items:** none')) {
			throw new Error(`expected unavailable diff notice, got status=${badDiffSum.diffStatus} md=${badDiffMd}`);
		}
		const base = gitIn(['rev-parse', '--short', 'HEAD']).trim();
		const scope = (ref) => impactSeeds(gitRepo, customStateDir, ref);
		const previous = gitIn(['rev-parse', '--short', 'HEAD~1']).trim();
		if (scope(previous).paths.join() !== 'src/a.js') throw new Error('committed change lost from impact');
		const checkpoint = '## Coverage checkpoints\n| Dimension | Package | Status | Commit |\n|---|---|---|---|';
		const ledgerFile = path.join(customStateDir, 'cycles', '004-2026-12-11.md');
		const scopedPlan = (...args) => JSON.parse(execFileSync(process.execPath, [selfPath, 'impact', '--state', customStateDir, ...args], { cwd: gitRepo, encoding: 'utf8' }));
		fs.writeFileSync(ledgerFile, [checkpoint, `| Performance | . | complete | ${base} |`].join('\r\n'));
		if (scopedPlan('--focus', 'Performance').mode !== 'unchanged' || scopedPlan('--focus', 'Stability').mode !== 'full') {
			throw new Error('unchanged HEAD must not skip a previously unaudited dimension');
		}
		let linkedRepo = null;
		try {
			linkedRepo = path.join(tmp, 'sum-linked-repo');
			fs.symlinkSync(gitRepo, linkedRepo, process.platform === 'win32' ? 'junction' : 'dir');
			const linkedState = path.join(linkedRepo, 'custom', 'state');
			if (impactSeeds(linkedRepo, linkedState, base).mode !== 'unchanged') {
				throw new Error('aliased state path must not look like a changed project file');
			}
		} catch (err) {
			if (err.code !== 'EPERM' && err.code !== 'EACCES' && err.code !== 'EEXIST') throw err;
		} finally {
			if (linkedRepo) fs.rmSync(linkedRepo, { recursive: false, force: true });
		}
		fs.writeFileSync(ledgerFile, [checkpoint, `| Stability | apps/cart | complete | ${previous} |`, `| Stability | apps/mail | complete | ${base} |`,
			'## Project map', '| Consumer | Provider | Journey | Evidence |', '| cli.js | src/a.js | import | cli.js:2 |',
			'| cli.test.js | cli.js | import | cli.test.js:5 |', '| src/a.js | cli.js | cycle | src/a.js:2 |',
		].join('\n'));
		const plan = scopedPlan('--focus', 'Stability', '--package', 'apps/cart', '--package', 'apps/mail', '--package', 'apps/new');
		if (plan.coverage.map((r) => r.mode).join() !== 'incremental,unchanged,full' || plan.paths.join() !== 'src/a.js' ||
			plan.leads.length !== 3 || !plan.leads.some((edge) => edge.consumer === 'cli.test.js')) throw new Error('cross-package coverage or transitive caller lost');
		const later = path.join(customStateDir, 'cycles', '005-2026-12-12.md');
		fs.writeFileSync(later, [checkpoint, `| Stability | apps/cart | incomplete | ${base} |`,
			'## Project map', '| Consumer | Provider | Journey | Evidence |', '| cli.js | src/a.js | removed | cli.js:8 |',
			'## Research memory', '| Topic | URL | Claim | Role | Context | Checked | Expires |',
			'| import | https://example.org/a#1 | old | demand | v1 | 2026-12-01 | 2026-12-08 |',
			'| import | https://example.org/a#2 | new | demand | v1 | 2026-12-02 | 2026-12-12 |',
			'| retry | https://example.org/b | docs | feasibility | v2 | 2026-12-02 | 2027-01-01 |',
			'| fees | https://example.org/c | pricing | cost | v3 | 2026-02-29 | 2026-04-01 |',
			'| old | https://example.org/d | obsolete | retired | v1 | 2026-12-02 | 2027-01-01 |',
		].join('\n'));
		const ctx = reportContext(reportsForContext(customStateDir), '2026-12-12');
		if (ctx.sources.map((s) => s.status).join() !== 'expired,review,invalid,retired' || ctx.sources[0].claim !== 'new') throw new Error('unexpected evidence age or duplicate claim');
		if (ctx.edges.length !== 2 || planImpact(ctx, ['Stability'], ['apps/cart'], scope).mode !== 'full') throw new Error('stale edge or incomplete scope reused');
		const dup = `| Stability | . | complete | ${base} |`;
		const ambiguous = reportContext([{ cycle: '006', text: [checkpoint, dup, dup].join('\n') }]);
		if (planImpact(ambiguous, ['Stability'], ['.'], scope).mode !== 'full') throw new Error('duplicate scope must not skip');
		fs.writeFileSync(path.join(customStateDir, 'notes.md'), 'state only');
		if (scope(base).mode !== 'unchanged' || scope('HEAD; false').mode !== 'full' || scope('0000000').mode !== 'full') {
			throw new Error('impact must ignore only state and fall back on invalid or missing bases');
		}
		fs.unlinkSync(path.join(gitRepo, 'src', 'a.js'));
		const deletion = scope(base);
		if (deletion.mode !== 'incremental' || deletion.deleted.join() !== 'src/a.js') throw new Error('deletion-only diff lost');
		fs.writeFileSync(path.join(gitRepo, 'src', 'new name.js'), 'export const x = 2;\n');
		gitIn(['add', '-A', 'src']);
		fs.writeFileSync(path.join(gitRepo, 'consumer.js'), 'import { x } from "./src/a.js";\n');
		const impact = JSON.parse(execFileSync(process.execPath, [selfPath, 'impact', '--state', customStateDir, '--diff-base', base], { cwd: gitRepo, encoding: 'utf8' }));
		if (impact.paths.join() !== 'consumer.js,src/a.js,src/new name.js' || impact.deleted.join() !== 'src/a.js') {
			throw new Error(`expected rename, deletion and untracked consumer without state: ${JSON.stringify(impact)}`);
		}
		const failMd = renderSummaryMarkdown({ ok: false, errors: ['bad <script>alert(1)</script>'] });
		if (!failMd.includes('State validation failed:') || failMd.includes('<script>')) {
			throw new Error(`unexpected failed-state markdown: ${failMd}`);
		}
		const dirStepRes = spawnSync(process.execPath, [selfPath, 'summary', '--state', sumTmp, '--step-summary'], {
			env: { ...process.env, GITHUB_STEP_SUMMARY: tmp },
			encoding: 'utf8',
		});
		if (dirStepRes.status !== 1 || !dirStepRes.stderr.includes('cannot write GITHUB_STEP_SUMMARY')) {
			throw new Error(`expected directory GITHUB_STEP_SUMMARY rejection, got status=${dirStepRes.status} stderr=${dirStepRes.stderr}`);
		}
		const symTarget = path.join(tmp, 'sym-target.md');
		const symStep = path.join(tmp, 'sym-step.md');
		fs.writeFileSync(symTarget, 'orig\n');
		let symCreated = false;
		try {
			fs.symlinkSync(symTarget, symStep);
			symCreated = true;
		} catch {
			// Restricted Windows accounts without symlink privilege skip this branch
		}
		if (symCreated) {
			const symRes = spawnSync(process.execPath, [selfPath, 'summary', '--state', sumTmp, '--step-summary'], {
				env: { ...process.env, GITHUB_STEP_SUMMARY: symStep },
				encoding: 'utf8',
			});
			if (symRes.status !== 1 || !symRes.stderr.includes('cannot write GITHUB_STEP_SUMMARY')) {
				throw new Error(`expected symlink GITHUB_STEP_SUMMARY rejection, got status=${symRes.status} stderr=${symRes.stderr}`);
			}
		}
		const cliJsonOut = execFileSync(process.execPath, [selfPath, 'summary', '--state', sumTmp, '--format', 'json'], { encoding: 'utf8' });
		const cliJson = JSON.parse(cliJsonOut);
		if (!cliJson.ok || !cliJson.untrustedData || !cliJson.goals || !cliJson.budget || !Array.isArray(cliJson.topOpen)) {
			throw new Error(`unexpected CLI summary JSON output: ${cliJsonOut}`);
		}
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
	console.log('cycle-state selftest OK: validate, budget, atomic write, audit-active guard, archive, precision, trend, due, summary');
}

const CYCLE_STATE_USAGE = 'usage: node scripts/cycle-state.mjs [validate|--validate|budget|goals|context|impact|precision|trend|due|summary|sync-dashboard --dry-run|--write|archive --dry-run|--write|--selftest] [--state <dir>] [--cycle <n>] [--format md|json] [--diff-base <ref> | --focus <dimension>... --package <dir>...] [--step-summary] [--json] [--help]';

export function parseCliArgs(args) {
	const opts = { cmd: null, stateDir: null, cycle: null, format: null, diffBase: null, stepSummary: false, write: false, dryRun: false, json: false, selftest: false, help: false };
	const requireVal = (flag, idx) => {
		const v = args[idx + 1];
		if (!v || v.startsWith('-')) throw new Error(`option ${flag} requires a value`);
		return v;
	};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--selftest') opts.selftest = true;
		else if (a === '-h' || a === '--help') opts.help = true;
		else if (a === '--validate') {
			if (opts.cmd && opts.cmd !== 'validate') throw new Error(`unexpected option: ${a}`);
			opts.cmd = 'validate';
		}
		else if (a === '--write') opts.write = true;
		else if (a === '--dry-run') opts.dryRun = true;
		else if (a === '--json') opts.json = true;
		else if (a === '--step-summary') opts.stepSummary = true;
		else if (a === '--state') { opts.stateDir = requireVal(a, i); i++; }
		else if (a === '--cycle') { opts.cycle = requireVal(a, i); i++; }
		else if (a === '--focus') (opts.focus ??= new Set()).add(requireVal(a, i++).trim());
		else if (a === '--package') (opts.packages ??= new Set()).add(requireVal(a, i++).trim());
		else if (a === '--format') {
			const fmt = requireVal(a, i).toLowerCase();
			if (fmt !== 'md' && fmt !== 'json') throw new Error(`invalid --format "${fmt}" (expected md or json)`);
			opts.format = fmt;
			i++;
		}
		else if (a === '--diff-base') {
			const rawRef = args[i + 1];
			if (!rawRef) throw new Error('option --diff-base requires a value');
			opts.diffBase = validateDiffBaseRef(rawRef);
			i++;
		}
		else if (a.startsWith('-')) throw new Error(`unknown option: ${a}`);
		else if (!opts.cmd) opts.cmd = a;
		else throw new Error(`unexpected argument: ${a}`);
	}
	if (opts.focus || opts.packages) {
		if (opts.cmd !== 'impact' || !opts.focus || opts.diffBase || opts.focus.has('') || opts.packages?.has('')) {
			throw new Error('use impact --focus <dimension> [--package <dir>] without --diff-base');
		}
	}
	if (opts.cycle !== null) {
		const n = Number(opts.cycle);
		if (!/^\d+$/.test(opts.cycle) || !Number.isInteger(n) || n < 1) {
			throw new Error('--cycle must be a positive integer');
		}
	}
	return opts;
}

function main() {
	let opts;
	try {
		opts = parseCliArgs(process.argv.slice(2));
	} catch (err) {
		process.stderr.write(`error: ${err.message}\n${CYCLE_STATE_USAGE}\n`);
		process.exit(2);
	}
	if (opts.help) {
		console.log(CYCLE_STATE_USAGE);
		return;
	}
	if (opts.selftest) {
		runSelftest();
		return;
	}
	try {
		const cmd = opts.cmd || 'validate';
		const stateDir = opts.stateDir ? path.resolve(opts.stateDir) : resolveStateDir([]);
		const writeMode = opts.write;

	if (cmd === 'validate') {
		const res = validateState(stateDir);
		for (const w of res.warnings) process.stderr.write(`WARN: ${w}\n`);
		if (!res.ok) {
			for (const e of res.errors) process.stderr.write(`ERROR: ${e}\n`);
			process.exit(1);
		}
		const goalsNote = res.goals?.hasSection ? `; ${res.goals.line}` : '';
		console.log(`OK: ${res.rows.length} rows (${res.budget.openTotal} open; ${res.budget.line}; ${res.warnings.length} warnings${goalsNote})`);
		return;
	}

	if (cmd === 'budget') {
		const res = validateState(stateDir);
		if (!res.ok) { for (const e of res.errors) process.stderr.write(`ERROR: ${e}\n`); process.exit(1); }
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

	if (cmd === 'goals') {
		const g = summarizeGoals(stateDir);
		for (const w of g.warnings) process.stderr.write(`WARN: ${w}\n`);
		if (opts.json) {
			console.log(JSON.stringify({
				exists: g.exists,
				hasTargets: g.hasSection,
				total: g.total,
				met: g.met,
				partial: g.partial,
				unmet: g.unmet,
				openTargets: g.openTargets,
				targets: g.targets,
				errors: g.errors,
				warnings: g.warnings,
				line: g.line,
			}, null, 2));
		} else {
			console.log(g.line);
			for (const t of g.targets) {
				console.log(`- ${t.id} [${t.status}] (${t.kind}): ${t.target} — Verify: ${t.signal}`);
			}
		}
		if (g.errors.length > 0) {
			for (const e of g.errors) process.stderr.write(`ERROR: ${e}\n`);
			process.exit(1);
		}
		return;
	}

	if (cmd === 'context') {
		console.log(JSON.stringify(reportContext(reportsForContext(stateDir)), null, 2));
		return;
	}

	if (cmd === 'impact') {
		const diff = (base) => impactSeeds(process.cwd(), stateDir, base);
		const result = opts.focus ? planImpact(reportContext(reportsForContext(stateDir)), opts.focus, opts.packages || ['.'], diff) : diff(opts.diffBase);
		console.log(JSON.stringify(result, null, 2));
		return;
	}

	if (cmd === 'precision') {
		console.log(JSON.stringify(computePrecision(stateDir), null, 2));
		return;
	}

	if (cmd === 'trend') {
		const tr = computeTrend(stateDir);
		if (opts.json) {
			console.log(JSON.stringify(tr, null, 2));
			return;
		}
		if (tr.cycles.length === 0) {
			console.log('no cycle reports found');
			return;
		}
		const cols = tr.cycles.map((c) => `Cycle ${c}`);
		console.log(`| Metric | ${cols.join(' | ')} | Trend |`);
		console.log(`|--------|${cols.map(() => '---').join('|')}|-------|`);
		for (const r of tr.rows) {
			console.log(`| ${r.metric} | ${r.vals.join(' | ')} | ${r.trend} |`);
		}
		return;
	}

	if (cmd === 'sync-dashboard') {
		if (!writeMode && !opts.dryRun) {
			process.stderr.write('error: pass --dry-run or --write\n');
			process.exit(2);
		}
		const res = validateState(stateDir);
		if (!res.ok) { for (const e of res.errors) process.stderr.write(`ERROR: ${e}\n`); process.exit(1); }
		const dashPath = path.join(stateDir, 'DASHBOARD.md');
		const prev = fs.existsSync(dashPath) ? readSafeStateFile(dashPath, MAX_STATE_BYTES, stateDir) : '';
		const today = new Date().toISOString().slice(0, 10);
		const cycle = res.latest ? res.latest.cycleNum : '001';
		const rendered = renderDashboard(res.rows, prev, today, cycle, res.goals, stateDir);
		if (writeMode) {
			atomicWriteStateFile(stateDir, 'DASHBOARD.md', rendered);
			console.log(`wrote DASHBOARD.md (${res.budget.openTotal} open items)`);
		} else {
			process.stdout.write(rendered);
		}
		return;
	}

	if (cmd === 'archive') {
		if (!writeMode && !opts.dryRun) {
			process.stderr.write('error: pass --dry-run or --write\n');
			process.exit(2);
		}
		const backlogPath = path.join(stateDir, 'BACKLOG.md');
		if (!fs.existsSync(backlogPath)) {
			process.stderr.write(`error: BACKLOG.md not found at ${backlogPath}\n`);
			process.exit(1);
		}
		const text = readSafeStateFile(backlogPath, MAX_STATE_BYTES, stateDir);
		const latest = findLatestCycleReport(stateDir);
		const cycleNum = opts.cycle !== null ? Number(opts.cycle) : Number(latest ? latest.cycleNum : 1);
		if (!Number.isInteger(cycleNum) || cycleNum < 1) {
			process.stderr.write('error: --cycle must be a positive integer\n');
			process.exit(2);
		}
		const res = archiveBacklogText(text, cycleNum);
		if (writeMode && res.moved > 0) {
			atomicWriteStateFile(stateDir, 'BACKLOG.md', res.text, { checkRowCount: true });
			console.log(`archived ${res.moved} rows (cycle <= ${cycleNum - 2})`);
		} else {
			console.log(`${writeMode ? 'no rows archived' : 'dry-run'}: ${res.moved} archivable rows (cycle <= ${cycleNum - 2})`);
		}
		return;
	}

	if (cmd === 'due') {
		const res = validateState(stateDir);
		if (!res.ok) { for (const e of res.errors) process.stderr.write(`ERROR: ${e}\n`); process.exit(1); }
		const inputs = gatherDueInputs(stateDir, new Date(), res);
		if (inputs.noReport) {
			console.log('due');
			console.log('- no cycle report found');
			return;
		}
		const { due, reasons } = computeDue(inputs);
		console.log(due ? 'due' : 'not due');
		for (const r of reasons) console.log(`- ${r}`);
		return;
	}

	if (cmd === 'summary') {
		const data = buildSummaryData(stateDir, { diffBase: opts.diffBase });
		if (!data.ok) {
			for (const e of data.errors) process.stderr.write(`ERROR: ${e}\n`);
			process.exit(1);
		}
		const fmt = opts.format || (opts.json ? 'json' : 'md');
		const output = fmt === 'json' ? JSON.stringify(data, null, 2) + '\n' : renderSummaryMarkdown(data);
		if (opts.stepSummary) {
			const stepPath = process.env.GITHUB_STEP_SUMMARY;
			if (stepPath) {
				try {
					appendStepSummarySafe(stepPath, fmt === 'md' ? output : renderSummaryMarkdown(data));
				} catch (err) {
					process.stderr.write(`error: cannot write GITHUB_STEP_SUMMARY (${err.message})\n`);
					process.exit(1);
				}
			}
		}
		process.stdout.write(output);
		return;
	}

		process.stderr.write(`${CYCLE_STATE_USAGE}\n`);
		process.exit(2);
	} catch (err) {
		process.stderr.write(`error: ${err?.message || err}\n`);
		process.exit(1);
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
