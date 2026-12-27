#!/usr/bin/env node
// Deterministic Skill-Smell & Context-Budget Linter (Node 18+, zero deps).
// Checks Agent Skills SKILL.md progressive-disclosure hygiene, orphan references, broken links,
// unclosed fences, duplicate headings, and per-phase reference fan-out (IC-239).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SKILL_DIR = path.resolve(__dirname, '..', 'skills', 'improvement-cycle');

export function lintSkillDir(skillDir) {
	const errors = [];
	const warnings = [];
	const skillFile = path.join(skillDir, 'SKILL.md');
	if (!fs.existsSync(skillFile)) {
		return { ok: false, errors: [`SKILL.md not found in ${skillDir}`], warnings, metrics: {} };
	}

	const text = fs.readFileSync(skillFile, 'utf8');
	const lines = text.split(/\r?\n/);
	const estTokens = Math.ceil(text.length / 4);
	const maxLine = Math.max(0, ...lines.map((l) => l.length));

	if (lines.length > 500) errors.push(`SKILL.md exceeds 500 lines (${lines.length})`);
	if (text.length > 25000) errors.push(`SKILL.md exceeds 25,000-char progressive-disclosure budget (${text.length})`);
	if (maxLine > 900) warnings.push(`SKILL.md has a ${maxLine}-char line (> 900 chars)`);

	// Check unclosed fenced code blocks
	let inFence = false;
	for (const line of lines) {
		if (/^```/.test(line.trim())) inFence = !inFence;
	}
	if (inFence) errors.push('SKILL.md has an unclosed fenced code block');

	// Check duplicate ## headings & phase fan-out
	const headings = new Set();
	const phaseRefs = {};
	let currentPhase = null;
	for (const line of lines) {
		if (/^##\s+/.test(line)) {
			const h = line.trim();
			if (headings.has(h)) errors.push(`duplicate heading: ${h}`);
			headings.add(h);
			currentPhase = /^## Phase \d+/.test(h) ? h : null;
			if (currentPhase) phaseRefs[currentPhase] = new Set();
		} else if (currentPhase) {
			for (const m of line.matchAll(/\breferences\/([A-Za-z0-9._-]+\.md)\b/g)) {
				phaseRefs[currentPhase].add(m[1]);
			}
		}
	}
	for (const [phase, refs] of Object.entries(phaseRefs)) {
		if (refs.size > 4) warnings.push(`${phase} loads ${refs.size} reference files (consider keeping <= 4)`);
	}

	// Collect all markdown corpus inside the skill dir to check broken & orphan refs/templates
	const allMdTexts = [text];
	let refChars = 0;
	let refFiles = 0;
	for (const sub of ['references', 'templates']) {
		const subDir = path.join(skillDir, sub);
		if (!fs.existsSync(subDir)) continue;
		for (const f of fs.readdirSync(subDir)) {
			if (!f.endsWith('.md')) continue;
			const content = fs.readFileSync(path.join(subDir, f), 'utf8');
			allMdTexts.push(content);
			if (sub === 'references') {
				refFiles++;
				refChars += content.length;
				if (content.length > 25000) {
					warnings.push(`references/${f} exceeds 25,000 chars (${content.length})`);
				}
			}
		}
	}
	if (refChars > 150000) {
		errors.push(`references/ total size exceeds 150,000 chars (${refChars})`);
	} else if (refChars > 100000) {
		warnings.push(`references/ total size exceeds 100,000 chars (${refChars})`);
	}
	const combined = allMdTexts.join('\n');

	// Verify referenced files exist (including valid sibling cross-skill links ../<skill>/references|templates/...)
	for (const m of text.matchAll(/(?:\.\.\/([a-z0-9-]+)\/)?(references|templates)\/([A-Za-z0-9._-]+\.md)\b/g)) {
		const target = m[1]
			? path.resolve(skillDir, '..', m[1], m[2], m[3])
			: path.join(skillDir, m[2], m[3]);
		if (!fs.existsSync(target)) errors.push(`broken link in SKILL.md: ${m[0]}`);
	}

	// Verify no orphan references or templates
	for (const sub of ['references', 'templates']) {
		const subDir = path.join(skillDir, sub);
		if (!fs.existsSync(subDir)) continue;
		for (const f of fs.readdirSync(subDir).filter((x) => x.endsWith('.md'))) {
			const needle = `${sub}/${f}`;
			if (!combined.includes(needle) && !text.includes(f)) {
				warnings.push(`orphan file not referenced in SKILL.md: ${needle}`);
			}
		}
	}

	return {
		ok: errors.length === 0,
		errors,
		warnings,
		metrics: {
			lines: lines.length,
			chars: text.length,
			estTokens,
			maxLine,
			phasesChecked: Object.keys(phaseRefs).length,
			refFiles,
			refChars,
			refEstTokens: Math.ceil(refChars / 4),
		},
	};
}

function runSelftest() {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-lint-skill-'));
	try {
		fs.mkdirSync(path.join(tmp, 'references'), { recursive: true });
		fs.writeFileSync(path.join(tmp, 'references', 'used.md'), '# Used\n');
		fs.writeFileSync(path.join(tmp, 'references', 'orphan.md'), '# Orphan\n');
		fs.writeFileSync(path.join(tmp, 'SKILL.md'), [
			'---',
			'name: sample',
			'description: sample skill',
			'---',
			'## Phase 0 - Load',
			'Read `references/used.md` and `references/missing.md`.',
			'## Phase 0 - Load',
			'```',
			'unclosed fence',
		].join('\n'));
		const bad = lintSkillDir(tmp);
		if (bad.ok || !bad.errors.some((e) => e.includes('broken link')) || !bad.errors.some((e) => e.includes('duplicate heading')) || !bad.errors.some((e) => e.includes('unclosed')) || !bad.warnings.some((w) => w.includes('orphan'))) {
			throw new Error(`expected broken-link, duplicate-heading, unclosed-fence, orphan-warning; got ${JSON.stringify(bad)}`);
		}
		const real = lintSkillDir(DEFAULT_SKILL_DIR);
		if (!real.ok || real.warnings.length > 0) throw new Error(`repo skill failed lint: ${JSON.stringify({ errors: real.errors, warnings: real.warnings })}`);
		const siblingDir = path.resolve(DEFAULT_SKILL_DIR, '..', 'cyclegoal');
		const cg = lintSkillDir(siblingDir);
		if (!cg.ok || cg.warnings.length > 0) throw new Error(`cyclegoal skill failed lint: ${JSON.stringify({ errors: cg.errors, warnings: cg.warnings })}`);
		const budgetTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-lint-budget-'));
		try {
			fs.mkdirSync(path.join(budgetTmp, 'references'), { recursive: true });
			fs.writeFileSync(path.join(budgetTmp, 'SKILL.md'), 'See `references/big.md`.\n');
			fs.writeFileSync(path.join(budgetTmp, 'references', 'big.md'), 'x'.repeat(26000));
			const warnRes = lintSkillDir(budgetTmp);
			if (!warnRes.ok || !warnRes.warnings.some((w) => w.includes('exceeds 25,000 chars'))) {
				throw new Error(`expected >25k ref file warning, got ${JSON.stringify(warnRes)}`);
			}
			for (let i = 0; i < 6; i++) {
				fs.writeFileSync(path.join(budgetTmp, 'references', `p${i}.md`), 'x'.repeat(22000));
			}
			fs.writeFileSync(path.join(budgetTmp, 'SKILL.md'), 'See `references/big.md` `references/p0.md` `references/p1.md` `references/p2.md` `references/p3.md` `references/p4.md` `references/p5.md`.\n');
			const errRes = lintSkillDir(budgetTmp);
			if (errRes.ok || !errRes.errors.some((e) => e.includes('total size exceeds 150,000 chars'))) {
				throw new Error(`expected >150k total ref error, got ${JSON.stringify(errRes)}`);
			}
		} finally {
			fs.rmSync(budgetTmp, { recursive: true, force: true });
		}
		const sibTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-lint-sib-'));
		try {
			fs.mkdirSync(path.join(sibTmp, 'main', 'references'), { recursive: true });
			fs.mkdirSync(path.join(sibTmp, 'helper'), { recursive: true });
			fs.writeFileSync(path.join(sibTmp, 'main', 'references', 'shared.md'), '# Shared\n');
			fs.writeFileSync(path.join(sibTmp, 'helper', 'SKILL.md'), 'See `../main/references/shared.md`.\n');
			if (!lintSkillDir(path.join(sibTmp, 'helper')).ok) {
				throw new Error('expected valid sibling cross-skill link to pass lintSkillDir');
			}
			fs.writeFileSync(path.join(sibTmp, 'helper', 'SKILL.md'), 'See `../main/references/nope.md`.\n');
			if (lintSkillDir(path.join(sibTmp, 'helper')).ok) {
				throw new Error('expected broken sibling cross-skill link to fail lintSkillDir');
			}
		} finally {
			fs.rmSync(sibTmp, { recursive: true, force: true });
		}
		console.log(`lint-skill selftest OK: smells caught, repo SKILL.md OK (${real.metrics.lines} lines, ~${real.metrics.estTokens} tokens)`);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
}

function main() {
	const args = process.argv.slice(2);
	if (args.includes('--selftest')) {
		runSelftest();
		return;
	}
	const idx = args.indexOf('--skill-dir');
	const dir = idx !== -1 && args[idx + 1] ? path.resolve(args[idx + 1]) : DEFAULT_SKILL_DIR;
	const res = lintSkillDir(dir);
	for (const w of res.warnings) process.stderr.write(`WARN: ${w}\n`);
	if (!res.ok) {
		for (const e of res.errors) process.stderr.write(`ERROR: ${e}\n`);
		process.exit(1);
	}
	console.log(`PASS lint-skill: ${res.metrics.lines} lines, ${res.metrics.chars} chars (~${res.metrics.estTokens} tokens), ${res.metrics.refChars} ref chars, ${res.warnings.length} warnings`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
