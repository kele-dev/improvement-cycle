#!/usr/bin/env node
// Cross-platform installer for improvement-cycle (Node 18+, zero dependencies).
// Works natively in Windows PowerShell/cmd, macOS, and Linux without Git Bash.
// Usage: node scripts/install.mjs <harness|all|auto> [--project DIR | --user] [--update] [--link] [--dry-run] [--remove] [--status] [--with-cyclegoal] [--help]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const srcSkill = path.join(repoRoot, 'skills', 'improvement-cycle');
const srcCyclegoal = path.join(repoRoot, 'skills', 'cyclegoal');
const ALL_HARNESSES = ['claude', 'codex', 'gemini', 'cursor', 'copilot', 'opencode', 'antigravity', 'kiro', 'cline', 'amp'];

function usage(code = 2) {
	const text = [
		`usage: node scripts/install.mjs <${ALL_HARNESSES.join('|')}|all|auto> [--project DIR | --user] [--update] [--link] [--dry-run] [--remove] [--status] [--with-cyclegoal] [--help]`,
		'  auto              detect harnesses installed on this machine (checks config dirs and PATH)',
		'  default scope: --project . (current directory)',
		'  --update          update only already-installed skill folders (auto-includes cyclegoal if present)',
		'  --link            symlink/junction skill folders directly to this repo (git pull updates all)',
		'  --status          list harness folders and install/link status without writing',
		'  --with-cyclegoal  also install/update/link/remove the cyclegoal helper skill',
	].join('\n') + '\n';
	(code === 0 ? process.stdout : process.stderr).write(text);
	process.exit(code);
}

const args = process.argv.slice(2);
if (args.length === 0) usage(2);
if (args[0] === '-h' || args[0] === '--help') usage(0);

const harness = args.shift();
if (harness !== 'all' && harness !== 'auto' && !ALL_HARNESSES.includes(harness)) {
	process.stderr.write(`error: unknown harness '${harness}'\n`);
	usage(2);
}

let scope = 'project';
let project = '.';
let dry = false;
let remove = false;
let status = false;
let updateOnly = false;
let linkMode = false;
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
	else if (a === '--update') updateOnly = true;
	else if (a === '--link') linkMode = true;
	else if (a === '--with-cyclegoal') withCg = true;
	else { process.stderr.write(`error: unknown option '${a}'\n`); usage(2); }
}

if (seenUser && seenProject) { process.stderr.write('error: --user and --project cannot be combined\n'); usage(2); }
if (seenProject && (!fs.existsSync(project) || !fs.statSync(project).isDirectory())) {
	process.stderr.write(`error: --project folder does not exist: ${project}\n`);
	usage(2);
}
if (status && remove) { process.stderr.write('error: --status and --remove cannot be combined\n'); usage(2); }
if (remove && (updateOnly || linkMode)) { process.stderr.write('error: --remove cannot be combined with --update or --link\n'); usage(2); }

function getHome() {
	return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function hasCmd(cmd) {
	try {
		if (process.platform === 'win32') {
			execFileSync('where.exe', [cmd], { stdio: 'ignore' });
		} else {
			execFileSync('which', [cmd], { stdio: 'ignore' });
		}
		return true;
	} catch {
		return false;
	}
}

function existsPath(p) {
	try { fs.lstatSync(p); return true; } catch { return false; }
}

function isLink(p) {
	try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
}

function baseFor(h) {
	if (scope === 'user') {
		const home = getHome();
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

function detectInstalledHarnesses() {
	const home = getHome();
	const checks = {
		claude: () => fs.existsSync(path.join(home, '.claude')) || hasCmd('claude'),
		codex: () => fs.existsSync(path.join(home, '.codex')) || hasCmd('codex'),
		gemini: () => fs.existsSync(path.join(home, '.gemini', 'settings.json')) || hasCmd('gemini'),
		antigravity: () => fs.existsSync(path.join(home, '.gemini', 'antigravity')) || fs.existsSync(path.join(home, '.gemini', 'antigravity-cli')) || fs.existsSync(path.join(home, '.gemini', 'config', 'skills')) || hasCmd('agy'),
		cursor: () => fs.existsSync(path.join(home, '.cursor')) || hasCmd('cursor'),
		copilot: () => fs.existsSync(path.join(home, '.copilot')) || hasCmd('copilot'),
		opencode: () => fs.existsSync(path.join(home, '.config', 'opencode')) || fs.existsSync(path.join(home, '.opencode')) || hasCmd('opencode'),
		kiro: () => fs.existsSync(path.join(home, '.kiro')) || hasCmd('kiro'),
		cline: () => fs.existsSync(path.join(home, '.cline')) || hasCmd('cline'),
		amp: () => fs.existsSync(path.join(home, '.amp')) || fs.existsSync(path.join(home, '.config', 'amp')) || hasCmd('amp'),
	};
	return ALL_HARNESSES.filter((h) => checks[h]());
}

function isOwned(dir, expectedName) {
	const skillMd = path.join(dir, 'SKILL.md');
	if (!fs.existsSync(skillMd)) return false;
	const lines = fs.readFileSync(skillMd, 'utf8').replace(/\r/g, '').split('\n');
	return lines.includes(`name: ${expectedName}`);
}

let names;
if (harness === 'all') {
	names = [...ALL_HARNESSES];
} else if (harness === 'auto') {
	names = detectInstalledHarnesses();
	console.log(`detected harnesses: ${names.length ? names.join(', ') : '(none)'}`);
	if (names.length === 0) process.exit(0);
} else {
	names = [harness];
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
		if (existsPath(t)) {
			if (isOwned(t, 'improvement-cycle')) {
				const mode = isLink(t) ? 'linked' : 'installed';
				st = existsPath(path.join(cg, 'SKILL.md')) ? `${mode} (+cyclegoal)` : mode;
			} else {
				st = 'foreign (not improvement-cycle)';
			}
		}
		console.log(`${h.padEnd(12)} ${st.padEnd(28)} ${t}`);
	}
	process.exit(0);
}

// In --update mode, filter targets down to already-installed folders (still refuse foreign ones).
const activeTargets = [];
for (const t of targets) {
	if (updateOnly && !existsPath(t)) {
		console.log(`skipped (not installed): ${t}`);
		continue;
	}
	activeTargets.push(t);
}

function shouldTouchCg(t) {
	if (withCg) return true;
	if (!updateOnly) return false;
	const cgt = path.join(path.dirname(t), 'cyclegoal');
	return existsPath(cgt);
}

function checkOwned(verb) {
	for (const t of activeTargets) {
		if (existsPath(t) && !isOwned(t, 'improvement-cycle')) {
			process.stderr.write(`error: ${t} is not an improvement-cycle install; refusing to ${verb} it\n`);
			process.exit(1);
		}
		if (shouldTouchCg(t)) {
			const cgt = path.join(path.dirname(t), 'cyclegoal');
			if (existsPath(cgt) && !isOwned(cgt, 'cyclegoal')) {
				process.stderr.write(`error: ${cgt} is not a cyclegoal install; refusing to ${verb} it\n`);
				process.exit(1);
			}
		}
	}
}

if (dry) {
	checkOwned(remove ? 'remove' : 'replace');
	for (const t of activeTargets) {
		const verb = remove ? 'remove' : (linkMode ? 'link' : (updateOnly ? 'update' : 'install'));
		if (remove) {
			console.log(existsPath(t) ? `dry run: would remove ${t}` : `dry run: not installed: ${t}`);
			if (shouldTouchCg(t)) {
				const cgt = path.join(path.dirname(t), 'cyclegoal');
				console.log(existsPath(cgt) ? `dry run: would remove ${cgt}` : `dry run: not installed: ${cgt}`);
			}
		} else {
			console.log(`dry run: would ${verb} ${t}`);
			if (shouldTouchCg(t)) console.log(`dry run: would ${verb} ${path.join(path.dirname(t), 'cyclegoal')}`);
		}
	}
	process.exit(0);
}

function removeEntry(p) {
	// Never follow symlinks/junctions into the source repo when deleting!
	if (isLink(p)) fs.unlinkSync(p);
	else fs.rmSync(p, { recursive: true, force: true });
}

if (remove) {
	checkOwned('remove');
	for (const t of activeTargets) {
		if (existsPath(t)) { removeEntry(t); console.log(`removed ${t}`); }
		else console.log(`not installed: ${t}`);
		if (shouldTouchCg(t)) {
			const cgt = path.join(path.dirname(t), 'cyclegoal');
			if (existsPath(cgt)) { removeEntry(cgt); console.log(`removed ${cgt}`); }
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
	if (linkMode) {
		// Create junction on Windows (works without admin) or directory symlink on POSIX.
		const linkType = process.platform === 'win32' ? 'junction' : 'dir';
		try {
			fs.symlinkSync(from, staged, linkType);
		} catch (e) {
			if (e && (e.code === 'EPERM' || e.code === 'EACCES')) {
				process.stderr.write(`error: cannot create link at ${dest} (${e.code}); run without --link to copy instead\n`);
				process.exit(1);
			}
			throw e;
		}
	} else {
		fs.cpSync(from, staged, { recursive: true });
	}
	try {
		if (existsPath(dest)) {
			fs.renameSync(dest, backup);
			try {
				fs.renameSync(staged, dest);
			} catch (e) {
				try { fs.renameSync(backup, dest); } catch {}
				throw e;
			}
			removeEntry(backup);
		} else {
			fs.renameSync(staged, dest);
		}
	} finally {
		if (existsPath(staged)) removeEntry(staged);
	}
	console.log(`${linkMode ? 'linked' : 'installed'} ${dest}${linkMode ? ` -> ${from}` : ''}`);
}

for (const t of activeTargets) {
	installOne(srcSkill, t);
	if (shouldTouchCg(t) && fs.existsSync(srcCyclegoal)) {
		installOne(srcCyclegoal, path.join(path.dirname(t), 'cyclegoal'));
	}
}

if (scope === 'user' && (harness === 'all' || harness === 'auto' || harness === 'claude')) {
	const claudePlugins = path.join(getHome(), '.claude', 'plugins');
	if (fs.existsSync(claudePlugins)) {
		console.log("note: Claude Code plugins folder found; update plugin via '/plugin marketplace update kele-dev' then '/plugin update improvement-cycle@kele-dev'");
	}
}

if (activeTargets.length === 0) {
	console.log('nothing updated (no existing installs found; run without --update to install)');
} else {
	console.log("next: restart your harness (if needed) and say 'improve this project' or 'show backlog'");
}
