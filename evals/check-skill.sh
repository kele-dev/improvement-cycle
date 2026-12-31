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

# Shared contract exported to all sourced evals/checks/*.sh area files (IC-134):
# - Paths: SKILLDIR, SKILL, PLUGIN, README
# - Parsed metadata: fm, name_line, harness_ids, harness_count
# - Temp root (cleaned on EXIT): root
# - Helpers: pass, fail, skip, check, phase_text
# shellcheck disable=SC2034
SKILLDIR=skills/improvement-cycle
SKILL=$SKILLDIR/SKILL.md
# shellcheck disable=SC2034
PLUGIN=.claude-plugin/plugin.json
# shellcheck disable=SC2034
README=README.md
fm=$(awk 'NR==1{next} $0=="---"{exit} {print}' "$SKILL")
# shellcheck disable=SC2034
name_line=$(printf '%s\n' "$fm" | grep -E '^name: ' | head -n 1)
harness_ids=$(sed -n 's/^all_harnesses="\(.*\)"$/\1/p' install.sh)
# shellcheck disable=SC2034,SC2086
harness_count=$(printf '%s\n' $harness_ids | wc -l | tr -d ' ')
phase_text() { awk -v h="## Phase $1 " 'index($0, h) == 1 { on = 1; next } /^## / { on = 0 } on' "$SKILL"; }
root=$(mktemp -d) || { echo "error: mktemp -d failed" >&2; exit 1; }
[ -n "$root" ] && [ -d "$root" ] || { echo "error: mktemp -d returned invalid path" >&2; exit 1; }
trap 'rm -rf "$root"' EXIT

run_group() {
	grp=$1
	shift
	(
		fails=0
		skips=""
		for chk in "$@"; do
			# shellcheck disable=SC1090
			. "$here/checks/$chk"
		done
		printf '%s\n' "$fails" > "$root/grp_${grp}.fails"
		printf '%s\n' "$skips" > "$root/grp_${grp}.skips"
	) > "$root/grp_${grp}.out" 2>&1
}

# Keep the installer and guard worker pools apart on MSYS; overlap the independent Node checks.
run_group skill skill.sh & p_skill=$!
run_group metadata manifest.sh standards-goals.sh & p_metadata=$!
run_group scorer scorer.sh & p_scorer=$!
run_group installer installer.sh
run_group guard guard.sh
wait "$p_skill" "$p_metadata" "$p_scorer"

for grp in skill metadata installer guard scorer; do
	cat "$root/grp_${grp}.out"
	IFS= read -r gf < "$root/grp_${grp}.fails" || gf=1
	fails=$((fails + gf))
	IFS= read -r gs < "$root/grp_${grp}.skips" || gs=""
	[ -n "$gs" ] && skips="$skips$gs"
done

if [ "$fails" -eq 0 ]; then
	if [ -n "$skips" ]; then echo "CHECK: PASS (skipped:$skips)"; else echo "CHECK: PASS"; fi
	exit 0
fi
echo "CHECK: FAIL"
exit 1
