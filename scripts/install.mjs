#!/usr/bin/env node
// Cross-platform installer for improvement-cycle (Node 18+, zero dependencies).
// Works natively in Windows PowerShell/cmd, macOS, and Linux without Git Bash.
// Usage: node scripts/install.mjs <harness|all|auto> [--project DIR | --user] [--update] [--link] [--dry-run] [--remove] [--yes] [--status] [--with-cyclegoal] [--with-guard] [--with-mcp] [--help]
//        node scripts/install.mjs --doctor [--project DIR | --user] [--json]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const srcSkill = path.join(repoRoot, 'skills', 'improvement-cycle');
const srcCyclegoal = path.join(repoRoot, 'skills', 'cyclegoal');
const srcGuard = path.join(repoRoot, 'hooks', 'audit-guard.mjs');
const srcMcpServer = path.join(repoRoot, 'scripts', 'backlog-mcp.mjs');
const ALL_HARNESSES = ['claude', 'codex', 'gemini', 'cursor', 'copilot', 'opencode', 'antigravity', 'kiro', 'cline', 'amp', 'omp'];
const GUARD_HARNESSES = new Set(['cursor', 'gemini', 'copilot', 'codex']);
const MCP_HARNESSES = new Set(['claude', 'cursor', 'gemini', 'copilot']);
const MCP_SERVER_NAME = 'improvement-backlog';

function usage(code = 2) {
	const text = [
		`usage: node scripts/install.mjs <${ALL_HARNESSES.join('|')}|all|auto> [--project DIR | --user] [--update] [--link] [--dry-run] [--remove] [--yes] [--status] [--with-cyclegoal] [--with-guard] [--with-mcp] [--help]`,
		'       node scripts/install.mjs --doctor [--project DIR | --user] [--json]',
		'  auto              detect harnesses installed on this machine (checks config dirs and PATH)',
		'  default scope: --project . (current directory)',
		'  --update          update only already-installed skill folders (auto-includes cyclegoal if present)',
		'  --link            symlink/junction skill folders directly to this repo (git pull updates all)',
		'  -y, --yes         skip confirmation prompt on --remove',
		'  --status          list harness folders and install/link status without writing',
		'  --doctor          run read-only cross-OS diagnostics (Node, git, optional sh, installs, guards, MCP)',
		'  --json            emit JSON output for --doctor',
		'  --with-cyclegoal  also install/update/link/remove the cyclegoal helper skill',
		'  --with-guard      also install/merge/remove cross-harness audit-guard.mjs hook (cursor, gemini, copilot, codex)',
		'  --with-mcp        also register/remove opt-in backlog-mcp server config (claude, cursor, gemini, copilot)',
	].join('\n') + '\n';
	(code === 0 ? process.stdout : process.stderr).write(text);
	process.exit(code);
}

const args = process.argv.slice(2);
if (args.length === 0) usage(2);
if (args[0] === '-h' || args[0] === '--help') usage(0);

let doctor = false;
let jsonOut = false;
let harness;
let scope = 'project';
if (args[0] === '--doctor') {
	doctor = true;
	harness = 'auto';
	scope = 'user';
	args.shift();
} else {
	harness = args.shift();
	if (harness !== 'all' && harness !== 'auto' && !ALL_HARNESSES.includes(harness)) {
		process.stderr.write(`error: unknown harness '${harness}'\n`);
		usage(2);
	}
}

let project = '.';
let dry = false;
let remove = false;
let status = false;
let updateOnly = false;
let linkMode = false;
let withCg = false;
let withGuard = false;
let withMcp = false;
let yes = false;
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
	else if (a === '-y' || a === '--yes') yes = true;
	else if (a === '--status') status = true;
	else if (a === '--doctor') doctor = true;
	else if (a === '--json') jsonOut = true;
	else if (a === '--update') updateOnly = true;
	else if (a === '--link') linkMode = true;
	else if (a === '--with-cyclegoal') withCg = true;
	else if (a === '--with-guard') withGuard = true;
	else if (a === '--with-mcp') withMcp = true;
	else { process.stderr.write(`error: unknown option '${a}'\n`); usage(2); }
}

if (doctor && !seenProject && !seenUser) scope = 'user';
if (seenUser && seenProject) { process.stderr.write('error: --user and --project cannot be combined\n'); usage(2); }
if (seenProject && (!fs.existsSync(project) || !fs.statSync(project).isDirectory())) {
	process.stderr.write(`error: --project folder does not exist: ${project}\n`);
	usage(2);
}
if (status && remove) { process.stderr.write('error: --status and --remove cannot be combined\n'); usage(2); }
if (remove && (updateOnly || linkMode)) { process.stderr.write('error: --remove cannot be combined with --update or --link\n'); usage(2); }
if (jsonOut && !doctor) { process.stderr.write('error: --json is only supported with --doctor\n'); usage(2); }
if (doctor && (remove || updateOnly || linkMode || dry || status || withCg || withGuard || withMcp)) {
	process.stderr.write('error: --doctor cannot be combined with install, --status, or --remove flags\n');
	usage(2);
}

function getHome() {
	return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function hasCmd(cmd) {
	const rawPath = process.env.PATH || process.env.Path || '';
	if (!rawPath) return false;
	const dirs = rawPath.split(path.delimiter).filter(Boolean);
	const exts = process.platform === 'win32'
		? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
		: [''];
	const hasExt = process.platform === 'win32' && /\.[A-Za-z0-9]+$/.test(cmd);
	for (const dir of dirs) {
		for (const ext of (hasExt ? [''] : exts)) {
			const full = path.join(dir, cmd + ext);
			try {
				const st = fs.statSync(full);
				if (!st.isFile()) continue;
				if (process.platform !== 'win32') fs.accessSync(full, fs.constants.X_OK);
				return true;
			} catch {}
		}
	}
	return false;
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
		omp: () => fs.existsSync(path.join(home, '.omp')) || hasCmd('omp'),
	};
	return ALL_HARNESSES.filter((h) => checks[h]());
}

function isOwned(dir, expectedName) {
	const skillMd = path.join(dir, 'SKILL.md');
	if (!fs.existsSync(skillMd)) return false;
	const lines = fs.readFileSync(skillMd, 'utf8').replace(/\r/g, '').split('\n');
	return lines.includes(`name: ${expectedName}`);
}

function checkStateReadable(filePath) {
	if (!existsPath(filePath)) return { exists: false, readable: false };
	try {
		if (!fs.statSync(filePath).isFile()) return { exists: true, readable: false };
		fs.accessSync(filePath, fs.constants.R_OK);
		return { exists: true, readable: true };
	} catch {
		return { exists: true, readable: false };
	}
}

let names;
const targets = [];

const GUARD_TAG = 'improvement-cycle-audit-guard.mjs';

function guardSpecFor(h) {
	if (!GUARD_HARNESSES.has(h)) return null;
	const rootDir = scope === 'user' ? getHome() : path.resolve(project);
	if (h === 'cursor') {
		const dir = path.join(rootDir, '.cursor');
		return { harness: h, configPath: path.join(dir, 'hooks.json'), scriptPath: path.join(dir, 'hooks', 'improvement-cycle-audit-guard.mjs'), eventKey: 'beforeShellExecution', format: 'cursor' };
	}
	if (h === 'gemini') {
		const dir = path.join(rootDir, '.gemini');
		return { harness: h, configPath: path.join(dir, 'settings.json'), scriptPath: path.join(dir, 'hooks', 'improvement-cycle-audit-guard.mjs'), eventKey: 'BeforeTool', format: 'nested' };
	}
	if (h === 'codex') {
		const dir = path.join(rootDir, '.codex');
		return { harness: h, configPath: path.join(dir, 'hooks.json'), scriptPath: path.join(dir, 'hooks', 'improvement-cycle-audit-guard.mjs'), eventKey: 'PreToolUse', format: 'nested' };
	}
	if (h === 'copilot') {
		const dir = scope === 'user' ? path.join(rootDir, '.copilot', 'hooks') : path.join(rootDir, '.github', 'hooks');
		return { harness: h, configPath: path.join(dir, 'improvement-cycle-guard.json'), scriptPath: path.join(dir, 'improvement-cycle-audit-guard.mjs'), eventKey: 'preToolUse', format: 'nested' };
	}
	return null;
}

function isOurGuardEntry(entry) {
	if (!entry || typeof entry !== 'object') return false;
	if (typeof entry.command === 'string' && entry.command.includes(GUARD_TAG)) return true;
	if (Array.isArray(entry.hooks) && entry.hooks.some((x) => typeof x?.command === 'string' && x.command.includes(GUARD_TAG))) return true;
	return false;
}

function guardStatusTag(h) {
	const spec = guardSpecFor(h);
	if (!spec) return '';
	const hasScriptEntry = existsPath(spec.scriptPath);
	const hasScriptTarget = hasScriptEntry && fs.existsSync(spec.scriptPath);
	if (hasScriptEntry && !hasScriptTarget) return '+guard?';
	let hasConfig = false;
	if (fs.existsSync(spec.configPath)) {
		const raw = fs.readFileSync(spec.configPath, 'utf8');
		try {
			const data = JSON.parse(raw);
			const list = data && data.hooks && Array.isArray(data.hooks[spec.eventKey]) ? data.hooks[spec.eventKey] : [];
			hasConfig = list.some(isOurGuardEntry);
		} catch {
			if (raw.includes(GUARD_TAG)) return '+guard?';
		}
	}
	if (hasScriptTarget && hasConfig) return '+guard';
	if (hasScriptTarget || hasConfig) return '+guard?';
	return '';
}

function mcpSpecFor(h) {
	if (!MCP_HARNESSES.has(h)) return null;
	const rootDir = scope === 'user' ? getHome() : path.resolve(project);
	if (h === 'claude') {
		return { harness: h, configPath: scope === 'user' ? path.join(rootDir, '.claude.json') : path.join(rootDir, '.mcp.json'), rootKey: 'mcpServers', includeType: false };
	}
	if (h === 'cursor') {
		return { harness: h, configPath: path.join(rootDir, '.cursor', 'mcp.json'), rootKey: 'mcpServers', includeType: false };
	}
	if (h === 'gemini') {
		return { harness: h, configPath: path.join(rootDir, '.gemini', 'settings.json'), rootKey: 'mcpServers', includeType: false };
	}
	if (h === 'copilot') {
		return {
			harness: h,
			configPath: scope === 'user' ? path.join(rootDir, '.copilot', 'mcp-config.json') : path.join(rootDir, '.vscode', 'mcp.json'),
			rootKey: scope === 'user' ? 'mcpServers' : 'servers',
			includeType: scope !== 'user',
		};
	}
	return null;
}

function isPlainObject(v) {
	return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function mcpStatusTag(h) {
	const spec = mcpSpecFor(h);
	if (!spec || !fs.existsSync(spec.configPath)) return '';
	let raw;
	try { raw = fs.readFileSync(spec.configPath, 'utf8'); } catch { return '+mcp?'; }
	try {
		const data = JSON.parse(raw);
		if (!isPlainObject(data)) return raw.includes(MCP_SERVER_NAME) ? '+mcp?' : '';
		if (data[spec.rootKey] !== undefined && !isPlainObject(data[spec.rootKey])) {
			return raw.includes(MCP_SERVER_NAME) ? '+mcp?' : '';
		}
		const entry = data[spec.rootKey]?.[MCP_SERVER_NAME];
		if (!entry) return '';
		const validEntry = isPlainObject(entry)
			&& typeof entry.command === 'string'
			&& Array.isArray(entry.args)
			&& entry.args.some((x) => String(x).includes('backlog-mcp.mjs'));
		return validEntry ? '+mcp' : '+mcp?';
	} catch {
		return raw.includes(MCP_SERVER_NAME) ? '+mcp?' : '';
	}
}

function detectProjectHarnesses() {
	return ALL_HARNESSES.filter((h) => {
		if ((h === 'claude' || h === 'kiro' || h === 'cline') && existsPath(path.join(baseFor(h), 'improvement-cycle'))) {
			return true;
		}
		return Boolean(guardStatusTag(h) || mcpStatusTag(h));
	});
}

if (harness === 'all') {
	names = [...ALL_HARNESSES];
} else if (harness === 'auto') {
	const detected = detectInstalledHarnesses();
	if (doctor && scope === 'project') {
		const merged = new Set([...detected, ...detectProjectHarnesses()]);
		names = ALL_HARNESSES.filter((h) => merged.has(h));
	} else {
		names = detected;
	}
	if (!doctor) {
		console.log(`detected harnesses: ${names.length ? names.join(', ') : '(none)'}`);
		if (names.length === 0) process.exit(0);
	}
} else {
	names = [harness];
}

for (const h of names) {
	const t = path.join(baseFor(h), 'improvement-cycle');
	if (!status && !doctor) {
		console.log(`${h} -> ${t}`);
		if (h === 'claude') console.log('note: the Claude Code plugin also installs the read-only agents; see README');
	}
	if (!targets.includes(t)) targets.push(t);
}

function inspectSkillDirStatus(harnessName, base, gTag, mTag) {
	const t = path.join(base, 'improvement-cycle');
	const cg = path.join(base, 'cyclegoal');
	const hasCg = existsPath(path.join(cg, 'SKILL.md'));
	let label = 'not installed';
	let healthy = gTag !== '+guard?' && mTag !== '+mcp?';
	if (existsPath(t)) {
		if (isOwned(t, 'improvement-cycle')) {
			const mode = isLink(t) ? 'linked' : 'installed';
			const extras = [];
			if (hasCg) extras.push('+cyclegoal');
			if (gTag) extras.push(gTag);
			if (mTag) extras.push(mTag);
			label = extras.length ? `${mode} (${extras.join(', ')})` : mode;
		} else if (isLink(t) && !fs.existsSync(t)) {
			let linkTarget = '';
			try { linkTarget = fs.readlinkSync(t); } catch {}
			label = linkTarget ? `broken link (-> ${linkTarget})` : 'broken link';
			healthy = false;
		} else {
			label = 'foreign (not improvement-cycle)';
			healthy = false;
		}
	} else if (gTag || mTag) {
		label = `not installed (${[gTag, mTag].filter(Boolean).join(', ')})`;
	}
	return { harness: harnessName, target: t, status: label, healthy, cyclegoal: hasCg, guardStatus: gTag, mcpStatus: mTag };
}

function inspectHarnessStatus(h) {
	return inspectSkillDirStatus(h, baseFor(h), guardStatusTag(h), mcpStatusTag(h));
}

function runDoctor() {
	const nodeMajor = Number(String(process.versions.node || '').split('.')[0]);
	const nodeOk = Number.isFinite(nodeMajor) && nodeMajor >= 18;
	let gitOk = false;
	let gitVersion = null;
	try {
		gitVersion = execFileSync('git', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 3000 }).trim();
		gitOk = Boolean(gitVersion);
	} catch {}
	const shOnPath = hasCmd('sh');
	const gitBashFound = process.platform === 'win32'
		? [
			path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'sh.exe'),
			path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'sh.exe'),
		].some((p) => fs.existsSync(p))
		: shOnPath;
	const shDiag = {
		ok: shOnPath,
		status: shOnPath ? 'ok' : 'advisory',
		gitBashFound,
		note: shOnPath ? null : 'sh missing from PATH (optional: Node plugin hooks, installer, and scripts work without sh; sh is only needed for shell evals)',
	};

	const harnesses = names.map(inspectHarnessStatus);
	if (scope === 'project') {
		const sharedBase = path.join(project, '.agents', 'skills');
		if (existsPath(path.join(sharedBase, 'improvement-cycle')) && !harnesses.some((x) => path.dirname(x.target) === sharedBase)) {
			harnesses.push(inspectSkillDirStatus('.agents', sharedBase, '', ''));
		}
	}
	const mcpScript = srcMcpServer;
	const scriptCheck = checkStateReadable(mcpScript);
	const stateDir = path.join(seenProject ? path.resolve(project) : process.cwd(), 'docs', 'improvement');
	const backlogCheck = checkStateReadable(path.join(stateDir, 'BACKLOG.md'));
	const goalsCheck = checkStateReadable(path.join(stateDir, 'GOALS.md'));
	const stateInitialized = existsPath(stateDir);
	const mcpStatuses = [...MCP_HARNESSES].map((h) => [h, mcpStatusTag(h)]);
	const registeredHarnesses = mcpStatuses.filter(([, tag]) => tag === '+mcp').map(([h]) => h);
	const invalidMcpHarnesses = mcpStatuses.filter(([, tag]) => tag === '+mcp?').map(([h]) => h);
	const invalidMcpConfigs = invalidMcpHarnesses.map((h) => ({ harness: h, configPath: mcpSpecFor(h).configPath }));
	const ok = nodeOk
		&& gitOk
		&& scriptCheck.readable
		&& !harnesses.some((x) => !x.healthy)
		&& invalidMcpHarnesses.length === 0
		&& (!backlogCheck.exists || backlogCheck.readable)
		&& (!goalsCheck.exists || goalsCheck.readable);

	const report = {
		ok,
		platform: process.platform,
		scope,
		prereqs: {
			node: { ok: nodeOk, version: process.versions.node },
			git: { ok: gitOk, version: gitVersion },
			sh: shDiag,
		},
		harnesses,
		mcp: {
			scriptExists: scriptCheck.exists && scriptCheck.readable,
			scriptPath: mcpScript,
			stateDir,
			stateInitialized,
			backlogExists: backlogCheck.exists,
			backlogReadable: backlogCheck.readable,
			goalsExists: goalsCheck.exists,
			goalsReadable: goalsCheck.readable,
			registeredHarnesses,
			invalidHarnesses: invalidMcpHarnesses,
			invalidConfigs: invalidMcpConfigs,
		},
	};

	if (jsonOut) {
		console.log(JSON.stringify(report, null, 2));
	} else {
		const hSummary = harnesses.length
			? harnesses.map((x) => `${x.harness}=${x.status}`).join(', ')
			: '(none detected)';
		const stateSummary = !stateInitialized
			? 'not initialized'
			: `ready (BACKLOG=${backlogCheck.exists ? (backlogCheck.readable ? 'ok' : 'unreadable') : 'missing'}, GOALS=${goalsCheck.exists ? (goalsCheck.readable ? 'ok' : 'unreadable') : 'missing'})`;
		const regSummary = registeredHarnesses.length ? registeredHarnesses.join(',') : 'none';
		const invalidSummary = invalidMcpConfigs.length
			? `, invalid=${invalidMcpConfigs.map((x) => `${x.harness} (${x.configPath})`).join(', ')}`
			: '';
		console.log(`prereqs: node=${nodeOk ? 'ok' : 'fail'} (${process.versions.node}), git=${gitOk ? 'ok' : 'missing'}${gitVersion ? ` (${gitVersion})` : ''}, sh=${shDiag.status}${shOnPath ? '' : ' (optional; Node hooks and scripts work without sh)'}`);
		console.log(`harnesses (${scope}): ${hSummary}`);
		console.log(`mcp: script=${report.mcp.scriptExists ? 'ok' : 'missing'} (${mcpScript}), state=${stateSummary}, registered=${regSummary}${invalidSummary}`);
		console.log(ok ? 'doctor: ok' : 'doctor: issues found');
	}
	process.exit(ok ? 0 : 1);
}

if (doctor) runDoctor();

if (status) {
	for (const h of names) {
		const info = inspectHarnessStatus(h);
		console.log(`${info.harness.padEnd(12)} ${info.status.padEnd(28)} ${info.target}`);
	}
	process.exit(0);
}

if (harness !== 'all' && harness !== 'auto' && !status && !doctor) {
	if (withGuard && !GUARD_HARNESSES.has(harness)) {
		process.stderr.write(`note: --with-guard is not supported for '${harness}' (supported: ${[...GUARD_HARNESSES].join(', ')}${harness === 'claude' ? '; Claude Code ships the guard via its plugin hooks.json' : ''})\n`);
	}
	if (withMcp && !MCP_HARNESSES.has(harness)) {
		process.stderr.write(`note: --with-mcp is not supported for '${harness}' (supported: ${[...MCP_HARNESSES].join(', ')})\n`);
	}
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
			if (isLink(t) && !fs.existsSync(t)) {
				process.stderr.write(`error: ${t} is a broken symlink; remove it manually before running ${verb}\n`);
			} else {
				process.stderr.write(`error: ${t} is not an improvement-cycle install; refusing to ${verb} it\n`);
			}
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

function buildGuardEntry(spec) {
	const cmd = `node "${spec.scriptPath}"`;
	if (spec.format === 'cursor') return { command: cmd };
	return { matcher: '.*', hooks: [{ type: 'command', command: cmd }] };
}

function writeJsonAtomic(filePath, data) {
	let mode = scope === 'user' ? 0o600 : 0o644;
	if (fs.existsSync(filePath)) {
		try { mode = fs.statSync(filePath).mode & 0o777; } catch {}
	}
	const tmp = `${filePath}.tmp.${process.pid}`;
	fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode });
	try {
		if (process.platform !== 'win32') {
			try { fs.chmodSync(tmp, mode); } catch {}
		}
		fs.renameSync(tmp, filePath);
	} finally {
		if (existsPath(tmp)) removeEntry(tmp);
	}
}

function readGuardConfigOrExit(configPath) {
	try {
		const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
		if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('root must be object');
		if (data.hooks !== undefined && (!data.hooks || typeof data.hooks !== 'object' || Array.isArray(data.hooks))) {
			throw new Error('hooks must be object');
		}
		return data;
	} catch (e) {
		process.stderr.write(`error: cannot parse existing hook config ${configPath} (${e.message}); refusing to overwrite\n`);
		process.exit(1);
	}
}

function applyGuardConfig(spec, action) {
	let data = {};
	if (fs.existsSync(spec.configPath)) {
		data = readGuardConfigOrExit(spec.configPath);
	} else if (action === 'remove') {
		if (existsPath(spec.scriptPath)) { removeEntry(spec.scriptPath); console.log(`removed guard ${spec.scriptPath}`); }
		else console.log(`guard not installed: ${spec.configPath}`);
		return;
	}

	if (!data.hooks || typeof data.hooks !== 'object' || Array.isArray(data.hooks)) data.hooks = {};
	const existing = Array.isArray(data.hooks[spec.eventKey]) ? data.hooks[spec.eventKey] : [];
	const filtered = existing.filter((e) => !isOurGuardEntry(e));

	if (action === 'remove') {
		data.hooks[spec.eventKey] = filtered;
		if (filtered.length === 0) delete data.hooks[spec.eventKey];
		writeJsonAtomic(spec.configPath, data);
		if (existsPath(spec.scriptPath)) removeEntry(spec.scriptPath);
		console.log(`removed guard (${spec.harness}) from ${spec.configPath}`);
		return;
	}

	fs.mkdirSync(path.dirname(spec.scriptPath), { recursive: true });
	if (existsPath(spec.scriptPath)) removeEntry(spec.scriptPath);
	let guardLinked = false;
	if (linkMode) {
		try {
			fs.symlinkSync(srcGuard, spec.scriptPath, 'file');
			guardLinked = true;
		} catch (e) {
			if (e && (e.code === 'EPERM' || e.code === 'EACCES')) {
				fs.copyFileSync(srcGuard, spec.scriptPath);
				process.stderr.write(`note: cannot symlink guard file at ${spec.scriptPath} (${e.code}); copied instead\n`);
			} else {
				throw e;
			}
		}
	} else {
		fs.copyFileSync(srcGuard, spec.scriptPath);
	}

	filtered.push(buildGuardEntry(spec));
	data.hooks[spec.eventKey] = filtered;
	if (spec.format === 'cursor' && data.version === undefined) data.version = 1;
	fs.mkdirSync(path.dirname(spec.configPath), { recursive: true });
	writeJsonAtomic(spec.configPath, data);
	console.log(`${guardLinked ? 'linked' : 'installed'} guard (${spec.harness}) -> ${spec.configPath}`);
}

function readMcpConfigOrExit(spec) {
	try {
		const data = JSON.parse(fs.readFileSync(spec.configPath, 'utf8'));
		if (!isPlainObject(data)) throw new Error('root must be object');
		if (data[spec.rootKey] !== undefined && !isPlainObject(data[spec.rootKey])) {
			throw new Error(`${spec.rootKey} must be object`);
		}
		return data;
	} catch (e) {
		process.stderr.write(`error: cannot parse existing MCP config ${spec.configPath} (${e.message}); refusing to overwrite\n`);
		process.exit(1);
	}
}

function buildMcpEntry(spec) {
	const entry = {
		...(spec.includeType ? { type: 'stdio' } : {}),
		command: 'node',
		args: [srcMcpServer],
	};
	if (scope === 'project') {
		entry.env = { IC_STATE_DIR: path.join(path.resolve(project), 'docs', 'improvement') };
	}
	return entry;
}

function applyMcpConfig(spec, action) {
	let data = {};
	if (fs.existsSync(spec.configPath)) {
		data = readMcpConfigOrExit(spec);
	} else if (action === 'remove') {
		console.log(`mcp not configured: ${spec.configPath}`);
		return;
	}
	if (!isPlainObject(data[spec.rootKey])) data[spec.rootKey] = {};

	if (action === 'remove') {
		if (!Object.hasOwn(data[spec.rootKey], MCP_SERVER_NAME)) {
			console.log(`mcp not configured: ${spec.configPath}`);
			return;
		}
		delete data[spec.rootKey][MCP_SERVER_NAME];
		writeJsonAtomic(spec.configPath, data);
		console.log(`removed mcp (${spec.harness}) from ${spec.configPath}`);
		return;
	}

	data[spec.rootKey][MCP_SERVER_NAME] = buildMcpEntry(spec);
	fs.mkdirSync(path.dirname(spec.configPath), { recursive: true });
	writeJsonAtomic(spec.configPath, data);
	console.log(`configured mcp (${spec.harness}) -> ${spec.configPath}`);
}

const activeTargetSet = new Set(activeTargets);
const guardSpecs = names
	.map((h) => {
		const spec = guardSpecFor(h);
		if (!spec) return null;
		const skillTarget = path.join(baseFor(h), 'improvement-cycle');
		const wanted = remove
			? (withGuard || existsPath(spec.scriptPath))
			: updateOnly
				? ((withGuard && activeTargetSet.has(skillTarget)) || existsPath(spec.scriptPath))
				: withGuard;
		return wanted ? spec : null;
	})
	.filter(Boolean);

const mcpSpecs = names
	.map((h) => {
		const spec = mcpSpecFor(h);
		if (!spec) return null;
		const skillTarget = path.join(baseFor(h), 'improvement-cycle');
		const existingRegistered = fs.existsSync(spec.configPath) && mcpStatusTag(h) !== '';
		const wanted = remove
			? (withMcp || existingRegistered)
			: updateOnly
				? ((withMcp && activeTargetSet.has(skillTarget)) || existingRegistered)
				: withMcp;
		return wanted ? spec : null;
	})
	.filter(Boolean);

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
	for (const gs of guardSpecs) {
		console.log(`dry run: would ${remove ? 'remove' : 'configure'} guard (${gs.harness}) at ${gs.configPath}`);
	}
	for (const ms of mcpSpecs) {
		console.log(`dry run: would ${remove ? 'remove' : 'configure'} mcp (${ms.harness}) at ${ms.configPath}`);
	}
	process.exit(0);
}

function removeEntry(p) {
	// Never follow symlinks/junctions into the source repo when deleting!
	if (isLink(p)) fs.unlinkSync(p);
	else fs.rmSync(p, { recursive: true, force: true });
}

function readLineSync() {
	const buf = Buffer.alloc(1);
	let line = '';
	try {
		while (fs.readSync(0, buf, 0, 1, null) > 0) {
			const ch = buf.toString('utf8');
			if (ch === '\n') break;
			if (ch !== '\r') line += ch;
		}
	} catch {}
	return line.trim();
}

function runSteps(steps, doneVerb) {
	const done = [];
	for (let i = 0; i < steps.length; i++) {
		const step = steps[i];
		try {
			const didWork = step.run();
			if (didWork !== false) done.push(step.label);
		} catch (e) {
			const remaining = steps.slice(i + 1).map((s) => s.label);
			process.stderr.write(`error: failed on ${step.label}: ${e.message}\n`);
			process.stderr.write(`summary: ${doneVerb}=[${done.join(', ') || 'none'}] failed=[${step.label}] remaining=[${remaining.join(', ') || 'none'}]\n`);
			process.exit(1);
		}
	}
}

if (remove) {
	checkOwned('remove');
	for (const gs of guardSpecs) {
		if (fs.existsSync(gs.configPath)) readGuardConfigOrExit(gs.configPath);
	}
	for (const ms of mcpSpecs) {
		if (fs.existsSync(ms.configPath)) readMcpConfigOrExit(ms);
	}
	let rmCount = 0;
	for (const t of activeTargets) {
		if (existsPath(t)) rmCount++;
		if (shouldTouchCg(t) && existsPath(path.join(path.dirname(t), 'cyclegoal'))) rmCount++;
	}
	for (const gs of guardSpecs) {
		if (existsPath(gs.scriptPath)) rmCount++;
	}
	for (const ms of mcpSpecs) {
		if (fs.existsSync(ms.configPath) && mcpStatusTag(ms.harness)) rmCount++;
	}
	if (rmCount > 0 && !yes) {
		process.stderr.write(`remove ${rmCount} installed target(s)? [y/N] `);
		const ans = readLineSync();
		if (!/^(?:y|yes)$/i.test(ans)) {
			process.stderr.write('aborted: pass --yes or answer y to confirm removal\n');
			process.exit(1);
		}
	}
	const rmSteps = [];
	for (const t of activeTargets) {
		rmSteps.push({
			label: t,
			run: () => {
				if (existsPath(t)) { removeEntry(t); console.log(`removed ${t}`); return true; }
				console.log(`not installed: ${t}`);
				return false;
			},
		});
		if (shouldTouchCg(t)) {
			const cgt = path.join(path.dirname(t), 'cyclegoal');
			rmSteps.push({
				label: cgt,
				run: () => {
					if (existsPath(cgt)) { removeEntry(cgt); console.log(`removed ${cgt}`); return true; }
					console.log(`not installed: ${cgt}`);
					return false;
				},
			});
		}
	}
	for (const gs of guardSpecs) rmSteps.push({ label: gs.configPath, run: () => applyGuardConfig(gs, 'remove') });
	for (const ms of mcpSpecs) rmSteps.push({ label: ms.configPath, run: () => applyMcpConfig(ms, 'remove') });
	runSteps(rmSteps, 'removed');
	process.exit(0);
}

checkOwned('replace');
for (const gs of guardSpecs) {
	if (fs.existsSync(gs.configPath)) readGuardConfigOrExit(gs.configPath);
}
for (const ms of mcpSpecs) {
	if (fs.existsSync(ms.configPath)) readMcpConfigOrExit(ms);
}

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
				throw new Error(`cannot create link at ${dest} (${e.code}); run without --link to copy instead`);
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
				try { fs.renameSync(backup, dest); } catch (re) {
					process.stderr.write(`error: rollback restore failed (${re.message}); previous install remains at ${backup}\n`);
				}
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

const installSteps = [];
for (const t of activeTargets) {
	installSteps.push({ label: t, run: () => installOne(srcSkill, t) });
	if (shouldTouchCg(t) && fs.existsSync(srcCyclegoal)) {
		const cgt = path.join(path.dirname(t), 'cyclegoal');
		installSteps.push({ label: cgt, run: () => installOne(srcCyclegoal, cgt) });
	}
}
for (const gs of guardSpecs) installSteps.push({ label: gs.configPath, run: () => applyGuardConfig(gs, 'install') });
for (const ms of mcpSpecs) installSteps.push({ label: ms.configPath, run: () => applyMcpConfig(ms, 'install') });
runSteps(installSteps, 'installed');

if (scope === 'user' && (harness === 'all' || harness === 'auto' || harness === 'claude')) {
	const claudePlugins = path.join(getHome(), '.claude', 'plugins');
	if (fs.existsSync(claudePlugins)) {
		console.log("note: Claude Code plugins folder found; update plugin via '/plugin marketplace update kele-dev' then '/plugin update improvement-cycle@kele-dev'");
	}
}

if (activeTargets.length === 0 && guardSpecs.length === 0 && mcpSpecs.length === 0) {
	console.log('nothing updated (no existing installs found; run without --update to install)');
} else {
	console.log("next: restart your harness (if needed) and say 'improve this project' or 'show backlog'");
}
