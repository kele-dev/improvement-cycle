#!/usr/bin/env node
// Cross-platform installer for improvement-cycle (Node 18+, zero dependencies).
// Works natively in Windows PowerShell/cmd, macOS, and Linux without Git Bash.
// Usage: node scripts/install.mjs <harness|all> [--project DIR | --user] [--dry-run] [--remove] [--status] [--with-cyclegoal] [--help]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const srcSkill = path.join(repoRoot, 'skills', 'improvement-cycle');
const srcCyclegoal = path.join(repoRoot, 'skills', 'cyclegoal');
const ALL_HARNESSES = ['claude', 'codex', 'gemini', 'cursor', 'copilot', 'opencode', 'antigravity', 'kiro', 'cline', 'amp'];

function usage(code = 2) {
	const text = [
		`usage: node scripts/install.mjs <${ALL_HARNESSES.join('|')}|all> [--project DIR | --user] [--dry-run] [--remove] [--status] [--with-cyclegoal] [--help]`,
		'  default scope: --project . (current directory)',
		'  --status          list installed harness folders without writing',
		'  --with-cyclegoal  also install/remove the cyclegoal helper skill',
	].join('\n') + '\n';
	(code === 0 ? process.stdout : process.stderr).write(text);
	process.exit(code);
}

const args = process.argv.slice(2);
if (args.length === 0) usage(2);
if (args[0] === '-h' || args[0] === '--help') usage(0);

const harness = args.shift();
let names;
if (harness === 'all') {
	names = [...ALL_HARNESSES];
} else if (ALL_HARNESSES.includes(harness)) {
	names = [harness];
} else {
	process.stderr.write(`error: unknown harness '${harness}'\n`);
	usage(2);
}

let scope = 'project';
let project = '.';
let dry = false;
let remove = false;
let status = false;
let withCg = false;
let seenProject = false;
let seenUser = false;

while (args.length > 0) {
	const a = args.shift();
	if (a === '-h' || a === '--help') usage(0);
	else if (a === '--project') {
		if (args.length === 0) { process.stderr.write('error: --project needs a folder argument\n'); usage(2); }
		if (seenProject) { process.stderr.write('error: --project given more than once\n'); usage(2); }
		const val = args.shift();
		if (!val) { process.stderr.write('error: --project needs a folder, got an empty value\n'); usage(2); }
		if (val.startsWith('-')) { process.stderr.write(`error: --project needs a folder, got the flag '${val}'\n`); usage(2); }
		seenProject = true;
		scope = 'project';
		project = val;
	} else if (a === '--user') { seenUser = true; scope = 'user'; }
	else if (a === '--dry-run') dry = true;
	else if (a === '--remove') remove = true;
	else if (a === '--status') status = true;
	else if (a === '--with-cyclegoal') withCg = true;
	else { process.stderr.write(`error: unknown option '${a}'\n`); usage(2); }
}

if (seenUser && seenProject) { process.stderr.write('error: --user and --project cannot be combined\n'); usage(2); }
if (seenProject && (!fs.existsSync(project) || !fs.statSync(project).isDirectory())) {
	process.stderr.write(`error: --project folder does not exist: ${project}\n`);
	usage(2);
}
if (status && remove) { process.stderr.write('error: --status and --remove cannot be combined\n'); usage(2); }

function baseFor(h) {
	if (scope === 'user') {
		const home = process.env.HOME || process.env.USERPROFILE || os.homedir();
		switch (h) {
			case 'claude': return path.join(home, '.claude', 'skills');
			case 'kiro': return path.join(home, '.kiro', 'skills');
			case 'cline': return path.join(home, '.cline', 'skills');
			case 'antigravity': return path.join(home, '.gemini', 'config', 'skills');
			default: return path.join(home, '.agents', 'skills');
		}
	}
	switch (h) {
		case 'claude': return path.join(project, '.claude', 'skills');
		case 'kiro': return path.join(project, '.kiro', 'skills');
		case 'cline': return path.join(project, '.cline', 'skills');
		default: return path.join(project, '.agents', 'skills');
	}
}

function isOwned(dir, expectedName) {
	const skillMd = path.join(dir, 'SKILL.md');
	if (!fs.existsSync(skillMd)) return false;
	const lines = fs.readFileSync(skillMd, 'utf8').replace(/\r/g, '').split('\n');
	return lines.includes(`name: ${expectedName}`);
}

const targets = [];
for (const h of names) {
	const t = path.join(baseFor(h), 'improvement-cycle');
	if (!status) {
		console.log(`${h} -> ${t}`);
		if (h === 'claude') console.log('note: the Claude Code plugin also installs the read-only agents; see README');
	}
	if (!targets.includes(t)) targets.push(t);
}

if (status) {
	for (const h of names) {
		const base = baseFor(h);
		const t = path.join(base, 'improvement-cycle');
		const cg = path.join(base, 'cyclegoal');
		let st = 'not installed';
		if (fs.existsSync(t)) {
			if (isOwned(t, 'improvement-cycle')) {
				st = fs.existsSync(path.join(cg, 'SKILL.md')) ? 'installed (+cyclegoal)' : 'installed';
			} else {
				st = 'foreign (not improvement-cycle)';
			}
		}
		console.log(`${h.padEnd(12)} ${st.padEnd(28)} ${t}`);
	}
	process.exit(0);
}

function checkOwned(verb) {
	for (const t of targets) {
		if (fs.existsSync(t) && !isOwned(t, 'improvement-cycle')) {
			process.stderr.write(`error: ${t} is not an improvement-cycle install; refusing to ${verb} it\n`);
			process.exit(1);
		}
		if (withCg) {
			const cgt = path.join(path.dirname(t), 'cyclegoal');
			if (fs.existsSync(cgt) && !isOwned(cgt, 'cyclegoal')) {
				process.stderr.write(`error: ${cgt} is not a cyclegoal install; refusing to ${verb} it\n`);
				process.exit(1);
			}
		}
	}
}

if (dry) {
	checkOwned(remove ? 'remove' : 'replace');
	for (const t of targets) {
		if (remove) {
			console.log(fs.existsSync(t) ? `dry run: would remove ${t}` : `dry run: not installed: ${t}`);
			if (withCg) {
				const cgt = path.join(path.dirname(t), 'cyclegoal');
				console.log(fs.existsSync(cgt) ? `dry run: would remove ${cgt}` : `dry run: not installed: ${cgt}`);
			}
		} else {
			console.log(`dry run: would install ${t}`);
			if (withCg) console.log(`dry run: would install ${path.join(path.dirname(t), 'cyclegoal')}`);
		}
	}
	process.exit(0);
}

if (remove) {
	checkOwned('remove');
	for (const t of targets) {
		if (fs.existsSync(t)) { fs.rmSync(t, { recursive: true, force: true }); console.log(`removed ${t}`); }
		else console.log(`not installed: ${t}`);
		if (withCg) {
			const cgt = path.join(path.dirname(t), 'cyclegoal');
			if (fs.existsSync(cgt)) { fs.rmSync(cgt, { recursive: true, force: true }); console.log(`removed ${cgt}`); }
			else console.log(`not installed: ${cgt}`);
		}
	}
	process.exit(0);
}

checkOwned('replace');

function installOne(from, dest) {
	const pid = process.pid;
	const staged = `${dest}.new.${pid}`;
	const backup = `${dest}.old.${pid}`;
	fs.mkdirSync(path.dirname(dest), { recursive: true });
	fs.cpSync(from, staged, { recursive: true });
	try {
		if (fs.existsSync(dest)) {
			fs.renameSync(dest, backup);
			try {
				fs.renameSync(staged, dest);
			} catch (e) {
				try { fs.renameSync(backup, dest); } catch {}
				throw e;
			}
			fs.rmSync(backup, { recursive: true, force: true });
		} else {
			fs.renameSync(staged, dest);
		}
	} finally {
		if (fs.existsSync(staged)) fs.rmSync(staged, { recursive: true, force: true });
	}
	console.log(`installed ${dest}`);
}

for (const t of targets) {
	installOne(srcSkill, t);
	if (withCg && fs.existsSync(srcCyclegoal)) {
		installOne(srcCyclegoal, path.join(path.dirname(t), 'cyclegoal'));
	}
}
console.log("next: restart your harness (if needed) and say 'improve this project' or 'show backlog'");
