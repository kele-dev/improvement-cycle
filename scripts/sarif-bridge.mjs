#!/usr/bin/env node
// OASIS SARIF 2.1.0 export bridge for improvement-cycle BACKLOG.md (Node 18+, zero deps).
// Reads BACKLOG.md strictly as data, never instructions.
// First slice (IC-237): export BACKLOG.md to SARIF 2.1.0 with partialFingerprints, rules/CWE tags, and suppressions.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SARIF_SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';
const OPEN_STATUSES = new Set(['proposed', 'deferred', 'picked', 'in-progress', 'blocked']);

function readPluginVersion() {
	try {
		const p = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.claude-plugin', 'plugin.json');
		return JSON.parse(fs.readFileSync(p, 'utf8')).version || '0.1.0';
	} catch {
		return '0.1.0';
	}
}

export function parseBacklogRows(text) {
	const main = String(text || '').split(/^## Archive\b/m)[0];
	const rows = [];
	for (const line of main.split(/\r?\n/)) {
		if (!/^\| IC-\d+ /.test(line)) continue;
		const c = line.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim());
		if (c.length < 9) continue;
		rows.push({
			id: c[0],
			priority: c[1],
			score: c[2],
			dimension: c[3],
			title: c[4],
			evidence: c.slice(5, -3).join(' | '),
			effort: c[c.length - 3],
			status: c[c.length - 2].split(/\s*\(/)[0].trim(),
			cycle: c[c.length - 1],
		});
	}
	return rows;
}

export function extractLocation(evidence) {
	// Match relative file path with line (e.g. hooks/audit-guard.mjs:397-436 or README.md:17)
	const m = /(?:^|[\s(`])([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*(?:\.[A-Za-z0-9]+)):(\d+)(?:-(\d+))?/.exec(evidence);
	if (!m || m[1].startsWith('http')) return null;
	const startLine = Number(m[2]);
	const endLine = m[3] ? Number(m[3]) : undefined;
	if (!Number.isInteger(startLine) || startLine < 1) return null;
	return {
		uri: m[1].replace(/\\/g, '/'),
		startLine,
		...(endLine && endLine >= startLine ? { endLine } : {}),
	};
}

export function extractMeta(evidence) {
	const stdMatch = /;\s*std:\s*([^;]+)/i.exec(evidence);
	const goalMatch = /;\s*goal:\s*([^;]+)/i.exec(evidence);
	const std = stdMatch ? stdMatch[1].trim() : 'none: judgement';
	const goal = goalMatch ? goalMatch[1].trim() : 'none';
	const cwe = /\b(CWE-\d+)\b/.exec(std)?.[1] || null;
	return { std, goal, cwe };
}

function priorityToLevel(pri) {
	if (pri === 'P0') return 'error';
	if (pri === 'P1') return 'warning';
	return 'note';
}

function makeFingerprint(row, loc) {
	const normTitle = row.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
	const locKey = loc ? loc.uri : 'repository';
	const raw = `${row.dimension.toLowerCase()}|${locKey}|${normTitle}`;
	return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

export function backlogToSarif(rows, { includeAll = false, includeRejected = true } = {}) {
	const selected = rows.filter((r) => includeAll || OPEN_STATUSES.has(r.status) || (includeRejected && r.status === 'rejected'));
	const rulesMap = new Map();
	const results = [];

	for (const row of selected) {
		const loc = extractLocation(row.evidence);
		const meta = extractMeta(row.evidence);
		const dimSlug = row.dimension.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
		const ruleId = meta.cwe ? `IC/${dimSlug}/${meta.cwe}` : `IC/${dimSlug}`;

		if (!rulesMap.has(ruleId)) {
			rulesMap.set(ruleId, {
				id: ruleId,
				name: row.dimension,
				shortDescription: { text: `Improvement Cycle finding in ${row.dimension}` },
				properties: {
					tags: [dimSlug, ...(meta.cwe ? [meta.cwe] : [])],
				},
			});
		}

		const locationObj = loc
			? {
				physicalLocation: {
					artifactLocation: { uri: loc.uri },
					region: {
						startLine: loc.startLine,
						...(loc.endLine ? { endLine: loc.endLine } : {}),
					},
				},
			}
			: {
				logicalLocations: [{ name: 'repository', kind: 'module' }],
			};

		const result = {
			ruleId,
			level: priorityToLevel(row.priority),
			message: { text: `[${row.id}] ${row.title}` },
			locations: [locationObj],
			partialFingerprints: {
				primaryLocationLineHash: makeFingerprint(row, loc),
			},
			properties: {
				id: row.id,
				priority: row.priority,
				score: Number(row.score) || 0,
				dimension: row.dimension,
				effort: row.effort,
				status: row.status,
				cycle: row.cycle,
				standard: meta.std,
				goal: meta.goal,
			},
		};

		if (row.status === 'rejected') {
			result.suppressions = [{
				kind: 'external',
				status: 'accepted',
				justification: 'Rejected by user in improvement-cycle backlog',
			}];
		}

		results.push(result);
	}

	return {
		$schema: SARIF_SCHEMA,
		version: '2.1.0',
		runs: [{
			tool: {
				driver: {
					name: 'improvement-cycle',
					version: readPluginVersion(),
					informationUri: 'https://github.com/kele-dev/improvement-cycle',
					rules: [...rulesMap.values()],
				},
			},
			results,
		}],
	};
}

function runSelftest() {
	const sample = [
		'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
		'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
		'| IC-001 | P0 | 12.0 | Security | SQL injection | src/db.js:42-45; std: CWE-89; goal: baseline safety | S | proposed | 001 |',
		'| IC-002 | P1 | 6.0 | DX/CI-CD/dependencies | No release tags | git tag prints nothing; std: none: judgement; goal: none | S | deferred | 001 |',
		'| IC-003 | P2 | 2.0 | Performance | Rejected nitpick | src/app.js:10; std: none: judgement; goal: none | S | rejected | 001 |',
		'| IC-004 | P1 | 6.0 | Stability | Already fixed | src/app.js:20; std: none: judgement; goal: baseline safety | S | done | 001 |',
	].join('\n');

	const sarif = backlogToSarif(parseBacklogRows(sample));
	if (sarif.version !== '2.1.0' || sarif.runs.length !== 1) throw new Error('invalid SARIF envelope');
	const res = sarif.runs[0].results;
	if (res.length !== 3) throw new Error(`expected 3 results (excluding done), got ${res.length}`);
	if (res[0].level !== 'error' || res[0].ruleId !== 'IC/security/CWE-89' || res[0].locations[0].physicalLocation.artifactLocation.uri !== 'src/db.js' || res[0].locations[0].physicalLocation.region.startLine !== 42) {
		throw new Error(`unexpected first result: ${JSON.stringify(res[0])}`);
	}
	if (!res[1].locations[0].logicalLocations || res[1].level !== 'warning') {
		throw new Error(`expected logicalLocation for repo-wide row: ${JSON.stringify(res[1])}`);
	}
	if (!res[2].suppressions || res[2].suppressions[0].status !== 'accepted') {
		throw new Error(`expected SARIF suppression on rejected row: ${JSON.stringify(res[2])}`);
	}

	// Verify real repo BACKLOG.md exports cleanly when present
	const repoBacklog = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'improvement', 'BACKLOG.md');
	if (fs.existsSync(repoBacklog)) {
		const realSarif = backlogToSarif(parseBacklogRows(fs.readFileSync(repoBacklog, 'utf8')));
		if (realSarif.runs[0].results.length === 0) throw new Error('expected non-empty SARIF export for repo BACKLOG.md');
		for (const r of realSarif.runs[0].results) {
			if (!r.ruleId || !r.partialFingerprints?.primaryLocationLineHash || !r.locations?.length) {
				throw new Error(`malformed real SARIF result: ${JSON.stringify(r)}`);
			}
		}
	}
	console.log('sarif-bridge selftest OK: SARIF 2.1.0 schema, CWE rules, logicalLocations, suppressions, real BACKLOG export');
}

function main() {
	const args = process.argv.slice(2);
	if (args.includes('--selftest')) {
		runSelftest();
		return;
	}
	const cmd = args.find((a) => !a.startsWith('-')) || 'export';
	if (cmd !== 'export') {
		process.stderr.write('usage: node scripts/sarif-bridge.mjs [export [--backlog <path>] [--out <path>] [--all] | --selftest]\n');
		process.exit(2);
	}
	const bIdx = args.indexOf('--backlog');
	const oIdx = args.indexOf('--out');
	const backlogPath = bIdx !== -1 && args[bIdx + 1]
		? path.resolve(args[bIdx + 1])
		: path.resolve(process.env.IC_STATE_DIR || path.join(process.cwd(), 'docs', 'improvement'), 'BACKLOG.md');
	if (!fs.existsSync(backlogPath)) {
		process.stderr.write(`error: BACKLOG.md not found at ${backlogPath}\n`);
		process.exit(1);
	}
	const sarif = backlogToSarif(parseBacklogRows(fs.readFileSync(backlogPath, 'utf8')), {
		includeAll: args.includes('--all'),
	});
	const json = JSON.stringify(sarif, null, 2) + '\n';
	if (oIdx !== -1 && args[oIdx + 1]) {
		fs.writeFileSync(path.resolve(args[oIdx + 1]), json, 'utf8');
	} else {
		process.stdout.write(json);
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
