#!/bin/sh
# Blocks mutating shell commands while the audit marker exists (phases 0-3).
# Guards against accidents and naive injected commands. Not a security boundary.
input=$(cat)
marker="${CLAUDE_PROJECT_DIR:-$PWD}/docs/improvement/.audit-active"
[ -e "$marker" ] || exit 0
# A marker older than 4 hours is a leftover of an interrupted cycle: ignore it.
[ -z "$(find "$marker" -mmin +240 2>/dev/null)" ] || exit 0

cmd=""
if command -v node >/dev/null 2>&1; then
	cmd=$(printf '%s' "$input" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const c=JSON.parse(s).tool_input.command;if(typeof c==="string")process.stdout.write(c)}catch(e){}})' 2>/dev/null | tr '\n' ';')
else
	cmd=$(printf '%s' "$input" | tr '\n' ' ' | sed -n -E 's/.*"command"[[:space:]]*:[[:space:]]*"(([^"\\]|[\\].)*)".*/\1/p' | sed -e 's/\\"/"/g' -e 's/\\n/;/g')
fi
[ -n "$cmd" ] || cmd=$input

# Allow only the exact marker removal.
[ "$cmd" = "rm -f docs/improvement/.audit-active" ] && exit 0
[ "$cmd" = "rm -f $marker" ] && exit 0
[ "$cmd" = "rm -f \"$marker\"" ] && exit 0

deny=0
if printf '%s\n' "$cmd" | grep -Eq \
	-e '(^|[;&| ])(rm|mv|cp|chmod|chown|truncate|dd|tee) ' \
	-e 'sed -i' \
	-e '(npm|pnpm|yarn|bun) (install|i|add|ci|update|remove|uninstall)( |$)' \
	-e 'npm audit fix' \
	-e 'pip3? install' \
	-e '(cargo|go) (install|add|get)( |$)' \
	-e '(gem|composer|brew|apt|apt-get) (install|require)( |$)' \
	-e 'git (commit|push|reset|checkout|switch|rebase|merge|stash|clean|apply|am|cherry-pick|revert|tag|rm|mv|restore)( |$)' \
	-e '(^|[ :])migrate([ :]|$)'; then
	deny=1
fi
if [ "$deny" -eq 0 ]; then
	stripped=$(printf '%s\n' "$cmd" | sed -E "s/'[^']*'/Q/g; s/\"[^\"]*\"/Q/g")
	rest=$(printf '%s\n' "$stripped" | sed -E 's#&?[0-9]*>>?[[:space:]]*(/dev/null|&[0-9-]+)##g')
	case $rest in
	*">"*) deny=1 ;;
	esac
fi
if [ "$deny" -eq 1 ]; then
	printf '%s\n' "improvement-cycle audit guard: mutating command blocked while $marker exists (phases 0-3). Remove the marker with: rm -f $marker" >&2
	exit 2
fi
exit 0
