#!/bin/sh
# Static checks for the improvement-cycle skill. Run from any directory.
cd "$(dirname "$0")/.." || exit 1

fails=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1: $2"; fails=$((fails + 1)); }
check() { # check <name> <condition-exit-status> <reason>
	if [ "$2" -eq 0 ]; then pass "$1"; else fail "$1" "$3"; fi
}

SKILL=SKILL.md
README=README.md

# Frontmatter
first=$(sed -n '1p' "$SKILL")
check "frontmatter-open" "$([ "$first" = "---" ]; echo $?)" "SKILL.md does not start with ---"

closed=$(awk 'NR==1{next} $0=="---"{print "yes"; exit}' "$SKILL")
check "frontmatter-close" "$([ "$closed" = "yes" ]; echo $?)" "frontmatter has no closing ---"
fm=$(awk 'NR==1{next} $0=="---"{exit} {print}' "$SKILL")

name_line=$(printf '%s\n' "$fm" | grep -E '^name: ' | head -n 1)
check "frontmatter-name" "$([ "$name_line" = "name: improvement-cycle" ]; echo $?)" "name: improvement-cycle missing"

desc=$(printf '%s\n' "$fm" | grep -E '^description: ' | head -n 1 | sed 's/^description: //')
check "frontmatter-description" "$([ -n "$desc" ]; echo $?)" "description line missing or empty"

len=$(printf '%s' "$desc" | wc -c | tr -d ' ')
check "description-length" "$([ "$len" -le 1024 ]; echo $?)" "description is $len chars (max 1024)"

# Referenced files
refs=$( (grep -h -o -E '(references|templates|evals)/[A-Za-z0-9_.-]+\.(md|sh)' "$SKILL" "$README" references/*.md 2>/dev/null) | sort -u)
missing=""
for p in $refs; do
	[ -f "$p" ] || missing="$missing $p"
done
check "referenced-files" "$([ -z "$missing" ]; echo $?)" "missing:$missing"

# Version and changelog
version=$(grep -E '^Version: [0-9]+\.[0-9]+\.[0-9]+' "$README" | head -n 1 | sed -E 's/^Version: ([0-9]+\.[0-9]+\.[0-9]+).*/\1/')
check "readme-version" "$([ -n "$version" ]; echo $?)" "README.md has no 'Version: X.Y.Z' line"

if [ -n "$version" ] && grep -q "^- $version:" "$README"; then
	pass "changelog-version"
else
	fail "changelog-version" "no changelog line starting '- $version:' in README.md"
fi

# Phase headings
for n in 0 1 2 3 4 5 6; do
	if grep -q -E "^## Phase $n( |\$)" "$SKILL"; then
		pass "phase-$n-heading"
	else
		fail "phase-$n-heading" "'## Phase $n' heading missing in SKILL.md"
	fi
done

if [ "$fails" -eq 0 ]; then
	echo "CHECK: PASS"
	exit 0
fi
echo "CHECK: FAIL"
exit 1
