// Keep the timer and output pipes for each CLI on an event loop free of synchronous installer tests.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const cases = [
	['scripts/cycle-state.mjs', 'cycle-state selftest OK'],
	['scripts/cycle-outcomes.mjs', 'cycle-outcomes selftest OK'],
	['hooks/next-step.mjs', 'next-step selftest OK'],
	['scripts/check-diff-budget.mjs', 'check-diff-budget selftest OK'],
	['scripts/fingerprint-backlog.mjs', 'fingerprint-backlog selftest OK'],
	['scripts/prove-guard.mjs', 'prove-guard selftest OK'],
	['scripts/sarif-bridge.mjs', 'sarif-bridge selftest OK'],
	['evals/run-live-benchmark.mjs', 'run-live-benchmark selftest OK'],
	['evals/research-benchmark.mjs', 'research-benchmark selftest OK'],
];
await Promise.all(cases.map(async ([rel, expected]) => {
	const file = fileURLToPath(new URL(`../../${rel}`, import.meta.url));
	// macOS Node 18 runners can take >60s under the concurrent check-skill load.
	const { stdout } = await run(process.execPath, [file, '--selftest'], { encoding: 'utf8', timeout: 180000 });
	if (!stdout.includes(expected)) throw new Error(`${rel} --selftest unexpected output: ${stdout}`);
}));
