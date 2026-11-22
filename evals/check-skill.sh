#!/bin/sh
# Static checks for the improvement-cycle skill. Run from any directory.
here=$(cd "$(dirname "$0")" && pwd) || exit 1
cd "$(dirname "$0")/.." || exit 1

fails=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1: $2"; fails=$((fails + 1)); }
skips=""
# skip <name> <reason>: counted; with CHECK_STRICT=1 a skip is a failure
skip() {
	if [ "${CHECK_STRICT:-0}" = 1 ]; then fail "$1" "skipped ($2) and CHECK_STRICT=1"; else echo "SKIP $1: $2"; skips="$skips $1"; fi
}
check() { # check <name> <condition-exit-status> <reason>
	if [ "$2" -eq 0 ]; then pass "$1"; else fail "$1" "$3"; fi
}

SKILLDIR=skills/improvement-cycle
SKILL=$SKILLDIR/SKILL.md
# shellcheck disable=SC2034 # used by the sourced area files
PLUGIN=.claude-plugin/plugin.json
README=README.md

# shellcheck source-path=SCRIPTDIR
# shellcheck source=checks/skill.sh
. "$here/checks/skill.sh"

# shellcheck source=checks/manifest.sh
. "$here/checks/manifest.sh"

# shellcheck source=checks/standards-goals.sh
. "$here/checks/standards-goals.sh"

# shellcheck source=checks/installer.sh
. "$here/checks/installer.sh"

# shellcheck source=checks/guard.sh
. "$here/checks/guard.sh"

# shellcheck source=checks/scorer.sh
. "$here/checks/scorer.sh"

if [ "$fails" -eq 0 ]; then
	if [ -n "$skips" ]; then echo "CHECK: PASS (skipped:$skips)"; else echo "CHECK: PASS"; fi
	exit 0
fi
echo "CHECK: FAIL"
exit 1
