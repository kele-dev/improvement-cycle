# shellcheck shell=sh disable=SC2154
# Checks for the version, changelog, plugin manifest, agents, phases, harness table and Agent Skills spec.

# Version and changelog
version=$(grep -E '^Version: [0-9]+\.[0-9]+\.[0-9]+' "$README" | head -n 1 | sed -E 's/^Version: ([0-9]+\.[0-9]+\.[0-9]+).*/\1/')
check "readme-version" "$([ -n "$version" ]; echo $?)" "README.md has no 'Version: X.Y.Z' line"

if [ -n "$version" ] && awk -v p="- $version:" 'index($0,p)==1{f=1} END{exit !f}' "$README"; then
	pass "changelog-version"
else
	fail "changelog-version" "no changelog line starting '- $version:' in README.md"
fi

cl_versions=$(awk '/^## Changelog/{f=1;next} /^## /{f=0} f&&/^- [0-9]+\.[0-9]+\.[0-9]+:/{v=$2;sub(/:$/,"",v);print v}' "$README")
cl_first=$(printf '%s\n' "$cl_versions" | head -n 1)
cl_sorted=$(printf '%s\n' "$cl_versions" | sort -t. -k1,1nr -k2,2nr -k3,3nr)
check "changelog-order" "$([ -n "$cl_versions" ] && [ "$cl_first" = "$version" ] && [ "$cl_versions" = "$cl_sorted" ]; echo $?)" "README changelog must start with the README version ($version, found '$cl_first') and list versions newest first"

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
agents=$(grep -rh -o -E 'improvement-cycle:[a-z][a-z0-9-]*' skills --include='*.md' 2>/dev/null | sed 's/^improvement-cycle://' | grep -vx cyclegoal | sort -u)
missing=""
for a in $agents; do
	[ -f "agents/$a.md" ] || missing="$missing $a"
done
check "agent-files" "$([ -z "$missing" ]; echo $?)" "no agents/<name>.md for:$missing"

# Agent tool lists stay read-only: a tools line is required and may not grant a shell or file writes
bad=""
for f in agents/*.md; do
	t=$(grep -m 1 -E '^tools:' "$f")
	if [ -z "$t" ] || printf '%s\n' "$t" | grep -qE 'Bash|Edit|Write|NotebookEdit'; then bad="$bad $f"; fi
done
check "agent-tools-read-only" "$([ -z "$bad" ]; echo $?)" "agents without a tools line or with shell/write tools:$bad"

# Phase headings
for n in 0 1 2 3 4 5 6; do
	if grep -q -E "^## Phase $n( |\$)" "$SKILL"; then
		pass "phase-$n-heading"
	else
		fail "phase-$n-heading" "'## Phase $n' heading missing in SKILL.md"
	fi
done

# Harness neutrality: no Claude-only names outside harnesses.md
neutral=$(grep -rn -E 'AskUserQuestion|TodoWrite|ToolSearch|WebSearch|WebFetch|`Explore`|`Plan`|general-purpose|subagent_type|orchestrator:|superpowers:|anthropic-skills:|improvement-cycle:[a-z]|haiku|sonnet|Bash tool' --include='*.md' skills | grep -v '^skills/improvement-cycle/references/harnesses.md:' | head -n 5)
check "harness-neutral" "$([ -z "$neutral" ]; echo $?)" "Claude-only names found: $(printf '%s' "$neutral" | tr '\n' ' ')"

# Harness table: install.sh (all_harnesses=) is the single list; harnesses.md needs one row per id
# (first cell, lowercased without spaces, contains the id) and README.md needs an install row per id.
harness_ids=$(sed -n 's/^all_harnesses="\(.*\)"$/\1/p' install.sh)
harness_count=$(printf '%s\n' $harness_ids | wc -l | tr -d ' ')
table_ok=0
[ "$harness_count" -gt 0 ] || table_ok=1
for h in $harness_ids; do
	sed -n 's/^| \([^|]*\) |.*/\1/p' "$SKILLDIR/references/harnesses.md" | tr 'A-Z' 'a-z' | tr -d ' ' | grep -q -F "$h" || { table_ok=1; table_why="$table_why harnesses.md:$h"; }
	grep -q -F "sh install.sh $h --project" "$README" || { table_ok=1; table_why="$table_why README.md:$h"; }
done
check "harness-table" "$table_ok" "install.sh harnesses missing from the docs tables:${table_why:-}"

# Frontmatter name equals skill folder name
check "name-matches-folder" "$([ "$name_line" = "name: $(basename "$SKILLDIR")" ]; echo $?)" "frontmatter name is '$name_line'"

# Agent Skills spec: name format, SKILL.md length, license
name_val=${name_line#name: }
check "name-format" "$(printf '%s' "$name_val" | grep -qE '^[a-z0-9]+(-[a-z0-9]+)*$' && [ "${#name_val}" -le 64 ]; echo $?)" "name '$name_val' is not lowercase-hyphen or is longer than 64 chars"
check "skill-md-lines" "$([ "$(wc -l < "$SKILL" | tr -d ' ')" -le 500 ]; echo $?)" "SKILL.md is more than 500 lines"
check "license-field" "$(printf '%s\n' "$fm" | grep -qE '^license: .+'; echo $?)" "frontmatter has no license value"
check "license-file" "$([ -f LICENSE ] && [ "$(sed -n '1p' LICENSE)" = "MIT License" ]; echo $?)" "LICENSE missing or first line is not 'MIT License'"
phase_text() { awk -v h="## Phase $1 " 'index($0, h) == 1 { on = 1; next } /^## / { on = 0 } on' "$SKILL"; }
check "dashboard-documented" "$(phase_text 0 | grep -q 'DASHBOARD.md' && phase_text 6 | grep -q 'DASHBOARD.md'; echo $?)" "the Phase 0 and Phase 6 sections of SKILL.md must both mention DASHBOARD.md"
