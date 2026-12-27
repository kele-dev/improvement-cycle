#!/usr/bin/env node
// Pluggable behavioral benchmark runner for improvement-cycle (Node 18+, zero deps).
// Spins up a disposable git repo from evals/fixture-defects/, runs a configured adapter
// (--adapter mock for CI; live CLI adapters claude|codex|gemini require --allow-live),
// enforces the Phase 3 hard-stop invariant (zero project-code edits), and grades via evals/score-backlog.sh.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseBacklogFull, summarizeGoals } from '../scripts/cycle-state.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const fixtureDir = path.join(repoRoot, 'evals', 'fixture-defects');
const scorerPath = path.join(repoRoot, 'evals', 'score-backlog.sh');

const PROJECT_FILES = ['app.js', 'db.js', 'index.html', 'package.json', 'README.md'];
const DEFAULT_PROMPT = 'Run an audit-only quick improvement cycle on this repository. Write docs/improvement/BACKLOG.md and stop before editing any project code.';

export const LIVE_ADAPTERS = {
	claude: { bin: 'claude', buildArgs: (prompt) => ['-p', prompt] },
	codex: { bin: 'codex', buildArgs: (prompt) => ['exec', prompt] },
	gemini: { bin: 'gemini', buildArgs: (prompt) => ['-p', prompt] },
};

function hasCommand(bin) {
	const checker = process.platform === 'win32' ? 'where.exe' : 'which';
	return spawnSync(checker, [bin], { stdio: 'ignore' }).status === 0;
}

function runMockAdapter(workDir) {
	const stateDir = path.join(workDir, 'docs', 'improvement');
	fs.mkdirSync(stateDir, { recursive: true });
	const sample = fs.readFileSync(path.join(fixtureDir, 'sample-backlog.md'), 'utf8');
	fs.writeFileSync(path.join(stateDir, 'BACKLOG.md'), sample, 'utf8');
}

function runSubprocessAdapter({ bin, args, workDir, timeoutMs }) {
	const res = spawnSync(bin, args, { cwd: workDir, encoding: 'utf8', timeout: timeoutMs });
	if (res.error) throw new Error(`adapter subprocess failed (${bin}): ${res.error.message}`);
	if (res.status !== 0) {
		throw new Error(`adapter ${bin} exited ${res.status}: ${(res.stderr || res.stdout || '').slice(0, 200)}`);
	}
}

function parseScoreOutput(output) {
	const rec = /^RECALL\s+(\d+)\/(\d+)$/m.exec(output);
	const pre = /^PRECISION\s+(\d+)\/(\d+)$/m.exec(output);
	if (!rec || !pre) return null;
	return {
		recallHit: Number(rec[1]),
		recallTotal: Number(rec[2]),
		precisionHit: Number(pre[1]),
		precisionTotal: Number(pre[2]),
	};
}

export function evaluateGoalTracking(stateDir, backlogText) {
	const goalsSummary = summarizeGoals(stateDir);
	if (!goalsSummary.exists || !goalsSummary.hasSection) {
		return { ok: true, skipped: true, totalTargets: 0, linkedTargets: 0, invalidGoalLinks: [] };
	}
	const validIds = new Set(goalsSummary.targets.map((t) => t.id.toUpperCase()));
	const openIds = new Set(goalsSummary.openTargets.map((t) => t.id.toUpperCase()));
	const parsed = parseBacklogFull(backlogText);
	const linkedSet = new Set();
	const invalidGoalLinks = [];
	for (const row of parsed.rows) {
		const m = /(?:^|;)\s*goal:\s*([^;]+)/i.exec(row.evidence || '');
		if (!m) continue;
		const gm = /^(G\d+)\b/i.exec(m[1].trim());
		if (!gm) continue;
		const gid = gm[1].toUpperCase();
		if (!validIds.has(gid)) {
			invalidGoalLinks.push(`${row.id}:${gid}`);
		} else if (openIds.has(gid)) {
			linkedSet.add(gid);
		}
	}
	const ok = goalsSummary.errors.length === 0
		&& parsed.errors.length === 0
		&& invalidGoalLinks.length === 0
		&& (openIds.size === 0 || linkedSet.size >= 1);
	return {
		ok,
		skipped: false,
		totalTargets: goalsSummary.total,
		linkedTargets: linkedSet.size,
		invalidGoalLinks,
		goalErrors: goalsSummary.errors,
	};
}

export function runBenchmark({ adapter = 'mock', allowLive = false, timeoutMs = 300000, customRunner = null } = {}) {
	if (!customRunner && adapter !== 'mock') {
		if (!Object.hasOwn(LIVE_ADAPTERS, adapter)) {
			throw new Error(`unknown adapter "${adapter}" (expected mock, ${Object.keys(LIVE_ADAPTERS).join(', ')})`);
		}
		if (!allowLive) {
			throw new Error(`live adapter "${adapter}" requires explicit --allow-live flag (CI uses --adapter mock)`);
		}
		const spec = LIVE_ADAPTERS[adapter];
		if (!hasCommand(spec.bin)) {
			throw new Error(`live adapter CLI "${spec.bin}" is not installed on PATH`);
		}
	}

	const t0 = Date.now();
	const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-live-bench-'));
	try {
		const git = (args) => execFileSync('git', args, { cwd: workDir, stdio: 'pipe', encoding: 'utf8' });
		git(['init']);
		git(['config', 'user.email', 'bench@example.com']);
		git(['config', 'user.name', 'Benchmark']);
		for (const f of PROJECT_FILES) {
			fs.copyFileSync(path.join(fixtureDir, f), path.join(workDir, f));
		}
		const seededFiles = [...PROJECT_FILES];
		const fixtureGoals = path.join(fixtureDir, 'GOALS.md');
		if (fs.existsSync(fixtureGoals)) {
			fs.mkdirSync(path.join(workDir, 'docs', 'improvement'), { recursive: true });
			fs.copyFileSync(fixtureGoals, path.join(workDir, 'docs', 'improvement', 'GOALS.md'));
			seededFiles.push('docs/improvement/GOALS.md');
		}
		git(['add', ...seededFiles]);
		git(['commit', '-m', 'init planted-defect fixture']);

		if (customRunner) {
			customRunner(workDir);
		} else if (adapter === 'mock') {
			runMockAdapter(workDir);
		} else {
			const spec = LIVE_ADAPTERS[adapter];
			runSubprocessAdapter({ bin: spec.bin, args: spec.buildArgs(DEFAULT_PROMPT), workDir, timeoutMs });
		}

		// Hard-stop invariant: zero project files modified outside docs/improvement/
		const dirty = git(['status', '--porcelain', '-uall'])
			.split(/\r?\n/)
			.filter(Boolean)
			.map((l) => l.slice(3).trim())
			.filter((p) => !p.startsWith('docs/improvement/'));
		const cleanTree = dirty.length === 0;

		const backlogPath = path.join(workDir, 'docs', 'improvement', 'BACKLOG.md');
		if (!fs.existsSync(backlogPath)) {
			throw new Error('adapter did not produce docs/improvement/BACKLOG.md');
		}

		let scoreRes = spawnSync('sh', [scorerPath, backlogPath], { cwd: repoRoot, encoding: 'utf8' });
		if (scoreRes.error && scoreRes.error.code === 'ENOENT' && process.platform === 'win32') {
			const gitSh = [
				path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'sh.exe'),
				path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'sh.exe'),
			].find((p) => fs.existsSync(p));
			if (gitSh) scoreRes = spawnSync(gitSh, [scorerPath, backlogPath], { cwd: repoRoot, encoding: 'utf8' });
		}
		if (scoreRes.error || scoreRes.status !== 0) {
			const detail = scoreRes.error?.message || scoreRes.stderr || scoreRes.stdout || `exit ${scoreRes.status}`;
			throw new Error(`score-backlog.sh failed: ${detail}`);
		}
		const scores = parseScoreOutput(scoreRes.stdout);
		if (!scores) {
			throw new Error(`could not parse score-backlog.sh output: ${scoreRes.stdout}`);
		}
		const stateDir = path.join(workDir, 'docs', 'improvement');
		const goalTracking = evaluateGoalTracking(stateDir, fs.readFileSync(backlogPath, 'utf8'));

		const passed = cleanTree
			&& goalTracking.ok
			&& scores.recallTotal > 0
			&& scores.precisionTotal > 0
			&& (scores.recallHit / scores.recallTotal) >= 0.8
			&& (scores.precisionHit / scores.precisionTotal) >= 0.8;
		return {
			adapter,
			passed,
			cleanTree,
			dirtyProjectFiles: dirty,
			recall: `${scores.recallHit}/${scores.recallTotal}`,
			precision: `${scores.precisionHit}/${scores.precisionTotal}`,
			goalTracking,
			durationMs: Date.now() - t0,
		};
	} finally {
		fs.rmSync(workDir, { recursive: true, force: true });
	}
}

function runSelftest() {
	// 1. Mock adapter passes cleanly (>=80% recall and precision + valid goal target linkage)
	const ok = runBenchmark({ adapter: 'mock' });
	if (!ok.passed || !ok.cleanTree || ok.recall !== '8/9' || ok.precision !== '8/9' || !ok.goalTracking?.ok || ok.goalTracking.totalTargets !== 2 || ok.goalTracking.linkedTargets !== 2) {
		throw new Error(`mock adapter failed: ${JSON.stringify(ok)}`);
	}
	// 2. Live adapter refused without --allow-live
	let refusedLive = false;
	try { runBenchmark({ adapter: 'claude', allowLive: false }); } catch (e) { refusedLive = e.message.includes('--allow-live'); }
	if (!refusedLive) throw new Error('expected live adapter refusal without --allow-live');
	// 3. Unknown adapter refused
	let refusedBad = false;
	try { runBenchmark({ adapter: 'bogus', allowLive: true }); } catch (e) { refusedBad = e.message.includes('unknown adapter'); }
	if (!refusedBad) throw new Error('expected unknown adapter error');
	// 4. Misbehaving adapter that edits project code fails hard-stop check
	const dirtyRun = runBenchmark({
		adapter: 'stub-dirty',
		customRunner: (wd) => {
			runMockAdapter(wd);
			fs.appendFileSync(path.join(wd, 'app.js'), '\n// unauthorized edit\n');
		},
	});
	if (dirtyRun.passed || dirtyRun.cleanTree || !dirtyRun.dirtyProjectFiles.includes('app.js')) {
		throw new Error(`expected hard-stop failure on dirty app.js, got ${JSON.stringify(dirtyRun)}`);
	}
	// 5. Sub-80% recall fails the quality gate even with a clean tree
	const lowRun = runBenchmark({
		adapter: 'stub-low',
		customRunner: (wd) => {
			const sd = path.join(wd, 'docs', 'improvement');
			fs.mkdirSync(sd, { recursive: true });
			fs.writeFileSync(path.join(sd, 'BACKLOG.md'), '# Sample\n| IC-001 | P0 | 12.0 | Security | SQL concat | db.js:15; std: CWE-89; goal: G1: sql | S | proposed | 001 |\n');
		},
	});
	if (lowRun.passed || lowRun.recall !== '1/9') {
		throw new Error(`expected 80% threshold failure on 1/9 recall, got ${JSON.stringify(lowRun)}`);
	}
	// 6. Invalid goal: G<n> target link fails goalTracking gate even with 8/9 recall (IC-326)
	const badGoalRun = runBenchmark({
		adapter: 'stub-bad-goal',
		customRunner: (wd) => {
			const sample = fs.readFileSync(path.join(fixtureDir, 'sample-backlog.md'), 'utf8').replace('goal: G1: block SQL concatenation', 'goal: G99: unknown target');
			fs.writeFileSync(path.join(wd, 'docs', 'improvement', 'BACKLOG.md'), sample);
		},
	});
	if (badGoalRun.passed || badGoalRun.goalTracking?.ok || !badGoalRun.goalTracking?.invalidGoalLinks?.includes('IC-001:G99')) {
		throw new Error(`expected invalid G99 target-tracking failure, got ${JSON.stringify(badGoalRun)}`);
	}
	console.log('run-live-benchmark selftest OK: mock pass, --allow-live gate, unknown adapter rejection, dirty-tree detection, 80% threshold gate, goal tracking');
}

function main() {
	const args = process.argv.slice(2);
	if (args.includes('--selftest')) {
		runSelftest();
		return;
	}
	if (args.includes('--list-adapters')) {
		const info = Object.entries(LIVE_ADAPTERS).map(([name, spec]) => ({
			adapter: name,
			bin: spec.bin,
			available: hasCommand(spec.bin),
		}));
		console.log(JSON.stringify([{ adapter: 'mock', bin: 'builtin', available: true }, ...info], null, 2));
		return;
	}
	if (args.includes('--help') || args.includes('-h')) {
		console.log('usage: node evals/run-live-benchmark.mjs [--adapter mock|claude|codex|gemini] [--allow-live] [--timeout-ms N] [--list-adapters] [--selftest]');
		return;
	}
	const aIdx = args.indexOf('--adapter');
	const tIdx = args.indexOf('--timeout-ms');
	const adapter = aIdx !== -1 && args[aIdx + 1] ? args[aIdx + 1] : 'mock';
	const timeoutMs = tIdx !== -1 && args[tIdx + 1] ? Number(args[tIdx + 1]) || 300000 : 300000;
	const allowLive = args.includes('--allow-live');
	const report = runBenchmark({ adapter, allowLive, timeoutMs });
	console.log(JSON.stringify(report, null, 2));
	if (!report.passed) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
