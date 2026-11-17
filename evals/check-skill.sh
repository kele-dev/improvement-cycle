#!/bin/sh
# Static checks for the improvement-cycle skill. Run from any directory.
cd "$(dirname "$0")/.." || exit 1

fails=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1: $2"; fails=$((fails + 1)); }
check() { # check <name> <condition-exit-status> <reason>
	if [ "$2" -eq 0 ]; then pass "$1"; else fail "$1" "$3"; fi
}

SKILLDIR=skills/improvement-cycle
SKILL=$SKILLDIR/SKILL.md
PLUGIN=.claude-plugin/plugin.json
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
refs=$( (grep -h -o -E '(references|templates|evals)/[A-Za-z0-9_.-]+\.(md|sh)' "$SKILL" "$README" "$SKILLDIR"/references/*.md 2>/dev/null) | sort -u)
missing=""
for p in $refs; do
	case "$p" in evals/*) [ -f "$p" ] || missing="$missing $p" ;; *) [ -f "$SKILLDIR/$p" ] || missing="$missing $p" ;; esac
done
check "referenced-files" "$([ -z "$missing" ]; echo $?)" "missing:$missing"

# Template fields referenced by SKILL.md
tmpl=$SKILLDIR/templates/cycle-report.md
fields=$(grep -o -E '`- [A-Z][A-Za-z ]+:`' "$SKILL" | sed 's/`//g' | sort -u)
missing=""
while IFS= read -r f; do
	[ -n "$f" ] || continue
	awk -v f="$f" 'index($0,f)==1{found=1} END{exit !found}' "$tmpl" || missing="$missing $f"
done <<EOF
$fields
EOF
check "template-fields" "$([ -z "$missing" ]; echo $?)" "missing in cycle-report.md:$missing"

# Version and changelog
version=$(grep -E '^Version: [0-9]+\.[0-9]+\.[0-9]+' "$README" | head -n 1 | sed -E 's/^Version: ([0-9]+\.[0-9]+\.[0-9]+).*/\1/')
check "readme-version" "$([ -n "$version" ]; echo $?)" "README.md has no 'Version: X.Y.Z' line"

if [ -n "$version" ] && awk -v p="- $version:" 'index($0,p)==1{f=1} END{exit !f}' "$README"; then
	pass "changelog-version"
else
	fail "changelog-version" "no changelog line starting '- $version:' in README.md"
fi

# Plugin manifest
if command -v node >/dev/null 2>&1; then
	node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$PLUGIN" 2>/dev/null
	check "plugin-json-parses" "$?" "$PLUGIN is not valid JSON"
	pname=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).name||"")' "$PLUGIN" 2>/dev/null)
	pver=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).version||"")' "$PLUGIN" 2>/dev/null)
else
	[ -f "$PLUGIN" ] && grep -q '"name"' "$PLUGIN"
	check "plugin-json-parses" "$?" "$PLUGIN missing or has no name"
	pname=$(sed -n 's/.*"name": *"\([^"]*\)".*/\1/p' "$PLUGIN" | head -n 1)
	pver=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$PLUGIN" | head -n 1)
fi
check "plugin-name" "$([ "$pname" = "improvement-cycle" ]; echo $?)" "plugin name is '$pname'"
check "plugin-version" "$([ -n "$version" ] && [ "$pver" = "$version" ]; echo $?)" "plugin version '$pver' != README '$version'"

# Agent references
agents=$(grep -rh -o -E 'improvement-cycle:[a-z][a-z0-9-]*' skills --include='*.md' 2>/dev/null | sed 's/^improvement-cycle://' | sort -u)
missing=""
for a in $agents; do
	[ -f "agents/$a.md" ] || missing="$missing $a"
done
check "agent-files" "$([ -z "$missing" ]; echo $?)" "no agents/<name>.md for:$missing"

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
