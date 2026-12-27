#!/bin/sh
# Read-only prerequisite check for the improvement-cycle skill: names what is missing. Changes nothing.
missing=0
say() { printf '%s\n' "$1"; }
say "ok: sh ($(command -v sh 2>/dev/null || echo this shell)); optional for hooks (plugin hooks run node 18+ directly; sh is only needed for shell evals and audit-guard.sh fallback)"
if command -v git >/dev/null 2>&1; then say "ok: $(git --version 2>/dev/null)"; else say "missing: git"; missing=1; fi
if command -v node >/dev/null 2>&1; then
	nv=$(node --version 2>/dev/null)
	major=$(printf '%s\n' "$nv" | sed -n 's/^v\([0-9][0-9]*\).*/\1/p')
	if [ -n "$major" ] && [ "$major" -ge 18 ]; then say "ok: node $nv"; else say "missing: node 18+ (found ${nv:-unknown version})"; missing=1; fi
else
	say "missing: node 18+ (needed by plugin hooks/audit-guard.mjs, scripts/backlog-mcp.mjs, and evals)"; missing=1
fi
case $(uname -s 2>/dev/null) in
MINGW* | MSYS*) say "ok: Git Bash ($(uname -s))" ;;
CYGWIN*) say "note: Cygwin shell; the skill is tested with Git Bash on Windows" ;;
esac
if [ "$missing" -eq 0 ]; then say "prerequisites: OK"; else say "prerequisites: MISSING (see above)"; fi
exit "$missing"
