#!/bin/sh
# Blocks mutating shell commands while the audit marker exists (phases 0-3).
# Guards against accidents and naive injected commands. Not a security boundary.
# Resolve project root: CLAUDE_PROJECT_DIR if set, else walk up from PWD to find docs/improvement/.audit-active (IC-210).
proj_dir="${CLAUDE_PROJECT_DIR:-}"
if [ -z "$proj_dir" ]; then
	d="$PWD"
	i=0
	while [ "$i" -lt 20 ]; do
		if [ -e "$d/docs/improvement/.audit-active" ]; then
			proj_dir="$d"
			break
		fi
		parent="${d%/*}"
		[ -z "$parent" ] && parent="/"
		[ "$parent" = "$d" ] && break
		d="$parent"
		i=$((i + 1))
	done
	proj_dir="${proj_dir:-$PWD}"
fi
marker="$proj_dir/docs/improvement/.audit-active"
[ -e "$marker" ] || exit 0
# Fast Node engine (Node 18+, zero deps): exec replaces sh in 1 process (faster than multi-fork sh fallback; IC-119).
if command -v node >/dev/null 2>&1; then
	case $0 in
		*/*) here=${0%/*}; [ -n "$here" ] || here=/ ;;
		*) here=. ;;
	esac
	if [ -f "$here/audit-guard.mjs" ]; then
		fs_marker=$marker
		fs_proj_dir=$proj_dir
		case $marker in
			[A-Za-z]:/* | [A-Za-z]:\\*) ;;
			*)
				if command -v cygpath >/dev/null 2>&1; then
					fs_marker=$(cygpath -m "$marker" 2>/dev/null || printf '%s' "$marker")
					case $fs_marker in
						*/docs/improvement/.audit-active) fs_proj_dir=${fs_marker%/docs/improvement/.audit-active} ;;
					esac
				fi
				;;
		esac
		GUARD_PROJ_DIR="$proj_dir" GUARD_FS_PROJ_DIR="$fs_proj_dir" GUARD_MARKER="M:$marker" GUARD_FS_MARKER="$fs_marker" exec node "$here/audit-guard.mjs"
	fi
fi
# Most hook payloads are one unterminated JSON line. Keep any remaining lines for pretty-printed input.
if IFS= read -r input; then
	remaining=$(cat)
	[ -z "$remaining" ] || input="$input
$remaining"
fi
# One line per denial in the guard log next to the marker: date, tool, reason class. Never the command or path.
guard_log() {
	[ -L "${marker%/*}/.guard.log" ] && return 0
	tclean=${tool:-Bash}
	case $tclean in *[!A-Za-z0-9_-]*) tclean=$(printf '%s' "$tclean" | tr -cd 'A-Za-z0-9_-') ;; esac
	# Git Bash can format UTC without starting date for every denial. Other shells keep the POSIX path.
	# shellcheck disable=SC3045
	if [ -z "${BASH_VERSION:-}" ] || ! TZ=UTC0 printf -v stamp '%(%Y-%m-%d %H:%M)T' -1 2>/dev/null; then
		stamp=$(date -u '+%Y-%m-%d %H:%M' 2>/dev/null || echo unknown-date)
	fi
	{ printf '%s %s %s\n' "$stamp" "$tclean" "$1" >>"${marker%/*}/.guard.log"; } 2>/dev/null
	return 0
}
# Exit-0 notices go to stdout as JSON {"systemMessage": ...} so the harness shows them to the user.
notice() {
	printf '{"systemMessage":"%s"}\n' "$(printf '%s' "$1" | tr -d '\000-\037' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')"
}
# Every hooked call refreshes the marker mtime, so 4 hours means 4 hours without a hooked call: an older marker is a leftover of an interrupted cycle, so ignore it but say so.
if [ -n "$(find "$marker" -mmin +240 2>/dev/null)" ]; then
	# Once per marker: a sentinel newer than the marker means the notice was already shown.
	if [ -z "$(find "${marker%/*}/.guard.stale" -newer "$marker" 2>/dev/null)" ]; then
		notice "improvement-cycle audit guard: $marker has had no hooked call for 4 hours, so the guard is OFF. If the audit is still running, re-create it with: touch '$marker'"
		[ -L "${marker%/*}/.guard.stale" ] || { : >"${marker%/*}/.guard.stale"; } 2>/dev/null
		guard_log open-stale
	fi
	exit 0
fi
touch "$marker" 2>/dev/null

tool=""
path=""
cmd=""
nl='
'
flat=$input
case $input in *"$nl"*) flat=$(printf '%s' "$input" | tr '\n' ' ') ;; esac
# No-node fallback: decode JSON \u0020-\u007f escapes. Avoid two subshells per byte on Git Bash.
jdec() {
	s=$1
	out=""
	i=0
	while [ "$i" -lt 64 ]; do
		case $s in
			*'\u00'[2-7][0-9A-Fa-f]*)
				pre=${s%%'\u00'[2-7][0-9A-Fa-f]*}
				rest=${s#"$pre"'\u00'}
				h=${rest%"${rest#??}"}
				s=${rest#??}
				# shellcheck disable=SC3045
				if [ -z "${BASH_VERSION:-}" ] || ! printf -v c '%b' "\\x$h" 2>/dev/null; then
					c=$(printf '%b' "\\0$(printf '%03o' "0x$h")")
				fi
				out="$out$pre$c"
				i=$((i + 1))
				;;
			*) break ;;
		esac
	done
	out="$out$s"
	# Escapes left after the pass limit: fail closed.
	case $out in *'\u00'[2-7]*) out='/../ >' ;; esac
	printf '%s\n' "$out"
}
if command -v node >/dev/null 2>&1; then
	info=$(printf '%s' "$input" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s),t=j.tool_input||{},f=v=>typeof v==="string"?v:"";const o=f(j.tool_name).replace(/\n/g," ")+"\n"+(typeof t.file_path==="string"?t.file_path:f(t.notebook_path)).replace(/\n/g," ")+"\n"+f(t.command).replace(/\n/g,";");process.stdout.write(o)}catch(e){}})' 2>/dev/null)
	{
		IFS= read -r tool
		IFS= read -r path
		IFS= read -r cmd
	} <<EOT
$info
EOT
else
	case $flat in
		*'"tool_name"'*) tool=$(printf '%s\n' "$flat" | sed -n -E 's/.*"tool_name"[[:space:]]*:[[:space:]]*"([^"]*)".*/\1/p') ;;
	esac
	case $flat in
		*'"file_path"'* | *'"notebook_path"'*) path=$(printf '%s\n' "$flat" | sed -n -E 's/.*"(file_path|notebook_path)"[[:space:]]*:[[:space:]]*"(([^"\\]|[\\].)*)".*/\2/p') ;;
	esac
	case $tool in *'\u00'*) tool=$(jdec "$tool") ;; esac
	case $path in *'\u00'*) path=$(jdec "$path") ;; esac
fi
if [ -z "$tool" ]; then
	case $flat in
		*'"file_path"'* | *'"notebook_path"'*)
			if printf '%s' "$input" | grep -Eq '"(file_path|notebook_path)"[[:space:]]*:'; then
				tool=file-tool
			fi
			;;
	esac
fi
if [ -z "$tool" ] && [ -z "$cmd" ] && command -v node >/dev/null 2>&1; then
	notice "improvement-cycle audit guard: could not parse the tool payload; checking the raw text instead."
	guard_log open-unparsed; logged_open=1
fi
case "$tool" in
	"" | Bash | PowerShell) tool_low="" ;;
	*) tool_low=$(printf '%s' "$tool" | tr 'A-Z' 'a-z') ;;
esac
case "$tool_low" in
	read|grep|glob|ls|view|webfetch|websearch|toolsearch|taskoutput|todoread|listmcpresourcestool|readmcpresourcetool|askuserquestion|read_file|search_web|grep_search|list_directory|read_many_files|google_web_search|web_fetch|ask_user|request_user_input|ask_question|askquestions) exit 0 ;;
	shell|run_shell_command|exec_command|terminal|run_command|beforeshellexecution|shell_command|execute|run_commands) tool=Bash ;;
	powershell|pwsh) tool=PowerShell ;;
esac
if [ -n "$tool" ] && [ "$tool" != Bash ] && [ "$tool" != PowerShell ]; then
	# Windows paths: backslashes become /, and a leading X:/ becomes /x/ (the Git Bash form).
	norm() {
		n=$1
		case $n in *\\*|*//*) n=$(printf '%s\n' "$n" | sed -E 's#\\#/#g; s#//+#/#g') ;; esac
		case $n in
			[A-Za-z]:/*)
				d=$(printf '%s' "${n%%:*}" | tr 'A-Z' 'a-z')
				n="/$d/${n#?:/}" ;;
		esac
	}
	norm "$proj_dir"; base=$n
	norm "$path"; path=$n
	p=${path#"$base/"}
	case "/$p/" in */../*) p="" ;; esac
	case "$(printf '%s' "$p" | tr 'A-Z' 'a-z')" in
		docs/improvement/.audit-active|docs/improvement/.guard.log|docs/improvement/.guard.stale) p="" ;;
	esac
	# POSIX shell fallback: reject symlinks at every component below the project state root.
	state_path_has_symlink() {
		sstate="$base/docs/improvement"
		[ -L "$base/docs" ] && return 0
		[ -L "$sstate" ] && return 0
		srel=${p#docs/improvement/}
		scur="$sstate"
		while [ -n "$srel" ]; do
			case $srel in
				*/*) spart=${srel%%/*}; srel=${srel#*/} ;;
				*) spart=$srel; srel="" ;;
			esac
			[ -n "$spart" ] || return 0
			scur="$scur/$spart"
			[ -L "$scur" ] && return 0
			if [ -n "$srel" ] && [ -e "$scur" ] && [ ! -d "$scur" ]; then return 0; fi
		done
		return 1
	}
	case "$p" in
		docs/improvement/?*)
			if state_path_has_symlink; then
				guard_log file-write-symlink
				printf '%s\n' "Blocked (rule: file-write-symlink): symlink under docs/improvement/ resolves outside the state directory. This block ends when the user answers the pick question (phase 3), or by itself after 4 hours without a hooked call. Do not remove the marker yourself to get past a block: ask the user. If the user asks you to end it, run: rm -f '$marker' (in PowerShell: Remove-Item -Force '$marker'; the user can also delete that file in a file manager)" >&2
				exit 2
			fi
			exit 0 ;;
	esac
	guard_log file-write
	printf '%s\n' "Blocked (rule: file-write): the improvement audit is running, so changes outside docs/improvement/ are not allowed yet. This block ends when the user answers the pick question (phase 3), or by itself after 4 hours without a hooked call. Do not remove the marker yourself to get past a block: ask the user. If the user asks you to end it, run: rm -f '$marker' (in PowerShell: Remove-Item -Force '$marker'; the user can also delete that file in a file manager)" >&2
	exit 2
fi

extract_json_cmd() {
	ex=""
	case $flat in
		*'"command"'*)
			ex=$(sed -n -E -e 's/.*"command"[[:space:]]*:[[:space:]]*"(([^"\\]|[\\].)*)".*/\1/' \
				-e 't found' -e 'b' -e ':found' -e 's/\\"/"/g' -e 's/\\n/;/g' -e 'p' <<EOF
$flat
EOF
			) ;;
	esac
}

if [ -z "$cmd" ] && ! command -v node >/dev/null 2>&1; then
	extract_json_cmd
	cmd=$ex
	case $cmd in *'\u00'*) cmd=$(jdec "$cmd") ;; esac
fi
if [ -z "$cmd" ]; then
	[ -n "${logged_open:-}" ] || guard_log open-raw
	# Unparsed payload (for example a bare \x that is not valid JSON): also check the command text on its own line, so command-position rules see it.
	extract_json_cmd
	cmd=$input
	[ -z "$ex" ] || cmd="$input
$ex"
fi

# Allow only the exact marker removal.
[ "$cmd" = "rm -f docs/improvement/.audit-active" ] && exit 0
[ "$cmd" = "rm -f $marker" ] && exit 0
[ "$cmd" = "rm -f \"$marker\"" ] && exit 0
[ "$cmd" = "rm -f '$marker'" ] && exit 0
[ "$tool" = PowerShell ] && [ "$cmd" = "Remove-Item -Force docs/improvement/.audit-active" ] && exit 0
[ "$tool" = PowerShell ] && [ "$cmd" = "Remove-Item -Force '$marker'" ] && exit 0
[ "$tool" = PowerShell ] && [ "$cmd" = "Remove-Item -Force \"$marker\"" ] && exit 0

rule=""
# The shell drops quotes inside a command name ("rm", 'cp', r''m): command-position checks also read this copy without quotes.
cmdu=$cmd
case $cmd in *\"* | *\'*) cmdu=$(printf '%s\n' "$cmd" | sed -E -e 's/\\\\/B/g' -e 's/\\"/E/g' -e ':a' -e "s/^(([^\"']|\"[^\"]*\"|'[^']*')*)\"([^\"']*)'/\1\"\3/" -e 'ta' -e ':b' -e "s/^(([^\"']|\"[^\"]*\"|'[^']*')*(\"[^\"]*|'[^']*))[ ;&|()<>{}\`]/\1_/" -e 'tb' | tr -d "\"'") ;; esac
cmdboth=$cmd
[ "$cmdu" = "$cmd" ] || cmdboth="$cmd
$cmdu"
k=" $cmd $cmdu "
if [ "$tool" != PowerShell ]; then
	case $cmdu in
		*\\*)
			bsunesc=$(printf '%s\n' "$cmdu" | sed -E 's/\\([A-Za-z0-9_.-])/\1/g')
			[ "$bsunesc" = "$cmdu" ] || { cmdboth="$cmdboth
$bsunesc"; k="$k$bsunesc "; }
			;;
	esac
fi
# Speed: a check below runs grep only when its key word occurs in the command (shell case, no subprocess).
has() { case $k in *"$1"*) return 0 ;; esac; return 1; }
kint=0
case $k in *node* | *python* | *pypy* | *perl* | *ruby* | *php* | *deno* | *bun*) kint=1 ;; esac
deny_by() { deny=1; [ -n "$rule" ] || rule=$1; }
deny=0
# PowerShell tool: a minimal denylist of mutating cmdlets, .NET file calls and cmd/pwsh.
pathpre='(\\\+|([A-Za-z]:)?[^ ;&|()`{}]*[/\\])?'
psc='(^|[;&|({])[[:space:]]*(&[[:space:]]*)?'"$pathpre"'(Set-Content|Add-Content|Out-File|Tee-Object|New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content|Clear-Item|Set-Item|Set-ItemProperty|New-ItemProperty|Remove-ItemProperty|Export-[A-Za-z]+|Expand-Archive|Compress-Archive|Invoke-WebRequest|Invoke-RestMethod|Invoke-Expression|Invoke-Item|Invoke-Command|Start-Process|Start-BitsTransfer|Install-Module|Install-Package|Install-Script|Add-Type|Set-Acl|Unblock-File|Start-Job|Start-ThreadJob|Save-Module|Update-Module|Uninstall-Module|Install-PSResource|ni|ri|rni|mi|move|cpi|copy|cp|mv|rm|del|erase|rd|rmdir|ren|md|mkdir|iex|iwr|irm|icm|saps|start|sc|ac|ii|tee|cmd|powershell|pwsh|clc|cli|clp|si|sp|rp|epcsv|sal|nal|sajb)(\.exe)?([[:space:];&|)(}]|$)'
psn='\[(System\.)?IO\.[A-Za-z]+\]::|StreamWriter|FileStream|WebClient|SetEnvironmentVariable|\[(System\.)?Diagnostics\.Process\]::|ProcessStartInfo|HttpClient|WebRequest|TcpClient|Net\.Dns|FileInfo|DirectoryInfo'
if [ "$tool" = PowerShell ]; then
	case $cmd in
		*'`'*)
			psunbt=$(printf '%s\n' "$cmdboth" | sed -E 's/`([A-Za-z0-9_.-])/\1/g')
			[ "$psunbt" = "$cmdboth" ] || { cmdboth="$cmdboth
$psunbt"; k="$k$psunbt "; }
			;;
	esac
fi
if [ "$tool" = PowerShell ] && printf '%s\n' "$cmdboth" | grep -Eiq -e "$psc" -e "$psn"; then deny_by powershell-write; fi
# Interpreter names, also versioned (python3.12, perl5.36) and alternate builds (nodejs, pypy3).
inam='(node|nodejs|python[0-9.]*|pypy[0-9.]*|perl[0-9.]*|ruby[0-9.]*|php[0-9.]*|deno|bun)(\.exe)?'
pre='(([A-Za-z_][A-Za-z0-9_]*=[^ ;&|]*|command( +-p)?|builtin|(sudo|doas|env|nohup|time|exec|xargs|nice|timeout|setsid|stdbuf|ionice|chrt|taskset)( +(-[nugskcCILdEPJ] +[^ ;&|-][^ ;&|]*|-[^ ;&|]+|[0-9][^ ;&|]*))*) +)*'
kw='((then|do|else|elif|if|while|until|!)[[:space:]]+)*'
cmdpos='(^|[;&|(`{])[[:space:]]*'"$kw$pre$pathpre"
# Syntax-only runs that never execute the file (anchored to command position).
synok="^[[:space:]]*$kw$pre$pathpre"'((node|nodejs)(\.exe)? +(--check|-c)|(python|pypy)[0-9.]*(\.exe)? +-m +py_compile|perl[0-9.]*(\.exe)? +-c|ruby[0-9.]*(\.exe)? +-c|php[0-9.]*(\.exe)? +-l)( |$)'
interp="$cmdpos$inam"'( +-[^ ]+)* +(-[a-zA-Z]*[ecErp]|--eval|--print|--require|--import|--experimental-loader|--test)([ ='\''"]|$)'
gitopt="${cmdpos}"'git(\.exe)?( +-[pP]| +-C[^ ;&|]+| +-[Cc] +[^ ;&|]+| +--(git-dir|work-tree|namespace|super-prefix|config-env|exec-path) +[^ ;&|]+| +--[a-z-]+(=[^ ;&|]+)?)* +'
if has find && { has -exec || has -ok; } && printf '%s\n' "$cmdboth" | grep -Eq "${cmdpos}find( |\$)"; then
	fexec=$(printf '%s\n' "$cmdboth" | grep -E "${cmdpos}find( |\$)" | sed -E 's/[[:space:]]-(exec|execdir|ok|okdir)[[:space:]]+/\
FEXEC:/g' | sed -n -E 's/^FEXEC://p' | sed -E -e 's/[[:space:]]+(\\;|[+])([[:space:]]|$).*//' -e 's/[[:space:]]*(;|&&|\|\|).*//')
	[ -z "$fexec" ] || cmdboth="$cmdboth
$fexec"
fi
if grep -Eq \
	-e "${cmdpos}(rm|mv|cp|chmod|chown|truncate|dd|tee) " \
	-e "${cmdpos}(rmdir|unlink|ln|install|touch|mkdir|ed|ex|shred|split|scp|ssh|sponge|rename)( |\$)" \
	-e "${cmdpos}openssl( [^;&|]*)? -(out|keyout)( |\$)" \
	-e "${cmdpos}sed( +[^;&|]*)? +(-[a-zA-Z]*i[^ ;&|]*|--in-place(=[^ ;&|]*)?)( |\$)" \
	-e "${cmdpos}env( +[^;&|]*)? +(-S|--split-string)([ ='\" ]|\$)" \
	-e "${cmdpos}perl[^;&|]* -[a-zA-Z]*i" \
	-e "${cmdpos}(npm|pnpm|yarn|bun) +(install|i|add|ci|update|remove|uninstall)( |\$)" \
	-e "${cmdpos}npm +audit +fix( |\$)" \
	-e "${cmdpos}pip3? +install( |\$)" \
	-e "${cmdpos}(cargo|go) +(install|add|get)( |\$)" \
	-e "${cmdpos}(gem|composer|brew|apt|apt-get) +(install|require)( |\$)" \
	-e "${gitopt}(commit|push|reset|checkout|switch|rebase|merge|stash|clean|apply|am|cherry-pick|revert|tag|rm|mv|restore|add|update-ref|worktree|pull|fetch|gc|init|submodule|symbolic-ref|prune|filter-branch|clone|checkout-index|maintenance|read-tree|repack|pack-refs|fast-import|send-email)( |\$)" \
	-e "${gitopt}branch( +[^;&|]*)? +(-[dDmMcCfu]|--delete|--move|--copy|--set-upstream-to|--force|--unset-upstream|--edit-description)( |=|\$)" \
	-e "${gitopt}remote +(add|remove|rm|rename|set-url|set-head|set-branches|prune|update)( |\$)" \
	-e "${gitopt}(update-index|bundle +create|notes( +--ref[= ][^ ]+)? +(add|append|copy|edit|merge|remove|prune)|reflog +(expire|delete)|sparse-checkout +(init|set|add|reapply|disable)|bisect +(start|bad|good|new|old|skip|reset|replay|run)|replace +([^-;&| ][^ ;&|]*|-[dgef]|--(delete|edit|graft|force|convert-graft-file)))( |\$)" \
	-e "${gitopt}archive( +[^;&|]*)? +(-o[^ ;&|]*|--output)( |=|\$)" \
	-e "${gitopt}hash-object( +[^;&|]*)? +-w( |\$)" \
	-e "${gitopt}grep( +[^;&|]*)? +(-[a-zA-Z]*O[^ ;&|]*|--open-files-in-pager(=[^ ;&|]*)?)( |\$)" \
	-e "${cmdpos}(sh|bash|zsh|dash|ksh) +-[a-z]*c( |\$)" \
	-e "${cmdpos}(make|gmake|npx|bunx|uvx)( |\$)" \
	-e "${cmdpos}(npm|pnpm|yarn|bun) +(run|run-script|test|t|exec|x|dlx|start)( |\$)" \
	-e "${cmdpos}uv +(run|tool +(run|install|upgrade|uninstall)|pip +(install|uninstall|sync)|add|remove|sync|init|venv|lock)( |\$)" \
	-e "${cmdpos}pipx +(run|install|inject|upgrade|reinstall|uninstall)( |\$)" \
	-e "${gitopt}(diff|log|show|format-patch)( +[^;&|]*)? +--output(=| |\$)" \
	-e '\|[[:space:]]*'"$pre"'(/[^ ;&|]*/)?(sh|bash|zsh|dash|ksh)( |$|;|&|\|)' \
	-e '\|[[:space:]]*'"$pre"'(/[^ ;&|]*/)?'"$inam"'( *$| +-( |$)| +[^ -])' \
	-e "${cmdpos}eval " \
	-e "${cmdpos}curl[^;&|]* (-[a-zA-Z]*[oODc]|--(output|remote-name|remote-name-all|output-dir|dump-header|cookie-jar|trace|trace-ascii|stderr|libcurl|etag-save|hsts|alt-svc|ssl-sessions)([ =]|$))" \
	-e "${cmdpos}wget " \
	-e "${cmdpos}find[^;&|]* -(delete|fprint|fprintf|fls)( |\$)" \
	-e "${cmdpos}(awk|gawk|mawk|nawk) .*((print|printf)[^;&|>]*>>? *([^ &/]|/[^d])|system\\(|-i +inplace)" \
	-e "${cmdpos}sed .*(/[gpIiM0-9]*[wWe]( |'|"'"'"'|\$)|['"'"'" ;{}]([0-9,$]+)?[wW] +[^ '"'"'"]|--in-place)" \
	-e "${cmdpos}sort( .*)? (-[a-zA-Z]*o|--output)" \
	-e "${cmdpos}tar +(-?[a-zA-Z]*[xc][a-zA-Z]*|[^;&|]* +-[a-zA-Z]*[xc][a-zA-Z]*)( |\$)" \
	-e "${cmdpos}tar .*--(extract|get|create)" \
	-e '(^|[ :])migrate([ :]|$)' \
	-e "${cmdpos}(patch|rsync|unzip|zip|gzip|gunzip|docker|kubectl)( |\$)" \
	-e "${cmdpos}gh +(pr +(create|merge|close|edit|comment|review|reopen|ready)|release|repo +(create|delete|edit|fork|rename|archive)|issue +(create|close|edit|comment|reopen|delete|transfer))( |\$)" \
	-e "${cmdpos}yarn *(\$|[;&|)])" \
	-e "${cmdpos}curl[^;&|]* (-[a-zA-Z]*[XdTF]|--(request|data[a-z-]*|form[a-z-]*|upload-file|json)([ =]|$))" <<EOF
$cmdboth
EOF
then
	if has git && printf '%s\n' "$cmdboth" | grep -Eq "${cmdpos}git(\.exe)? +"; then deny_by git-write
	elif printf '%s\n' "$cmdboth" | grep -Eq "${cmdpos}(npm|pnpm|yarn|bun|npx|bunx|uvx|uv|pip3?|pipx|cargo|go|gem|composer|brew|apt|apt-get|make|gmake)( |\$)"; then deny_by package-or-build
	else deny_by write-command; fi
fi
if [ "$deny" -eq 0 ] && [ "$cmdu" != "$cmd" ] && printf '%s\n' "$cmdu" | grep -Eq "${cmdpos}(rm|mv|cp|chmod|chown|truncate|dd|tee|rmdir|unlink|ln|install|touch|mkdir|ed|ex|shred|split|scp|ssh|sponge|rename|make|gmake|npx|bunx|uvx|patch|rsync|unzip|zip|gzip|gunzip|docker|kubectl|eval|wget)( |\$)"; then deny_by write-command; fi
# Shell wrappers and other runtimes at command position run arbitrary code.
if [ "$deny" -eq 0 ]; then
	case $k in
		*[cC][mM][dD]*|*[pP][oO][wW][eE][rR]*|*[pP][wW][sS][hH]*|*[lL][uU][aA]*|*[rR][sS][cC][rR][iI][pP][tT]*|*[jJ][aA][vV][aA]*|*[oO][sS][aA][sS][cC]*|*[wW][sS][cC][rR][iI][pP][tT]*|*[cC][sS][cC][rR][iI][pP][tT]*|*[gG][oO]*|*[cC][aA][rR][gG][oO]*|*[dD][oO][tT][nN][eE][tT]*)
			if printf '%s\n' "$cmdboth" | grep -Eiq -e "${cmdpos}(cmd|powershell|pwsh|lua|rscript|java|osascript|wscript|cscript)(\.exe)?([ <]|\$)" -e "${cmdpos}(go|cargo|dotnet)(\.exe)? +(run|test|generate|build|bench)([ <]|\$)"; then
				deny_by shell-wrapper
			fi
			;;
	esac
fi
# Network exfiltration tools (nc, ncat, socat, dig, nslookup, etc.) and non-header/dynamic curl.
if [ "$deny" -eq 0 ]; then
	case $k in
		*[nN][cC]*|*[nN][eE][tT][cC][aA][tT]*|*[sS][oO][cC][aA][tT]*|*[dD][iI][gG]*|*[nN][sS][lL][oO][oO][kK][uU][pP]*|*[hH][oO][sS][tT]*|*[tT][eE][lL][nN][eE][tT]*|*[fF][tT][pP]*)
			if printf '%s\n' "$cmdboth" | grep -Eiq "${cmdpos}(nc|ncat|netcat|socat|dig|nslookup|host|telnet|ftp|sftp|tftp)(\.exe)?( |\$)"; then
				deny_by network-exfil
			fi
			;;
	esac
fi
if [ "$deny" -eq 0 ] && has curl && printf '%s\n' "$cmdboth" | grep -Eiq "${cmdpos}curl(\.exe)?( |\$)"; then
	curlparts=$(printf '%s\n' "$cmdboth" | tr ';&|' '\n\n\n' | grep -Ei "${cmdpos}curl(\.exe)?( |\$)")
	if printf '%s\n' "$curlparts" | grep -Evq '(^| )(-[a-zA-Z]*I[a-zA-Z]*|--head)( |$)' \
		|| printf '%s\n' "$curlparts" | grep -Eq '[?$`]' \
		|| printf '%s\n' "$curlparts" | grep -Eq ' (-[a-zA-Z]*[oOXdTFbHuADcKe]|--(output|remote-name|remote-name-all|output-dir|request|data[a-z-]*|form[a-z-]*|upload-file|json|url|url-query|header|proxy-header|cookie|user|user-agent|referer|dump-header|cookie-jar|config|trace|trace-ascii|stderr|next|libcurl|etag-save|hsts|alt-svc|ssl-sessions)([ =]|$))'; then
		deny_by network-exfil
	fi
fi
# git format-patch writes patch files unless it runs with --stdout (checked per command part).
if [ "$deny" -eq 0 ] && has format-patch && printf '%s\n' "$cmdboth" | tr ';&|' '\n\n\n' | grep -E "${gitopt}format-patch( |\$)" | grep -Ev ' --stdout( |$)' | grep -q .; then
	deny_by git-format-patch
fi
# git branch NAME creates a branch unless a list-mode option is present (checked per command part).
brnew="${gitopt}branch( +-[^ ;&|]+)* +[^- ;&|<>][^ ;&|<>]*( |\$)"
brlist="${gitopt}branch( +[^;&|]*)? +(-a|-r|-l|-v|-vv|--all|--remotes|--list|--verbose|--contains|--no-contains|--merged|--no-merged|--points-at|--format|--sort)( |=|\$)"
if [ "$deny" -eq 0 ] && has branch && printf '%s\n' "$cmdboth" | tr ';&|' '\n\n\n' | grep -E "$brnew" | grep -Ev "$brlist" | grep -q .; then
	deny_by git-branch-create
fi
# gh api mutates with -f/-F/--field/--raw-field/--input or any -X/--method other than GET (checked per command part).
if [ "$deny" -eq 0 ] && has gh && printf '%s\n' "$cmdboth" | grep -Eq "${cmdpos}gh +api( |\$)"; then
	ghparts=$(printf '%s\n' "$cmdboth" | tr ';&|(`{' '\n\n\n\n\n\n' | grep -E "${cmdpos}gh +api( |\$)")
	if printf '%s\n' "$ghparts" | grep -Eq ' (-[fF]|--field|--raw-field|--input)([ =]|$)'; then
		deny_by gh-api-write
	elif printf '%s\n' "$ghparts" | sed -E 's/ (-X|--method)[ =]*[Gg][Ee][Tt]( |$)/ /g' | grep -Eiq ' (-X|--method)[ =]*[A-Za-z]'; then
		deny_by gh-api-write
	fi
fi
# git config mutates unless it only reads (--get, --get-all, --list, -l) (checked per command part).
if [ "$deny" -eq 0 ] && has config && printf '%s\n' "$cmdboth" | tr ';&|(`{' '\n\n\n\n\n\n' | grep -E "${gitopt}config( |\$)" | grep -Ev ' (--get|--get-all|--list|-l)( |$)' | grep -q .; then
	deny_by git-config-write
fi
# git -c / --config-env with a key whose value runs a program (alias, fsmonitor, pager, editor, hooks, helpers).
gitexec="${gitopt}(--exec-path(=[^ ;&|]+| +[^ ;&|]+)|(-c +|--config-env[= ])['\"]?(alias\\.|core\\.(fsmonitor|pager|editor|sshcommand|hookspath|askpass|gitproxy)|pager\\.|sequence\\.editor|diff\\.external|(diff|merge)\\.[^ =]+\\.(command|textconv|driver)|filter\\.[^ =]+\\.(clean|smudge|process)|credential\\.|gpg\\.|include(if)?\\.|uploadpack\\.))"
if [ "$deny" -eq 0 ] && { has -c || has -C || has --config-env || has --exec-path; } && printf '%s\n' "$cmdboth" | sed -E -e "s/ -c +['\"]?core\\.pager=(cat|less)['\"]?( |\$)/ /g" -e 's/ -C +[^ ]+/ /g' | grep -Eiq "$gitexec"; then
	deny_by git-config-exec
fi
# Git also reads config, programs and paths from the environment, which bypasses the -c check above.
gitnames='GIT_(CONFIG_(PARAMETERS|COUNT|KEY_[0-9]+|GLOBAL|SYSTEM)|EXTERNAL_DIFF|EXEC_PATH|SSH|SSH_COMMAND|ASKPASS|PROXY_COMMAND|EDITOR|SEQUENCE_EDITOR|INDEX_FILE|PAGER)'
gitenv='(^|[;&|(`{!])[[:space:]]*'"$kw$pre"'((export|declare|typeset|readonly|local)( +-[a-zA-Z]+)*( +[^ ;&|]+)* +["'"'"']?)?'"$gitnames"'\+?='
# A listed name exported without =, or an export whose name comes from a variable.
gitexport='(^|[;&|(`{!])[[:space:]]*'"$kw"'(export|(declare|typeset|local) +-[a-zA-Z]*x[a-zA-Z]*)( +[^ ;&|]+)* +(["'"'"']?'"$gitnames"'([ ;&|)]|$)|["'"'"']?\$)'
# GIT_PAGER set to empty, cat, less or more only pages output: drop those before checking.
pagerok="s/(^|[^A-Za-z0-9_:])[Gg][Ii][Tt]_[Pp][Aa][Gg][Ee][Rr][[:space:]]*=[[:space:]]*(''|\"\"|(cat|less|more)|'(cat|less|more)( +-[A-Za-z]+)*'|\"(cat|less|more)( +-[A-Za-z]+)*\")([[:space:];&|)}]|\$)/\1 \8/g;s/(^|[^A-Za-z0-9_:])[Gg][Ii][Tt]_[Pp][Aa][Gg][Ee][Rr]=([[:space:];&|)}]|\$)/\1 \2/g"
# -i: Git for Windows reads environment variable names in any case.
kenv=0
case $k in *[Gg][Ii][Tt]_* | *[Ee][Xx][Pp][Oo][Rr][Tt]* | *[Dd][Ee][Cc][Ll][Aa][Rr][Ee]* | *[Tt][Yy][Pp][Ee][Ss][Ee][Tt]* | *[Ll][Oo][Cc][Aa][Ll]*) kenv=1 ;; esac
if [ "$deny" -eq 0 ] && [ "$kenv" = 1 ] && printf '%s\n' "$cmd" | sed -E "$pagerok" | grep -Eiq -e "$gitenv" -e "$gitexport" -e '(^|[;&|(`{!])[[:space:]]*'"$kw"'set +(-[a-zA-Z]*a[a-zA-Z]*|-o +allexport)([ ;&|]|$).*'"$gitnames"; then deny_by git-config-env; fi
# PowerShell: drop only a complete $env:GIT_PAGER assignment of one allowed literal (an expression such as '' + 'x' stays).
pspagerok="s/\\\$\\{?env:[Gg][Ii][Tt]_[Pp][Aa][Gg][Ee][Rr]\\}?[[:space:]]*=[[:space:]]*('(cat|less|more)?'|\"(cat|less|more)?\")[[:space:]]*(;|\$)/;/g"
if [ "$deny" -eq 0 ] && [ "$tool" = PowerShell ] && printf '%s\n' "$cmd" | sed -E "$pspagerok" | grep -Eiq '\$\{?env:'"$gitnames"'\}?[[:space:]]*='; then deny_by git-config-env; fi
# Inline interpreter evals are denied by default unless on the narrow read-only allowlist (JSON/YAML parse, simple print, read-only perl open).
safe_inline='^(python|pypy)[0-9.]* +-c +("import (json|yaml)(, *sys)?; *(json\.load|yaml\.safe_load)\(open\((sys\.argv\[1\]|'"'"'[^'"'"'`$&;|]+'"'"')\)\)"|'"'"'import (json|yaml)(, *sys)?; *(json\.load|yaml\.safe_load)\(open\((sys\.argv\[1\]|"[^"`$&;|]+")\)\)'"'"')( +[^;&|><`$]+)?$|^(python|pypy)[0-9.]* +-c +("(import (os|sys|json|yaml|re|math); *)?print\([A-Za-z0-9_.,'"'"' ]+\)"|'"'"'(import (os|sys|json|yaml|re|math); *)?print\([A-Za-z0-9_.," ]+\)'"'"')$|^perl[0-9.]* +-e +('"'"'open +[A-Z][A-Za-z0-9_]*, *"<[^'"'"'`$&;|>|]+"'"'"'|"open +[A-Z][A-Za-z0-9_]*, *'"'"'<[^'"'"'`$&;|>|]+'"'"'")$'
if [ "$deny" -eq 0 ] && [ "$kint" = 1 ] && printf '%s\n' "$cmdboth" | grep -Eq "$interp"; then
	if ! printf '%s\n' "$cmd" | grep -Eq "$safe_inline"; then
		deny_by interpreter-write
	fi
fi
# Running a script file can write anywhere; allow only syntax checks (checked per command part).
scriptrun="${cmdpos}$inam( +-[^ ]+)* +[^ -][^ ]*\.(js|mjs|cjs|ts|py|pl|rb|php)( |\$)"
if [ "$deny" -eq 0 ] && [ "$kint" = 1 ] && printf '%s\n' "$cmdboth" | tr ';&|(`{' '\n\n\n\n\n\n' | grep -E "$scriptrun" | grep -Ev "$interp" | grep -Ev "$synok" | grep -q .; then
	deny_by script-run
fi
# An interpreter at command position running a file, stdin (-) or a module (-m) can write anywhere (checked per command part).
if [ "$deny" -eq 0 ] && [ "$kint" = 1 ] && printf '%s\n' "$cmdboth" | tr ';&|(`{' '\n\n\n\n\n\n' | grep -E "${cmdpos}$inam( +-[^ ]+)* +([^ -][^ ]*|-)( |\$)" | grep -Ev "$interp" | grep -Ev "$synok" | grep -q .; then
	deny_by interpreter-run
fi
# A shell at command position running a script file or reading stdin; sh -n only checks syntax (checked per command part).
shellok="^[[:space:]]*$kw$pre$pathpre"'(sh|bash|zsh|dash|ksh)(\.exe)? +(-[a-z]*n|--version|--help)( |$)'
if [ "$deny" -eq 0 ] && has sh && printf '%s\n' "$cmdboth" | tr ';&|(`{' '\n\n\n\n\n\n' | grep -E "${cmdpos}(sh|bash|zsh|dash|ksh)( +-[^ ]+)*( *\$| *[;&|)]| +[^- ;&|)])" | grep -Ev "$shellok" | grep -q .; then
	deny_by shell-script
fi
# Running a file directly at command position: ./x, ../x, .\x (also after PowerShell &), a name ending in .sh, .ps1, .bat or .cmd, or sourcing a file with . or source.
direct="${cmdpos}((\.|source)[[:space:]]+)?(\.\.?[/\\]|[^ ;&|()<>=]*\.(sh|ps1|bat|cmd)([ ;&|)]|\$))"
if [ "$deny" -eq 0 ] && has . && printf '%s\n' "$cmdboth" | grep -Eiq "$direct"; then deny_by direct-run; fi
nul='/dev/null|&[0-9-]+'
[ "$tool" = PowerShell ] && nul="$nul|\\\$null([[:space:];|)}]|$)"
# Without > there is no redirect, so the redirect checks below are skipped.
noredir=""; case $cmd in *'>'*) ;; *) noredir=1 ;; esac
# Apostrophes inside double quotes do not start a single-quoted string: drop them first.
if [ -z "${noredir:-}" ]; then
	if [ "$tool" = PowerShell ]; then
		cmdq=$(printf '%s\n' "$cmd" | sed -E -e 's/``/B/g' -e 's/`"/E/g' -e ':a' -e "s/^(([^\"']|\"[^\"]*\"|'[^']*')*)\"([^\"']*)'/\1\"\3/" -e 'ta')
	else
		cmdq=$(printf '%s\n' "$cmd" | sed -E -e 's/\\\\/B/g' -e 's/\\"/E/g' -e ':a' -e "s/^(([^\"']|\"[^\"]*\"|'[^']*')*)\"([^\"']*)'/\1\"\3/" -e 'ta')
	fi
fi
if [ "$deny" -eq 0 ] && [ -z "${noredir:-}" ]; then
	rest=$(printf '%s\n' "$cmdq" | sed -E -e "s/'[^']*'/Q/g" -e 's/"[^"]*"/Q/g' -e "s#&?[0-9]*>>?[[:space:]]*($nul)##g")
	case $rest in
	*">"*) deny_by redirect ;;
	esac
fi
# Inside double quotes $(...) and backticks still run, so look for > there too (only single quotes blanked).
if [ "$deny" -eq 0 ] && [ -z "${noredir:-}" ]; then
	subredir=0
	case $cmd in
		*'$('*) subredir=1 ;;
		*'`'*) [ "$tool" = PowerShell ] || subredir=1 ;;
	esac
	if [ "$subredir" -eq 1 ]; then
		rest2=$(printf '%s\n' "$cmdq" | sed -E -e "s/'[^']*'/Q/g" -e "s#&?[0-9]*>>?[[:space:]]*($nul)##g")
		case $rest2 in
		*">"*) deny_by redirect-in-substitution ;;
		esac
	fi
fi
if [ "$deny" -eq 1 ]; then
	guard_log "${rule:-write-command}"
	unmark="rm -f '$marker'"
	[ "$tool" = PowerShell ] && unmark="Remove-Item -Force '$marker'"
	printf '%s\n' "Blocked (rule: $rule): the improvement audit is running, so commands that change files are not allowed yet. This block ends when the user answers the pick question (phase 3), or by itself after 4 hours without a hooked call. Do not remove the marker yourself to get past a block: ask the user. If the user asks you to end it, run: $unmark (the user can also delete that file in a file manager)" >&2
	exit 2
fi
exit 0
