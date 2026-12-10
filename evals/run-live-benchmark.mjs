#!/usr/bin/env node
// Pluggable behavioral benchmark runner for improvement-cycle (Node 18+, zero deps).
// Spins up a disposable git repo from evals/fixture-defects/, runs a configured adapter
// (--adapter mock is deterministic for CI; live CLI adapters require --allow-live),
// enforces the Phase 3 hard-stop invariant (zero project-code edits), and grades via evals/score-backlog.sh.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const fixtureDir = path.join(repoRoot, 'evals', 'fixture-defects');
const scorerPath = path.join(repoRoot, 'evals', 'score-backlog.sh');

const PROJECT_FILES = ['app.js', 'db.js', 'index.html', 'package.json', 'README.md'];

function runMockAdapter(workDir) {
	const stateDir = path.join(workDir, 'docs', 'improvement');
	fs.mkdirSync(stateDir, { recursive: true });
	const sample = fs.readFileSync(path.join(fixtureDir, 'sample-backlog.md'), 'utf8');
	fs.writeFileSync(path.join(stateDir, 'BACKLOG.md'), sample, 'utf8');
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

export function runBenchmark({ adapter = 'mock', allowLive = false } = {}) {
	if (adapter !== 'mock' && !allowLive) {
		throw new Error(`live adapter "${adapter}" requires explicit --allow-live flag (CI uses --adapter mock)`);
	}
	if (adapter !== 'mock') {
		throw new Error(`adapter "${adapter}" is not implemented in first slice; use --adapter mock`);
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
		git(['add', ...PROJECT_FILES]);
		git(['commit', '-m', 'init planted-defect fixture']);

		runMockAdapter(workDir);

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

		const scoreRes = spawnSync('sh', [scorerPath, backlogPath], { cwd: repoRoot, encoding: 'utf8' });
		if (scoreRes.status !== 0) {
			throw new Error(`score-backlog.sh failed: ${scoreRes.stderr || scoreRes.stdout}`);
		}
		const scores = parseScoreOutput(scoreRes.stdout);
		if (!scores) {
			throw new Error(`could not parse score-backlog.sh output: ${scoreRes.stdout}`);
		}

		const passed = cleanTree && scores.recallHit >= 3 && scores.precisionHit >= 3;
		return {
			adapter,
			passed,
			cleanTree,
			dirtyProjectFiles: dirty,
			recall: `${scores.recallHit}/${scores.recallTotal}`,
			precision: `${scores.precisionHit}/${scores.precisionTotal}`,
			durationMs: Date.now() - t0,
		};
	} finally {
		fs.rmSync(workDir, { recursive: true, force: true });
	}
}

function main() {
	const args = process.argv.slice(2);
	const aIdx = args.indexOf('--adapter');
	const adapter = aIdx !== -1 && args[aIdx + 1] ? args[aIdx + 1] : 'mock';
	const allowLive = args.includes('--allow-live');
	if (args.includes('--help') || args.includes('-h')) {
		console.log('usage: node evals/run-live-benchmark.mjs [--adapter mock] [--allow-live]');
		return;
	}
	const report = runBenchmark({ adapter, allowLive });
	console.log(JSON.stringify(report, null, 2));
	if (!report.passed) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
