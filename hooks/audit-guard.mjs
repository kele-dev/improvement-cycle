#!/usr/bin/env node
// Audit guard engine for improvement-cycle (Node 18+, zero third-party deps).
// Invoked by hooks/audit-guard.sh when node is available; also supports --batch for fast testing.
// Guards against accidents and naive injected commands during phases 0-3. Not a security boundary.
import fs from 'node:fs';
import path from 'node:path';

const STALE_MS = 240 * 60 * 1000; // 4 hours
const MAX_LOG_BYTES = 64 * 1024;

function utcTimestamp(now = new Date()) {
	const p = (n) => String(n).padStart(2, '0');
	return `${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())} ${p(now.getUTCHours())}:${p(now.getUTCMinutes())}`;
}

function guardLog(markerDir, tool, cls) {
	try {
		const logPath = path.join(markerDir, '.guard.log');
		try {
			const lst = fs.lstatSync(logPath);
			if (lst.isSymbolicLink() || lst.size >= MAX_LOG_BYTES) return;
		} catch {}
		const safeTool = String(tool || 'Bash').replace(/[^A-Za-z0-9_-]/g, '') || 'Bash';
		const flags = fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | (fs.constants.O_NOFOLLOW || 0);
		const fd = fs.openSync(logPath, flags, 0o600);
		try {
			fs.writeSync(fd, `${utcTimestamp()} ${safeTool} ${cls}\n`, null, 'utf8');
		} finally {
			fs.closeSync(fd);
		}
	} catch {}
}

function makeNotice(msg) {
	const clean = String(msg).replace(/[\x00-\x1f]/g, '');
	return JSON.stringify({ systemMessage: clean });
}

const SHELL_TOOLS = new Set([
	'bash', 'shell', 'run_shell_command', 'exec_command', 'terminal', 'run_command', 'beforeshellexecution',
	'shell_command', 'execute', 'run_commands',
]);
const READ_ONLY_TOOLS = new Set([
	'read', 'grep', 'glob', 'ls', 'view', 'webfetch', 'websearch', 'toolsearch',
	'taskoutput', 'todoread', 'listmcpresourcestool', 'readmcpresourcetool', 'askuserquestion',
	'read_file', 'search_web',
	'grep_search', 'list_directory', 'read_many_files', 'google_web_search', 'web_fetch',
	'ask_user', 'request_user_input', 'ask_question', 'askquestions',
]);

function normalizeTool(rawTool, hookEvent, hasCmd, hasFile) {
	const t = String(rawTool || '').replace(/\n/g, ' ').trim();
	const low = t.toLowerCase();
	if (low === 'powershell' || low === 'pwsh') return 'PowerShell';
	if (SHELL_TOOLS.has(low)) return 'Bash';
	if (!t && (String(hookEvent || '').toLowerCase() === 'beforeshellexecution' || (hasCmd && !hasFile))) return 'Bash';
	return t;
}

function toNativeFsPath(p) {
	if (process.platform === 'win32') {
		const m = /^\/([A-Za-z])(\/.*)?$/.exec(String(p || ''));
		if (m && !fs.existsSync(p)) return `${m[1].toUpperCase()}:${m[2] || '/'}`;
	}
	return p;
}

function isInsideRealStateDir(baseDir, rel) {
	const cmp = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
	const stateDir = path.resolve(baseDir, 'docs', 'improvement');
	if (!fs.existsSync(baseDir) || !fs.existsSync(stateDir)) return false;
	let realBase;
	let realState;
	try {
		realBase = normPath(fs.realpathSync(baseDir)).replace(/\/$/, '');
		realState = normPath(fs.realpathSync(stateDir)).replace(/\/$/, '');
	} catch {
		return false;
	}
	if (cmp(realState) !== cmp(`${realBase}/docs/improvement`)) return false;
	const subRel = rel.replace(/^docs\/improvement\/?/, '');
	const fullTarget = path.resolve(stateDir, subRel);
	// Walk up to nearest existing path to resolve symlinks on existing files or parent dirs.
	let probe = fullTarget;
	const tail = [];
	while (!fs.existsSync(probe)) {
		const parent = path.dirname(probe);
		if (parent === probe) break;
		tail.unshift(path.basename(probe));
		probe = parent;
	}
	if (!fs.existsSync(probe)) return false;
	let realProbe;
	try { realProbe = fs.realpathSync(probe); } catch { return false; }
	const resolved = normPath(tail.length ? path.join(realProbe, ...tail) : realProbe);
	return cmp(resolved) === cmp(realState) || cmp(resolved).startsWith(`${cmp(realState)}/`);
}

function extractPayload(j) {
	let ti = {};
	if (j.tool_input && typeof j.tool_input === 'object') ti = j.tool_input;
	else if (typeof j.toolArgs === 'string') {
		try { const p = JSON.parse(j.toolArgs); if (p && typeof p === 'object') ti = p; } catch {}
	} else if (j.toolArgs && typeof j.toolArgs === 'object') ti = j.toolArgs;
	else if (j.arguments && typeof j.arguments === 'object') ti = j.arguments;

	const firstStr = (...vals) => {
		for (const v of vals) if (typeof v === 'string' && v.length > 0) return v;
		return '';
	};
	const fp = firstStr(
		ti.file_path, ti.notebook_path, ti.filePath, ti.path, ti.target_file, ti.TargetFile,
		j.file_path, j.notebook_path, j.filePath, j.path,
	);
	const rawCmd = firstStr(ti.command, ti.cmd, ti.CommandLine, j.command, j.cmd, j.CommandLine);
	const rawTool = firstStr(j.tool_name, j.toolName);
	const hookEvent = firstStr(j.hook_event_name, j.hookEventName);
	return {
		tool: normalizeTool(rawTool, hookEvent, Boolean(rawCmd), Boolean(fp)),
		filePath: fp.replace(/\n/g, ' '),
		cmd: rawCmd.replace(/\n/g, ';'),
	};
}
function normPath(p) {
	let n = String(p || '').replace(/\\/g, '/').replace(/\/+/g, '/');
	const m = /^([A-Za-z]):\/(.*)$/.exec(n);
	if (m) n = `/${m[1].toLowerCase()}/${m[2]}`;
	return n;
}

// Strip quotes that wrap command names ("rm", 'cp', r''m) while preserving spaces inside quotes as _.
function stripCommandQuotes(cmd) {
	if (!cmd.includes('"') && !cmd.includes("'")) return cmd;
	let out = '';
	let quote = null;
	for (let i = 0; i < cmd.length; i++) {
		const ch = cmd[i];
		if (ch === '\\' && quote !== "'" && i + 1 < cmd.length) {
			const next = cmd[i + 1];
			if (next === '\\') {
				out += 'B';
				i++;
				continue;
			}
			if (next === '"') {
				out += 'E';
				i++;
				continue;
			}
		}
		if (!quote) {
			if (ch === '"' || ch === "'") {
				quote = ch;
				continue;
			}
			out += ch;
		} else if (ch === quote) {
			quote = null;
		} else {
			if (/[ ;&|()<>{}`]/.test(ch)) out += '_';
			else out += ch;
		}
	}
	return out;
}

// Strip PowerShell backtick escapes before command-name matching (copied variant; never replaces original cmd).
function stripPsBackticks(cmd) {
	return cmd.replace(/`([A-Za-z0-9_.-])/g, '$1');
}

// Blank quoted segments to detect unquoted redirects.
// keepDouble=true blanks only single quotes (to detect redirects inside double-quoted $(...) or backticks).
function stripQuotedForRedirect(cmd, keepDouble = false, isPowerShell = false) {
	let out = '';
	let quote = null;
	for (let i = 0; i < cmd.length; i++) {
		const ch = cmd[i];
		if (isPowerShell) {
			if (ch === '`' && quote !== "'" && i + 1 < cmd.length) {
				const next = cmd[i + 1];
				if (next === '`' || next === '"') {
					out += quote ? (quote === '"' && keepDouble ? ch + next : '') : 'E';
					i++;
					continue;
				}
			}
		} else if (ch === '\\' && quote !== "'" && i + 1 < cmd.length) {
			const next = cmd[i + 1];
			if (next === '\\' || next === '"') {
				out += quote ? '' : 'E';
				i++;
				continue;
			}
		}
		if (!quote) {
			if (ch === "'") {
				quote = "'";
				out += 'Q';
			} else if (ch === '"') {
				if (keepDouble) {
					out += '"';
					quote = '"';
				} else {
					quote = '"';
					out += 'Q';
				}
			} else {
				out += ch;
			}
		} else if (ch === quote) {
			if (quote === '"' && keepDouble) out += '"';
			quote = null;
		} else if (quote === '"' && keepDouble) {
			out += ch;
		}
	}
	return out;
}

// Shared regex building blocks (mirror hooks/audit-guard.sh).
const INAM = '(?:node|nodejs|python[0-9.]*|pypy[0-9.]*|perl[0-9.]*|ruby[0-9.]*|php[0-9.]*|deno|bun)(?:\\.exe)?';
const GITOPT_PREFIX = '(?:\\\\+|(?:[A-Za-z]:)?[^ ;&|()`{}\\t]*[/\\\\])?';
const PRE = '(?:(?:[A-Za-z_][A-Za-z0-9_]*=[^ ;&|]*|command(?: +-p)?|builtin|(?:sudo|doas|env|nohup|time|exec|xargs|nice|timeout|setsid|stdbuf|ionice|chrt|taskset)(?: +(?:-[nugskcCILdEPJ] +[^ ;&|-][^ ;&|]*|-[^ ;&|]+|[0-9][^ ;&|]*))*) +)*';
const KW = '(?:(?:then|do|else|elif|if|while|until|!)[ \\t]+)*';
const CMDPOS = `(?:^|[;&|(\`{])[ \\t]*${KW}${PRE}${GITOPT_PREFIX}`;
const SYNOK_RE = new RegExp(`^[ \\t]*${KW}${PRE}${GITOPT_PREFIX}(?:(?:node|nodejs)(?:\\.exe)? +(?:--check|-c)|(?:python|pypy)[0-9.]*(?:\\.exe)? +-m +py_compile|perl[0-9.]*(?:\\.exe)? +-c|ruby[0-9.]*(?:\\.exe)? +-c|php[0-9.]*(?:\\.exe)? +-l)(?: |$)`);
const INTERP_RE = new RegExp(`${CMDPOS}${INAM}(?: +-[^ ]+)* +-(?:[a-zA-Z]*[ecErp]|-eval|-print|-require|-import|-experimental-loader|-test)(?:[ ='"]|$)`);
const GITOPT = `${CMDPOS}git(?:\\.exe)?(?: +-[pP]| +-C[^ ;&|]+| +-[Cc] +[^ ;&|]+| +--(?:git-dir|work-tree|namespace|super-prefix|config-env|exec-path) +[^ ;&|]+| +--[a-z-]+(?:=[^ ;&|]+)?)* +`;

const RE_PS_VERB_CMD = new RegExp(`(?:^|[;&|({])[ \\t]*(?:&[ \\t]*)?${GITOPT_PREFIX}(?:Set-Content|Add-Content|Out-File|Tee-Object|New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content|Clear-Item|Set-Item|Set-ItemProperty|New-ItemProperty|Remove-ItemProperty|Export-[A-Za-z]+|Expand-Archive|Compress-Archive|Invoke-WebRequest|Invoke-RestMethod|Invoke-Expression|Invoke-Item|Invoke-Command|Start-Process|Start-BitsTransfer|Install-Module|Install-Package|Install-Script|Add-Type|Set-Acl|Unblock-File|Start-Job|Start-ThreadJob|Save-Module|Update-Module|Uninstall-Module|Install-PSResource)(?:\\.exe)?(?:[ \\t;&|)(}]|$)`, 'i');
const RE_PS_ALIAS_CMD = new RegExp(`(?:^|[;&|({])[ \\t]*(?:&[ \\t]*)?${GITOPT_PREFIX}(?:ni|ri|rni|mi|move|cpi|copy|cp|mv|rm|del|erase|rd|rmdir|ren|md|mkdir|iex|iwr|irm|icm|saps|start|sc|ac|ii|tee|cmd|powershell|pwsh|clc|cli|clp|si|sp|rp|epcsv|sal|nal|sajb)(?:\\.exe)?(?:[ \\t;&|)(}]|$)`, 'i');
const RE_PS_NET = /\[(?:System\.)?IO\.[A-Za-z]+\]::|StreamWriter|FileStream|WebClient|SetEnvironmentVariable|\[(?:System\.)?Diagnostics\.Process\]::|ProcessStartInfo|HttpClient|WebRequest|TcpClient|Net\.Dns|FileInfo|DirectoryInfo/i;

const RE_GIT_WRITE_LIST = [
	new RegExp(`${GITOPT}(?:commit|push|reset|checkout|switch|rebase|merge|stash|clean|apply|am|cherry-pick|revert|tag|rm|mv|restore|add|update-ref|worktree|pull|fetch|gc|init|submodule|symbolic-ref|prune|filter-branch|clone|checkout-index|maintenance|read-tree|repack|pack-refs|fast-import|send-email)(?: |$)`),
	new RegExp(`${GITOPT}branch(?: +[^;&|]*)? +(?:-[dDmMcCfu]|--delete|--move|--copy|--set-upstream-to|--force|--unset-upstream|--edit-description)(?: |=|$)`),
	new RegExp(`${GITOPT}remote +(?:add|remove|rm|rename|set-url|set-head|set-branches|prune|update)(?: |$)`),
	new RegExp(`${GITOPT}(?:update-index|bundle +create|notes(?: +--ref[= ][^ ]+)? +(?:add|append|copy|edit|merge|remove|prune)|reflog +(?:expire|delete)|sparse-checkout +(?:init|set|add|reapply|disable)|bisect +(?:start|bad|good|new|old|skip|reset|replay|run)|replace +(?:[^-;&| ][^ ;&|]*|-[dgef]|--(?:delete|edit|graft|force|convert-graft-file)))(?: |$)`),
	new RegExp(`${GITOPT}archive(?: +[^;&|]*)? +(?:-o[^ ;&|]*|--output)(?: |=|$)`),
	new RegExp(`${GITOPT}hash-object(?: +[^;&|]*)? +-w(?: |$)`),
	new RegExp(`${GITOPT}(?:diff|log|show|format-patch)(?: +[^;&|]*)? +--output(?:=| |$)`),
	new RegExp(`${GITOPT}grep(?: +[^;&|]*)? +(?:-[a-zA-Z]*O[^ ;&|]*|--open-files-in-pager(?:=[^ ;&|]*)?)(?: |$)`),
];

const RE_PKG_BUILD_LIST = [
	new RegExp(`${CMDPOS}(?:npm|pnpm|yarn|bun) +(?:install|i|add|ci|update|remove|uninstall)(?: |$)`),
	new RegExp(`${CMDPOS}npm +audit +fix(?: |$)`),
	new RegExp(`${CMDPOS}pip3? +install(?: |$)`),
	new RegExp(`${CMDPOS}(?:cargo|go) +(?:install|add|get)(?: |$)`),
	new RegExp(`${CMDPOS}(?:gem|composer|brew|apt|apt-get) +(?:install|require)(?: |$)`),
	new RegExp(`${CMDPOS}(?:make|gmake|npx|bunx|uvx)(?: |$)`),
	new RegExp(`${CMDPOS}(?:npm|pnpm|yarn|bun) +(?:run|run-script|test|t|exec|x|dlx|start)(?: |$)`),
	new RegExp(`${CMDPOS}uv +(?:run|tool +(?:run|install|upgrade|uninstall)|pip +(?:install|uninstall|sync)|add|remove|sync|init|venv|lock)(?: |$)`),
	new RegExp(`${CMDPOS}pipx +(?:run|install|inject|upgrade|reinstall|uninstall)(?: |$)`),
	new RegExp(`${CMDPOS}yarn *(?:$|[;&|)])`),
];

const RE_WRITE_CMD_LIST = [
	new RegExp(`${CMDPOS}(?:rm|mv|cp|chmod|chown|truncate|dd|tee) `),
	new RegExp(`${CMDPOS}(?:rmdir|unlink|ln|install|touch|mkdir|ed|ex|shred|split|scp|ssh|sponge|rename)(?: |$)`),
	new RegExp(`${CMDPOS}openssl(?: [^;&|]*)? -(?:out|keyout)(?: |$)`),
	new RegExp(`${CMDPOS}sed(?: +[^;&|]*)? +(?:-[a-zA-Z]*i[^ ;&|]*|--in-place(?:=[^ ;&|]*)?)(?: |$)`),
	new RegExp(`${CMDPOS}env(?: +[^;&|]*)? +(?:-S|--split-string)(?:[ ='"]|$)`),
	new RegExp(`${CMDPOS}perl[^;&|]* -[a-zA-Z]*i`),
	new RegExp(`${CMDPOS}(?:sh|bash|zsh|dash|ksh) +-[a-z]*c(?: |$)`),
	new RegExp(`\\|[ \\t]*${PRE}(?:/[^ ;&|]*/)?(?:sh|bash|zsh|dash|ksh)(?: |$|;|&|\\|)`),
	new RegExp(`\\|[ \\t]*${PRE}(?:/[^ ;&|]*/)?${INAM}(?: *$| +-(?: |$)| +[^ -])`),
	new RegExp(`${CMDPOS}eval `),
	new RegExp(`${CMDPOS}curl[^;&|]* (?:-[a-zA-Z]*[oODc]|--(?:output|remote-name|remote-name-all|output-dir|dump-header|cookie-jar|trace|trace-ascii|stderr|libcurl|etag-save|hsts|alt-svc|ssl-sessions)(?:[ =]|$))`),
	new RegExp(`${CMDPOS}wget `),
	new RegExp(`${CMDPOS}find[^;&|]* -(?:delete|fprint|fprintf|fls)(?: |$)`),
	new RegExp(`${CMDPOS}(?:awk|gawk|mawk|nawk) .*(?:(?:print|printf)[^;&|>]*>>? *(?:[^ &/]|\\/[^d])|system\\(|-i +inplace)`),
	new RegExp(`${CMDPOS}sed .*(?:\\/[gpIiM0-9]*[wWe](?: |'|"|$)|['" ;{}](?:[0-9,$]+)?[wW] +[^ '"]|--in-place)`),
	new RegExp(`${CMDPOS}sort(?: .*)? (?:-[a-zA-Z]*o|--output)`),
	new RegExp(`${CMDPOS}tar +(?:-?[a-zA-Z]*[xc][a-zA-Z]*|[^;&|]* +-[a-zA-Z]*[xc][a-zA-Z]*)(?: |$)`),
	new RegExp(`${CMDPOS}tar .*--(?:extract|get|create)`),
	/(?:^|[ :])migrate(?:[ :]|$)/,
	new RegExp(`${CMDPOS}(?:patch|rsync|unzip|zip|gzip|gunzip|docker|kubectl)(?: |$)`),
	new RegExp(`${CMDPOS}gh +(?:pr +(?:create|merge|close|edit|comment|review|reopen|ready)|release|repo +(?:create|delete|edit|fork|rename|archive)|issue +(?:create|close|edit|comment|reopen|delete|transfer))(?: |$)`),
	new RegExp(`${CMDPOS}curl[^;&|]* (?:-[a-zA-Z]*[XdTF]|--(?:request|data[a-z-]*|form[a-z-]*|upload-file|json)(?:[ =]|$))`),
];

const RE_UNQUOTED_WRITE = new RegExp(`${CMDPOS}(?:rm|mv|cp|chmod|chown|truncate|dd|tee|rmdir|unlink|ln|install|touch|mkdir|ed|ex|shred|split|scp|ssh|sponge|rename|make|gmake|npx|bunx|uvx|patch|rsync|unzip|zip|gzip|gunzip|docker|kubectl|eval|wget)(?: |$)`);
const RE_SHELL_WRAPPER_1 = new RegExp(`${CMDPOS}(?:cmd|powershell|pwsh|lua|rscript|java|osascript|wscript|cscript)(?:\\.exe)?(?:[ <]|$)`, 'i');
const RE_SHELL_WRAPPER_2 = new RegExp(`${CMDPOS}(?:go|cargo|dotnet)(?:\\.exe)? +(?:run|test|generate|build|bench)(?:[ <]|$)`, 'i');
const RE_NET_EXFIL_CMD = new RegExp(`${CMDPOS}(?:nc|ncat|netcat|socat|dig|nslookup|host|telnet|ftp|sftp|tftp)(?:\\.exe)?(?: |$)`, 'i');
const RE_CURL_CMD = new RegExp(`${CMDPOS}curl(?:\\.exe)?(?: |$)`, 'i');
const RE_FIND_CMD = new RegExp(`${CMDPOS}find(?: |$)`);

function extractFindExecCommands(c) {
	if (!RE_FIND_CMD.test(c)) return [];
	const sub = [];
	const execRe = /[ \t]-(?:exec|execdir|ok|okdir)[ \t]+/g;
	let m;
	while ((m = execRe.exec(c)) !== null) {
		const tail = c.slice(m.index + m[0].length);
		const endMatch = /\\;|[ \t]+\+(?:[ \t]|$)|;|&&|\|\|/.exec(tail);
		const part = (endMatch ? tail.slice(0, endMatch.index) : tail).trim();
		if (part) sub.push(part);
	}
	return sub;
}

const RE_FORMAT_PATCH = new RegExp(`${GITOPT}format-patch(?: |$)`);
const RE_BR_NEW = new RegExp(`${GITOPT}branch(?: +-[^ ;&|]+)* +[^- ;&|<>][^ ;&|<>]*(?: |$)`);
const RE_BR_LIST = new RegExp(`${GITOPT}branch(?: +[^;&|]*)? +(?:-a|-r|-l|-v|-vv|--all|--remotes|--list|--verbose|--contains|--no-contains|--merged|--no-merged|--points-at|--format|--sort)(?: |=|$)`);
const RE_GH_API = new RegExp(`${CMDPOS}gh +api(?: |$)`);
const RE_GIT_CONFIG = new RegExp(`${GITOPT}config(?: |$)`);
const RE_GIT_EXEC = new RegExp(`${GITOPT}(?:--exec-path(?:=[^ ;&|]+| +[^ ;&|]+)|(?:-c +|--config-env[= ])['"]?(?:alias\\.|core\\.(?:fsmonitor|pager|editor|sshcommand|hookspath|askpass|gitproxy)|pager\\.|sequence\\.editor|diff\\.external|(?:diff|merge)\\.[^ =]+\\.(?:command|textconv|driver)|filter\\.[^ =]+\\.(?:clean|smudge|process)|credential\\.|gpg\\.|include(?:if)?\\.|uploadpack\\.))`, 'i');

const GITNAMES = 'GIT_(?:CONFIG_(?:PARAMETERS|COUNT|KEY_[0-9]+|GLOBAL|SYSTEM)|EXTERNAL_DIFF|EXEC_PATH|SSH|SSH_COMMAND|ASKPASS|PROXY_COMMAND|EDITOR|SEQUENCE_EDITOR|INDEX_FILE|PAGER)';
const RE_GIT_ENV = new RegExp(`(?:^|[;&|(\`{!])[ \\t]*${KW}${PRE}(?:(?:export|declare|typeset|readonly|local)(?: +-[a-zA-Z]+)*(?: +[^ ;&|]+)* +['"]?)?${GITNAMES}\\+?=`, 'i');
const RE_GIT_EXPORT = new RegExp(`(?:^|[;&|(\`{!])[ \\t]*${KW}(?:export|(?:declare|typeset|local) +-[a-zA-Z]*x[a-zA-Z]*)(?: +[^ ;&|]+)* +(?:['"]?${GITNAMES}(?:[ ;&|)]|$)|['"]?\\$)`, 'i');
const RE_GIT_SET_A = new RegExp(`(?:^|[;&|(\`{!])[ \\t]*${KW}set +(?:-[a-zA-Z]*a[a-zA-Z]*|-o +allexport)(?:[ ;&|]|$).*${GITNAMES}`, 'i');
const RE_PAGER_OK_1 = /(^|[^A-Za-z0-9_:])[Gg][Ii][Tt]_[Pp][Aa][Gg][Ee][Rr][ \t]*=[ \t]*(?:''|""|(?:cat|less|more)|'(?:cat|less|more)(?: +-[A-Za-z]+)*'|"(?:cat|less|more)(?: +-[A-Za-z]+)*")([ \t;&|)}]|$)/g;
const RE_PAGER_OK_2 = /(^|[^A-Za-z0-9_:])[Gg][Ii][Tt]_[Pp][Aa][Gg][Ee][Rr]=([ \t;&|)}]|$)/g;
const RE_PS_PAGER_OK = /\$\{?env:[Gg][Ii][Tt]_[Pp][Aa][Gg][Ee][Rr]\}?[ \t]*=[ \t]*(?:'(?:cat|less|more)?'|"(?:cat|less|more)?")[ \t]*(;|$)/g;
const RE_PS_GIT_ENV = new RegExp(`\\$\\{?env:${GITNAMES}\\}?[ \\t]*=`, 'i');

const RE_SCRIPT_RUN = new RegExp(`${CMDPOS}${INAM}(?: +-[^ ]+)* +[^ -][^ ]*\\.(?:js|mjs|cjs|ts|py|pl|rb|php)(?: |$)`);
const RE_INTERP_RUN = new RegExp(`${CMDPOS}${INAM}(?: +-[^ ]+)* +(?:[^ -][^ ]*|-)(?: |$)`);
const RE_SHELL_SCRIPT = new RegExp(`${CMDPOS}(?:sh|bash|zsh|dash|ksh)(?: +-[^ ]+)*(?: *$| *[;&|)]| +[^- ;&|)])`);
const RE_SHELL_OK = new RegExp(`^[ \\t]*${KW}${PRE}${GITOPT_PREFIX}(?:sh|bash|zsh|dash|ksh)(?:\\.exe)? +(?:-[a-z]*n|--version|--help)(?: |$)`);
const RE_DIRECT = new RegExp(`${CMDPOS}(?:(?:\\.|source)[ \\t]+)?(?:\\.\\.?[/\\\\]|[^ ;&|()<>=]*\\.(?:sh|ps1|bat|cmd)(?:[ ;&|)]|$))`, 'i');

// IC-216: Allowlist of safe read-only inline interpreter calls (all other -e/-c/--eval are denied).
const SAFE_INLINE_INTERP = [
	// Python JSON / YAML read-only parsing (used by dimensions.md CI smoke checks)
	/^(?:python|pypy)[0-9.]* +-c +(?:"import (?:json|yaml)(?:, *sys)?; *(?:json\.load|yaml\.safe_load)\(open\((?:sys\.argv\[1\]|['"][^'"`$&;|]+['"])\)\)"|'import (?:json|yaml)(?:, *sys)?; *(?:json\.load|yaml\.safe_load)\(open\((?:sys\.argv\[1\]|["'][^'"`$&;|]+["'])\)\)')(?: +[^;&|><`$]+)?$/,
	// Python simple read-only print with no write/exec/obfuscation calls
	/^(?:python|pypy)[0-9.]* +-c +(?:"(?:import (?:os|sys|json|yaml|re|math); *)?print\([A-Za-z0-9_.,' ]+\)"|'(?:import (?:os|sys|json|yaml|re|math); *)?print\([A-Za-z0-9_.,\" ]+\)')$/,
	// Perl strictly read-only open (<) with no other statements
	/^perl[0-9.]* +-e +(?:'open +[A-Z][A-Za-z0-9_]*, *"<[^'"`$&;|>|]+"'|"open +[A-Z][A-Za-z0-9_]*, *'<[^'"`$&;|>|]+'")$/,
];

function isSafeInlineInterpreter(cmd) {
	const trimmed = cmd.trim();
	return SAFE_INLINE_INTERP.some((re) => re.test(trimmed));
}

// IC-217: Curl is allowed only for pure read-only header probes (-I/--head) with static URL (no query/data/subshell/vars).
function isSafeCurl(cmd) {
	const parts = cmd.split(/[;&|]+/).map((s) => s.trim()).filter(Boolean);
	for (const p of parts) {
		if (!RE_CURL_CMD.test(p)) continue;
		// Must have -I or --head (e.g. -sI, -I, --head)
		if (!/(?:^| )(?:-[a-zA-Z]*I[a-zA-Z]*|--head)(?: |$)/.test(p)) return false;
		// No variable interpolation, command substitution, or query string carrying exfil data
		if (/[?$`]/.test(p)) return false;
		// No write/upload/data/config/trace/exfil flags (short flags can attach values like -o/tmp/x or -d1=2)
		if (/ (?:-[a-zA-Z]*[oOXdTFbHuADcKe]|--(?:output|remote-name|remote-name-all|output-dir|request|data[a-z-]*|form[a-z-]*|upload-file|json|url|url-query|header|proxy-header|cookie|user|user-agent|referer|dump-header|cookie-jar|config|trace|trace-ascii|stderr|next|libcurl|etag-save|hsts|alt-svc|ssl-sessions)(?:[ =]|$))/.test(p)) return false;
	}
	return true;
}

function isExactMarkerRemoval(cmd, marker, fsMarker) {
	const candidates = new Set([
		'docs/improvement/.audit-active',
		'docs\\improvement\\.audit-active',
	]);
	for (const p of [marker, fsMarker]) {
		if (!p) continue;
		candidates.add(p);
		candidates.add(p.replace(/\//g, '\\'));
		candidates.add(p.replace(/\\/g, '/'));
		candidates.add(p.replace(/[\\/]docs[\\/]improvement[\\/]\.audit-active$/, '/docs/improvement/.audit-active'));
		candidates.add(p.replace(/[\\/]docs[\\/]improvement[\\/]\.audit-active$/, '\\docs\\improvement\\.audit-active'));
	}
	for (const c of candidates) {
		if (
			cmd === `rm -f ${c}` ||
			cmd === `rm -f "${c}"` ||
			cmd === `rm -f '${c}'` ||
			cmd === `Remove-Item -Force ${c}` ||
			cmd === `Remove-Item -Force '${c}'` ||
			cmd === `Remove-Item -Force "${c}"`
		) {
			return true;
		}
	}
	return false;
}

function checkCommand(tool, cmd, marker, fsMarker) {
	// Exact marker removal allowlist
	if (isExactMarkerRemoval(cmd, marker, fsMarker)) {
		return null;
	}

	const cmdu = stripCommandQuotes(cmd);
	const both = cmdu === cmd ? [cmd] : [cmd, cmdu];
	if (tool !== 'PowerShell' && cmdu.includes('\\')) {
		const bsUnesc = cmdu.replace(/\\([A-Za-z0-9_.-])/g, '$1');
		if (!both.includes(bsUnesc)) both.push(bsUnesc);
	}
	if ((tool === 'PowerShell' || process.platform === 'win32') && cmd.includes('`')) {
		const psUnbt = stripPsBackticks(cmd);
		if (!both.includes(psUnbt)) both.push(psUnbt);
		const psUnbtq = stripCommandQuotes(psUnbt);
		if (!both.includes(psUnbtq)) both.push(psUnbtq);
	}
	for (const c of [...both]) {
		for (const sub of extractFindExecCommands(c)) both.push(sub);
	}

	if (both.some((c) => RE_PS_VERB_CMD.test(c) || RE_PS_NET.test(c))) {
		return 'powershell-write';
	}
	if (tool === 'PowerShell' && both.some((c) => RE_PS_ALIAS_CMD.test(c))) {
		return 'powershell-write';
	}

	// Evaluate named rule families in order so reported rule matches the actual violation (fixes IC-207).
	for (const re of RE_GIT_WRITE_LIST) {
		if (both.some((c) => re.test(c))) return 'git-write';
	}
	for (const re of RE_PKG_BUILD_LIST) {
		if (both.some((c) => re.test(c))) return 'package-or-build';
	}
	for (const re of RE_WRITE_CMD_LIST) {
		if (both.some((c) => re.test(c))) return 'write-command';
	}
	if (cmdu !== cmd && RE_UNQUOTED_WRITE.test(cmdu)) {
		return 'write-command';
	}
	// IC-215: Shell wrappers and code-executing runtimes
	if (both.some((c) => RE_SHELL_WRAPPER_1.test(c) || RE_SHELL_WRAPPER_2.test(c))) {
		return 'shell-wrapper';
	}
	// IC-322: Fallback PowerShell short aliases on Windows cross-harness shell tools after Bash/wrapper rule families
	if (process.platform === 'win32' && both.some((c) => RE_PS_ALIAS_CMD.test(c))) {
		return 'powershell-write';
	}
	// IC-217: Network exfil tools (nc, ncat, socat, dig, nslookup, etc.) and non-header/dynamic curl
	if (both.some((c) => RE_NET_EXFIL_CMD.test(c))) {
		return 'network-exfil';
	}
	if (both.some((c) => RE_CURL_CMD.test(c)) && !both.every((c) => isSafeCurl(c))) {
		return 'network-exfil';
	}
	// git format-patch without --stdout
	if (both.some((c) => c.includes('format-patch'))) {
		for (const c of both) {
			for (const part of c.split(/[;&|]/)) {
				if (RE_FORMAT_PATCH.test(part) && !/ --stdout(?: |$)/.test(part)) {
					return 'git-format-patch';
				}
			}
		}
	}
	// git branch NAME (creation)
	if (both.some((c) => c.includes('branch'))) {
		for (const c of both) {
			for (const part of c.split(/[;&|]/)) {
				if (RE_BR_NEW.test(part) && !RE_BR_LIST.test(part)) {
					return 'git-branch-create';
				}
			}
		}
	}
	// gh api mutations (checked per command segment)
	for (const c of both) {
		if (!c.includes('gh')) continue;
		for (const part of c.split(/[;&|(`{]/)) {
			if (!RE_GH_API.test(part)) continue;
			if (/(?:^| )(?:-[fF]|--field|--raw-field|--input)(?:[ =]|$)/.test(part)) return 'gh-api-write';
			const stripped = part.replace(/(?:^| )(?:-X|--method)[ =]*GET(?= |$)/gi, ' ');
			if (/(?:^| )(?:-X|--method)[ =]*[A-Za-z]/.test(stripped)) return 'gh-api-write';
		}
	}
	// git config writes (checked per command segment)
	for (const c of both) {
		if (!c.includes('config')) continue;
		for (const part of c.split(/[;&|(`{]/)) {
			if (RE_GIT_CONFIG.test(part) && !/ (?:--get|--get-all|--list|-l)(?: |$)/.test(part)) {
				return 'git-config-write';
			}
		}
	}
	// git -c / --config-env program execution
	for (const c of both) {
		if (c.includes('-c') || c.includes('-C') || c.includes('--config-env') || c.includes('--exec-path')) {
			const cleaned = c
				.replace(/ -c +['"]?core\.pager=(?:cat|less)['"]?(?: |$)/g, ' ')
				.replace(/ -C +[^ ]+/g, ' ');
			if (RE_GIT_EXEC.test(cleaned)) return 'git-config-exec';
		}
	}
	// Git env variables
	if (/[Gg][Ii][Tt]_|[Ee][Xx][Pp][Oo][Rr][Tt]|[Dd][Ee][Cc][Ll][Aa][Rr][Ee]|[Tt][Yy][Pp][Ee][Ss][Ee][Tt]|[Ll][Oo][Cc][Aa][Ll]/.test(cmd)) {
		const cleaned = cmd.replace(RE_PAGER_OK_1, '$1 $2').replace(RE_PAGER_OK_2, '$1 $2');
		if (RE_GIT_ENV.test(cleaned) || RE_GIT_EXPORT.test(cleaned) || RE_GIT_SET_A.test(cleaned)) {
			return 'git-config-env';
		}
	}
	{
		const cleaned = cmd.replace(RE_PS_PAGER_OK, ';');
		if (RE_PS_GIT_ENV.test(cleaned)) return 'git-config-env';
	}
	// IC-216: Inline interpreter evals denied by default unless explicitly on the safe read-only allowlist
	const hasInterp = both.some((c) => INTERP_RE.test(c));
	if (hasInterp && !isSafeInlineInterpreter(cmd)) {
		return 'interpreter-write';
	}
	// Running script files via interpreter (checked per command segment)
	for (const c of both) {
		for (const part of c.split(/[;&|(`{]/)) {
			if (RE_SCRIPT_RUN.test(part) && !INTERP_RE.test(part) && !SYNOK_RE.test(part)) {
				return 'script-run';
			}
		}
	}
	// Running module / stdin / file via interpreter (checked per command segment)
	for (const c of both) {
		for (const part of c.split(/[;&|(`{]/)) {
			if (RE_INTERP_RUN.test(part) && !INTERP_RE.test(part) && !SYNOK_RE.test(part)) {
				return 'interpreter-run';
			}
		}
	}
	// Running shell script file or stdin (checked per command segment)
	for (const c of both) {
		for (const part of c.split(/[;&|(`{]/)) {
			if (RE_SHELL_SCRIPT.test(part) && !RE_SHELL_OK.test(part)) {
				return 'shell-script';
			}
		}
	}
	// Running file directly (./x, ../x, .\x, .sh/.ps1/.bat/.cmd, . / source)
	if (both.some((c) => RE_DIRECT.test(c))) {
		return 'direct-run';
	}
	// Redirect checks
	if (cmd.includes('>')) {
		const isPs = tool === 'PowerShell';
		const nulRe = isPs
			? /&?[0-9]*>>?[ \t]*(?:\/dev\/null|&[0-9-]+|\$null(?:[ \t;|)}]|$))/g
			: /&?[0-9]*>>?[ \t]*(?:\/dev\/null|&[0-9-]+)/g;
		const rest = stripQuotedForRedirect(cmd, false, isPs).replace(nulRe, '');
		if (rest.includes('>')) return 'redirect';
		if (cmd.includes('$(') || (!isPs && cmd.includes('`'))) {
			const rest2 = stripQuotedForRedirect(cmd, true, isPs).replace(nulRe, '');
			if (rest2.includes('>')) return 'redirect-in-substitution';
		}
	}
	return null;
}

function findProjectDirWithMarker(startDir) {
	let cur = path.resolve(startDir || process.cwd());
	for (let i = 0; i < 20; i++) {
		if (fs.existsSync(path.join(cur, 'docs', 'improvement', '.audit-active'))) return cur;
		const parent = path.dirname(cur);
		if (parent === cur) break;
		cur = parent;
	}
	return null;
}

function evaluate(input, projDir, markerDisplayOverride, markerFsOverride, fsProjOverride) {
	const baseDir = projDir || process.cwd();
	const cleanBase = baseDir.replace(/[\\/]+$/, '');
	const sep = (!markerDisplayOverride && cleanBase.includes('\\') && !cleanBase.includes('/')) ? '\\' : '/';
	const marker = markerDisplayOverride || `${cleanBase}${sep}docs${sep}improvement${sep}.audit-active`;
	const fsMarker = markerFsOverride || path.join(toNativeFsPath(baseDir), 'docs', 'improvement', '.audit-active');
	const markerDir = path.dirname(fsMarker);
	const fsBaseDir = fsProjOverride || (markerFsOverride ? path.resolve(markerDir, '..', '..') : toNativeFsPath(baseDir));

	let stat;
	try {
		stat = fs.statSync(fsMarker);
	} catch {
		return { code: 0, stdout: '', stderr: '' };
	}

	// 4-hour staleness check
	const now = Date.now();
	if (now - stat.mtimeMs > STALE_MS) {
		const stalePath = path.join(markerDir, '.guard.stale');
		let alreadyNotified = false;
		try {
			alreadyNotified = fs.statSync(stalePath).mtimeMs > stat.mtimeMs;
		} catch {}
		if (!alreadyNotified) {
			try {
				let isSym = false;
				try { isSym = fs.lstatSync(stalePath).isSymbolicLink(); } catch {}
				if (!isSym) {
					const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | (fs.constants.O_NOFOLLOW || 0);
					const fd = fs.openSync(stalePath, flags, 0o600);
					fs.closeSync(fd);
				}
			} catch {}
			guardLog(markerDir, 'Bash', 'open-stale');
			return {
				code: 0,
				stdout: makeNotice(`improvement-cycle audit guard: ${marker} has had no hooked call for 4 hours, so the guard is OFF. If the audit is still running, re-create it with: touch '${marker}'`) + '\n',
				stderr: '',
			};
		}
		return { code: 0, stdout: '', stderr: '' };
	}
	try {
		const t = new Date();
		fs.utimesSync(fsMarker, t, t);
	} catch {}

	let tool = '';
	let filePath = '';
	let cmd = '';
	let parsed = false;
	let stdout = '';

	try {
		const j = JSON.parse(input);
		if (j && typeof j === 'object') {
			parsed = true;
			const ex = extractPayload(j);
			tool = ex.tool;
			filePath = ex.filePath;
			cmd = ex.cmd;
		}
	} catch {}

	// IC-192: detect file-tool payload BEFORE logging open-unparsed
	const looksLikeFileTool = !tool && /"(file_path|notebook_path|filePath|target_file)"\s*:/.test(input);
	if (looksLikeFileTool) {
		tool = 'file-tool';
		if (!filePath) {
			const m = /"(?:file_path|notebook_path|filePath|target_file)"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(input.replace(/\n/g, ' '));
			if (m) filePath = m[1];
		}
	}

	let loggedOpen = false;
	if (!parsed && !looksLikeFileTool) {
		stdout += makeNotice('improvement-cycle audit guard: could not parse the tool payload; checking the raw text instead.') + '\n';
		guardLog(markerDir, tool, 'open-unparsed');
		loggedOpen = true;
	}

	if (tool && READ_ONLY_TOOLS.has(tool.toLowerCase())) {
		return { code: 0, stdout, stderr: '' };
	}
	if (tool && tool !== 'Bash' && tool !== 'PowerShell') {
		const GUARD_CONTROL_FILES = new Set(['docs/improvement/.audit-active', 'docs/improvement/.guard.log', 'docs/improvement/.guard.stale']);
		const normBase = normPath(baseDir).replace(/\/$/, '');
		const normFsBase = normPath(fsBaseDir).replace(/\/$/, '');
		const normDisplayBase = normPath(marker.replace(/[\\/]docs[\\/]improvement[\\/]\.audit-active$/, '')).replace(/\/$/, '');
		const normP = normPath(filePath);
		let rel = normP;
		if (normBase && normP.startsWith(normBase + '/')) rel = normP.slice(normBase.length + 1);
		else if (normFsBase && normP.startsWith(normFsBase + '/')) rel = normP.slice(normFsBase.length + 1);
		else if (normDisplayBase && normP.startsWith(normDisplayBase + '/')) rel = normP.slice(normDisplayBase.length + 1);
		if (`/${rel}/`.includes('/../')) rel = '';
		if (/^docs\/improvement\/.+/.test(rel) && !GUARD_CONTROL_FILES.has(rel.toLowerCase())) {
			if (isInsideRealStateDir(fsBaseDir, rel)) {
				return { code: 0, stdout, stderr: '' };
			}
			guardLog(markerDir, tool, 'file-write-symlink');
			return {
				code: 2,
				stdout,
				stderr: `Blocked (rule: file-write-symlink): symlink under docs/improvement/ resolves outside the state directory. This block ends when the user answers the pick question (phase 3), or by itself after 4 hours without a hooked call. Do not remove the marker yourself to get past a block: ask the user. If the user asks you to end it, run: rm -f '${marker}' (in PowerShell: Remove-Item -Force '${marker}'; the user can also delete that file in a file manager)\n`,
			};
		}
		guardLog(markerDir, tool, 'file-write');
		return {
			code: 2,
			stdout,
			stderr: `Blocked (rule: file-write): the improvement audit is running, so changes outside docs/improvement/ are not allowed yet. This block ends when the user answers the pick question (phase 3), or by itself after 4 hours without a hooked call. Do not remove the marker yourself to get past a block: ask the user. If the user asks you to end it, run: rm -f '${marker}' (in PowerShell: Remove-Item -Force '${marker}'; the user can also delete that file in a file manager)\n`,
		};
	}

	// Raw fallback when JSON failed or command was missing
	let linesToCheck = [cmd];
	if (!cmd) {
		if (!loggedOpen) guardLog(markerDir, tool, 'open-raw');
		const flat = input.replace(/\n/g, ' ');
		const m = /"(?:command|cmd|CommandLine)"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(flat);
		const ex = m ? m[1].replace(/\\"/g, '"').replace(/\\n/g, ';') : '';
		linesToCheck = ex ? [input, ex] : [input];
	}

	let matchedRule = null;
	for (const line of linesToCheck) {
		matchedRule = checkCommand(tool, line, marker, fsMarker);
		if (matchedRule) break;
	}

	if (matchedRule) {
		const isGit = matchedRule.startsWith('git-') || /(?:^|[;&|(` ])git +/.test(linesToCheck.join('\n'));
		guardLog(markerDir, tool, isGit ? 'git-write' : 'bash-mutation');
		const unmark = tool === 'PowerShell' ? `Remove-Item -Force '${marker}'` : `rm -f '${marker}'`;
		return {
			code: 2,
			stdout,
			stderr: `Blocked (rule: ${matchedRule}): the improvement audit is running, so commands that change files are not allowed yet. This block ends when the user answers the pick question (phase 3), or by itself after 4 hours without a hooked call. Do not remove the marker yourself to get past a block: ask the user. If the user asks you to end it, run: ${unmark} (the user can also delete that file in a file manager)\n`,
		};
	}

	return { code: 0, stdout, stderr: '' };
}

function main() {
	if (process.argv.includes('--batch')) {
		// Batch test mode: read NDJSON lines {payload, projDir, marker, fsMarker} and emit NDJSON {code, stdout, stderr}.
		const raw = fs.readFileSync(0, 'utf8');
		const lines = raw.split(/\r?\n/).filter(Boolean);
		const out = [];
		for (const line of lines) {
			const req = JSON.parse(line);
			const effectiveProj = req.projDir
				|| (req.cwd ? (findProjectDirWithMarker(req.cwd) || req.cwd) : null)
				|| process.env.CLAUDE_PROJECT_DIR
				|| process.cwd();
			out.push(JSON.stringify(evaluate(
				req.payload,
				effectiveProj,
				req.marker || undefined,
				req.fsMarker || undefined,
				req.fsProjDir || undefined,
			)));
		}
		process.stdout.write(out.join('\n') + (out.length ? '\n' : ''));
		return;
	}

	const input = fs.readFileSync(0, 'utf8');
	const rawMarkerEnv = process.env.GUARD_MARKER || '';
	const markerEnv = rawMarkerEnv.startsWith('M:') ? rawMarkerEnv.slice(2) : (rawMarkerEnv || undefined);
	const resolvedProj = process.env.CLAUDE_PROJECT_DIR
		|| process.env.GUARD_PROJ_DIR
		|| findProjectDirWithMarker(process.cwd())
		|| process.cwd();
	const res = evaluate(
		input,
		resolvedProj,
		markerEnv,
		process.env.GUARD_FS_MARKER || undefined,
		process.env.GUARD_FS_PROJ_DIR || undefined,
	);
	if (res.stdout) process.stdout.write(res.stdout);
	if (res.stderr) process.stderr.write(res.stderr);
	process.exit(res.code);
}

main();
