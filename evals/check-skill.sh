#!/bin/sh
# Static checks for the improvement-cycle skill. Run from any directory.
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
refs=$( (grep -h -o -E '(references|templates|evals|hooks|agents|scripts)/[A-Za-z0-9_.-]+\.(md|sh|json|mjs|js)|install\.sh' "$SKILL" "$README" "$SKILLDIR"/references/*.md 2>/dev/null) | sort -u)
missing=""
for p in $refs; do
	case "$p" in evals/*|hooks/*|agents/*|scripts/*|install.sh) [ -f "$p" ] || missing="$missing $p" ;; *) [ -f "$SKILLDIR/$p" ] || missing="$missing $p" ;; esac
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

# Template sections required in cycle-report.md
missing=""
while IFS= read -r s; do
	[ -n "$s" ] || continue
	grep -qxF "## $s" "$tmpl" || missing="$missing $s"
done <<EOF
Stack
Baseline metrics
Findings summary
Refuted findings
Picked items
Results per item
After metrics vs baseline
Blocked / deferred
Precision
Next-cycle candidates
Cost
New ideas
Sources
EOF
check "template-sections" "$([ -z "$missing" ]; echo $?)" "missing in cycle-report.md:$missing"

# Dimension headings read by the audit brief
dims=$SKILLDIR/references/dimensions.md
ndims=$(grep -c -E '^## [1-9]\. ' "$dims")
check "dimension-headings" "$([ "$ndims" -eq 9 ] && grep -qxF '## Stack detection' "$dims"; echo $?)" "dimensions.md needs 9 numbered '## <n>. ' sections and '## Stack detection'"

# Dimension names: each dimensions.md heading name appears as a template row and in the SKILL.md brief
dimnames=$(grep -E '^## [1-9]\. ' "$dims" | sed -E 's/^## [1-9]\. //')
missing=""
oldifs=$IFS
IFS='
'
for n in $dimnames; do
	grep -qF "| $n |" "$SKILLDIR/templates/cycle-report.md" || missing="$missing [$n: template]"
	grep -qF "$n" "$SKILL" || missing="$missing [$n: SKILL.md]"
done
IFS=$oldifs
check "dimension-names" "$([ -z "$missing" ]; echo $?)" "dimension names differ:$missing"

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

# Goal profile and standards basis
STD=$SKILLDIR/references/standards.md
dims_ok=0
for n in "Performance" "Security" "Stability" "New features" "UI" "UX & accessibility" "Code quality & tests" "DX/CI-CD/dependencies" "Observability & ops"; do
	grep -qxF "## $n" "$STD" 2>/dev/null || { dims_ok=1; dims_why="$dims_why $n"; }
done
check "standards-dimensions" "$dims_ok" "standards.md lacks a section for:${dims_why:-}"
wcag3_bad=$(grep -i 'WCAG 3' "$STD" 2>/dev/null | grep -vi 'never')
check "standards-unconfirmed" "$(grep -q 'verify before citing' "$STD" && grep -q 'none: judgement' "$STD" && [ -z "$wcag3_bad" ]; echo $?)" "standards.md needs 'verify before citing', 'none: judgement', and every WCAG 3 line must say never"
# standards.md table rules: data rows are "| " lines that are not the header or a separator
bad_cols=$(awk -F'|' '/^\| / && !/^\| Standard/ && !/^\|[-: |]*\|$/ && NF != 7 { print NR; exit }' "$STD" 2>/dev/null)
check "standards-columns" "$([ -z "$bad_cols" ]; echo $?)" "standards.md data row at line ${bad_cols:-?} does not have 5 cells"
bad_status=$(awk -F'|' '/^\| / && !/^\| Standard/ && !/^\|[-: |]*\|$/ { s = $5; sub(/^ +/, "", s); if (s !~ /^(C|U|practice|convention|verify|none)/) { print NR; exit } }' "$STD" 2>/dev/null)
check "standards-status-vocab" "$([ -z "$bad_status" ]; echo $?)" "standards.md Status cell at line ${bad_status:-?} is not C, U, practice, convention, verify or none"
bad_cite=$(awk -F'|' '/^\| / && !/^\| Standard/ && !/^\|[-: |]*\|$/ { s = $5; sub(/^ +/, "", s); if (s ~ /^verify/ && $6 !~ /none: judgement/) { print NR; exit } }' "$STD" 2>/dev/null)
check "standards-verify-cite" "$([ -z "$bad_cite" ]; echo $?)" "standards.md verify row at line ${bad_cite:-?} does not cite 'none: judgement'"
# staleness: WARN only, never changes the exit status; needs GNU date -d
std_date=$(sed -n '3s/.*Data verified \([0-9-]*\).*/\1/p' "$STD" 2>/dev/null)
if [ -n "$std_date" ] && std_ts=$(date -d "$std_date" +%s 2>/dev/null); then
	if [ $(( ($(date +%s) - std_ts) / 86400 )) -gt 180 ]; then
		echo "WARN: standards.md Data verified date is older than 180 days"
	fi
fi
goals_ok=0
for f in "- Purpose:" "- Users:" "- Risk tier:" "- Must not fail:" "- Success measure:" "- Out of scope:" "- Constraints:" "## History"; do
	grep -qF -- "$f" "$SKILLDIR/templates/goals.md" 2>/dev/null || { goals_ok=1; goals_why="$goals_why $f"; }
done
check "goals-template-fields" "$goals_ok" "templates/goals.md lacks:${goals_why:-}"
check "skill-goals-standards" "$(phase_text 0 | grep -q 'GOALS.md' && phase_text 1 | grep -q 'standards.md' && phase_text 1 | grep -q 'goal link' && grep -q 'none: judgement' "$SKILL"; echo $?)" "SKILL.md must mention GOALS.md in phase 0, standards.md and goal link in phase 1, and none: judgement"
check "skill-finding-fields" "$(phase_text 1 | grep -q '^- standard:' && phase_text 1 | grep -q '^- goal link:'; echo $?)" "SKILL.md phase 1 must contain lines '- standard:' and '- goal link:'"
check "scoring-goals" "$(grep -q '^## Goal anchoring' "$SKILLDIR/references/scoring.md" && grep -q 'can never reach P0 by score band' "$SKILLDIR/references/scoring.md" && grep -q 'baseline safety' "$SKILLDIR/references/scoring.md"; echo $?)" "scoring.md needs '## Goal anchoring', the judgement-never-P0-by-score-band rule and 'baseline safety'"
check "goals-status" "$(grep -qxF -- '- Status: <confirmed | empty>' "$SKILLDIR/templates/goals.md"; echo $?)" "templates/goals.md lacks the '- Status: <confirmed | empty>' line"
if command -v node >/dev/null 2>&1; then
	node scripts/backlog-mcp.mjs --selftest >/dev/null 2>&1
	check "backlog-mcp-selftest" "$?" "scripts/backlog-mcp.mjs --selftest failed"
elif [ "${CI:-}" = "true" ]; then
	check "backlog-mcp-selftest" 1 "node is required in CI (selftest would be skipped)"
else
	skip backlog-mcp-selftest "node not found"
fi

# Frontmatter keys limited to the open Agent Skills spec
bad_keys=$(printf '%s\n' "$fm" | grep -E '^[A-Za-z][A-Za-z0-9_-]*:' | sed 's/:.*//' | grep -vxE 'name|description|license|compatibility|metadata|allowed-tools')
check "frontmatter-keys" "$([ -z "$bad_keys" ]; echo $?)" "frontmatter has keys outside the Agent Skills spec: $(printf '%s' "$bad_keys" | tr '\n' ' ')"

# Second skill: cyclegoal (plugin only; install.sh copies just skills/improvement-cycle)
CG=skills/cyclegoal/SKILL.md
cg_fm=$([ -f "$CG" ] && awk 'NR==1{next} $0=="---"{exit} {print}' "$CG")
cg_name=$(printf '%s
' "$cg_fm" | grep -E '^name: ' | head -n 1)
cg_desc=$(printf '%s
' "$cg_fm" | grep -E '^description: ' | head -n 1 | sed 's/^description: //')
cg_keys=$(printf '%s
' "$cg_fm" | grep -E '^[A-Za-z][A-Za-z0-9_-]*:' | sed 's/:.*//' | grep -vxE 'name|description|license|compatibility|metadata|allowed-tools')
check "cyclegoal-skill" "$([ -f "$CG" ] && [ "$cg_name" = "name: cyclegoal" ] && [ -n "$cg_desc" ] && [ "${#cg_desc}" -le 400 ] && [ -z "$cg_keys" ] && printf '%s
' "$cg_fm" | grep -qE '^license: .+' && grep -q 'GOALS.md' "$CG" && grep -q 'goals update' "$CG" && [ "$(wc -l < "$CG" | tr -d ' ')" -le 60 ]; echo $?)" "skills/cyclegoal/SKILL.md missing, name not cyclegoal, description empty or over 400 chars, bad frontmatter keys, no license, no GOALS.md or 'goals update', or over 60 lines"

check "goal-cards" "$(grep -q 'Goal edit flow' "$SKILL" && grep -q 'Goal edit flow' "$CG" && ! grep -qF 'Ask for changes as' "$SKILL" && ! grep -qF 'types `field: value`' "$SKILL"; echo $?)" "goal questions must use the Goal edit flow (option questions), never typed field: value"

# Plugin validator, only where the claude command exists
if command -v claude >/dev/null 2>&1; then
	claude plugin validate . >/dev/null 2>&1
	check "plugin-validate" "$?" "claude plugin validate . failed"
else
	skip plugin-validate "claude command not found"
fi

# Installer checks (all temp dirs live under one root)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT

mkdir -p "$root/dry"
dry_lines=$(sh install.sh all --project "$root/dry" --dry-run 2>/dev/null | grep -c ' -> ')
expected_lines=$harness_count
check "installer-dry-run" "$([ "$expected_lines" -gt 0 ] && [ "$dry_lines" -eq "$expected_lines" ]; echo $?)" "dry-run printed $dry_lines lines with ' -> ' (expected $expected_lines)"

copy="$root/with space"
mkdir -p "$copy"
copy_ok=0
sh install.sh all --project "$copy" >/dev/null 2>&1 || copy_ok=1
for d in .agents .claude .kiro .cline; do
	[ -f "$copy/$d/skills/improvement-cycle/SKILL.md" ] || copy_ok=1
done
sh install.sh all --project "$copy" >/dev/null 2>&1 || copy_ok=1
[ ! -e "$copy/.agents/skills/improvement-cycle/improvement-cycle" ] || copy_ok=1
check "installer-copy" "$copy_ok" "install all failed, SKILL.md missing, or nested improvement-cycle folder created"

foreign="$root/foreign"
mkdir -p "$foreign/.agents/skills/improvement-cycle"
printf 'name: other\n' > "$foreign/.agents/skills/improvement-cycle/SKILL.md"
refuse_rc=0
sh install.sh codex --project "$foreign" >/dev/null 2>&1 || refuse_rc=$?
refuse_ok=0
[ "$refuse_rc" -eq 1 ] || refuse_ok=1
grep -q '^name: other$' "$foreign/.agents/skills/improvement-cycle/SKILL.md" || refuse_ok=1
check "installer-refuses-foreign" "$refuse_ok" "install over a foreign folder was not refused or the file changed"

crlf_ok=0
mkdir -p "$root/crlf/.agents/skills/improvement-cycle"
printf 'name: improvement-cycle\r\n' > "$root/crlf/.agents/skills/improvement-cycle/SKILL.md"
sh install.sh codex --project "$root/crlf" >/dev/null 2>&1 || crlf_ok=1
cmp -s "$root/crlf/.agents/skills/improvement-cycle/SKILL.md" "$SKILL" || crlf_ok=1
check "installer-crlf" "$crlf_ok" "install over a CRLF SKILL.md failed or the installed SKILL.md differs from the source"

# --user installs under HOME (temp HOME so the real one is untouched)
user_ok=0
mkdir -p "$root/home"
HOME="$root/home" sh install.sh claude --user >/dev/null 2>&1 || user_ok=1
[ -f "$root/home/.claude/skills/improvement-cycle/SKILL.md" ] || user_ok=1
check "installer-user" "$user_ok" "install --user did not create \$HOME/.claude/skills/improvement-cycle/SKILL.md"

# An unknown harness is a usage error (exit 2) and writes nothing
bad_rc=0
sh install.sh nosuchharness --project "$root/bad" >/dev/null 2>&1 || bad_rc=$?
check "installer-unknown-harness" "$([ "$bad_rc" -eq 2 ] && [ ! -e "$root/bad" ]; echo $?)" "unknown harness exited $bad_rc or created files (expected exit 2, nothing written)"

# A failed replace restores the old install and leaves no .new/.old debris
fail_ok=0
mkdir -p "$root/failmv/bin" "$root/failmv/proj"
sh install.sh codex --project "$root/failmv/proj" >/dev/null 2>&1 || fail_ok=1
echo marker > "$root/failmv/proj/.agents/skills/improvement-cycle/MARKER"
real_mv=$(command -v mv)
# fake mv: fails once when moving into the final install path, otherwise delegates
cat > "$root/failmv/bin/mv" <<EOF
#!/bin/sh
case "\$2" in
  *improvement-cycle) if [ ! -e "$root/failmv/flag" ]; then : > "$root/failmv/flag"; exit 1; fi ;;
esac
exec "$real_mv" "\$@"
EOF
chmod +x "$root/failmv/bin/mv"
fail_rc=0
PATH="$root/failmv/bin:$PATH" sh install.sh codex --project "$root/failmv/proj" >/dev/null 2>&1 || fail_rc=$?
[ "$fail_rc" -ne 0 ] || fail_ok=1
[ -f "$root/failmv/proj/.agents/skills/improvement-cycle/MARKER" ] || fail_ok=1
[ -z "$(ls -A "$root/failmv/proj/.agents/skills" | grep -E '\.(new|old)\.')" ] || fail_ok=1
check "installer-failed-replace" "$fail_ok" "failed replace did not exit non-zero, restore the old install, or clean .new/.old debris"

# --remove deletes only our install, honours --dry-run, and refuses a foreign folder
rm_ok=0
mkdir -p "$root/rm"
sh install.sh codex --project "$root/rm" >/dev/null 2>&1 || rm_ok=1
sh install.sh codex --project "$root/rm" --remove --dry-run >/dev/null 2>&1 || rm_ok=1
[ -f "$root/rm/.agents/skills/improvement-cycle/SKILL.md" ] || rm_ok=1
sh install.sh codex --project "$root/rm" --remove >/dev/null 2>&1 || rm_ok=1
[ ! -e "$root/rm/.agents/skills/improvement-cycle" ] || rm_ok=1
[ -d "$root/rm/.agents/skills" ] || rm_ok=1
sh install.sh codex --project "$root/rm" --remove >/dev/null 2>&1 || rm_ok=1
rmf_rc=0
sh install.sh codex --project "$foreign" --remove >/dev/null 2>&1 || rmf_rc=$?
[ "$rmf_rc" -eq 1 ] || rm_ok=1
grep -q '^name: other$' "$foreign/.agents/skills/improvement-cycle/SKILL.md" || rm_ok=1
mkdir -p "$root/homerm"
HOME="$root/homerm" sh install.sh claude --user >/dev/null 2>&1 || rm_ok=1
HOME="$root/homerm" sh install.sh claude --user --remove >/dev/null 2>&1 || rm_ok=1
[ ! -e "$root/homerm/.claude/skills/improvement-cycle" ] || rm_ok=1
check "installer-remove" "$rm_ok" "--remove failed to delete our install, ignored --dry-run, or touched a foreign folder"

# Audit guard hook (cmd arguments are JSON-escaped command strings)
guard_ok=0
mkdir -p "$root/guard/docs/improvement"
guard_rc() {
	printf '%s' "{\"tool_input\":{\"command\":\"$1\",\"description\":\"d\"},\"tool_use_id\":\"toolu_1\"}" | CLAUDE_PROJECT_DIR="$root/guard" PATH="${GUARD_PATH:-$PATH}" "${GUARD_SH:-sh}" hooks/audit-guard.sh >/dev/null 2>&1
	return $?
}
guard_expect() { # guard_expect <exit code> <json-escaped command>
	guard_rc "$2"
	[ "$?" -eq "$1" ] || { guard_ok=1; echo "  guard: expected exit $1 for: $2"; }
}
guard_file_expect() { # guard_file_expect <exit code> <tool_name, or - to omit> <input key> <path>
	if [ "$2" = - ]; then tn=""; else tn="\"tool_name\":\"$2\","; fi
	printf '%s' "{${tn}\"tool_input\":{\"$3\":\"$4\"}}" | CLAUDE_PROJECT_DIR="$root/guard" PATH="${GUARD_PATH:-$PATH}" "${GUARD_SH:-sh}" hooks/audit-guard.sh >/dev/null 2>&1
	rc=$?
	[ "$rc" -eq "$1" ] || { guard_ok=1; echo "  guard: expected exit $1 for: $2 $3 $4"; }
}
guard_cases() {
: > "$root/guard/docs/improvement/.audit-active"
guard_expect 2 'npm install left-pad'
guard_expect 2 'echo x > out.txt'
guard_expect 2 'git commit -m x'
guard_expect 2 'rm -rf src'
guard_expect 2 'rm -f -rf src docs/improvement/.audit-active'
guard_expect 2 'rm -f a\nnpm i x\nrm -f docs/improvement/.audit-active'
guard_expect 0 'git status'
guard_expect 0 'ls 2>/dev/null'
guard_expect 0 'grep -rn foo . >/dev/null'
guard_expect 0 'git merge-base --is-ancestor abc HEAD'
guard_expect 0 'grep -rn \"=>\" src'
guard_expect 2 '/bin/rm -rf src'
guard_expect 2 '\\rm -rf src'
guard_expect 2 'echo $(rm -rf src)'
guard_expect 2 'sh -c x'
guard_expect 2 'bash -lc x'
guard_expect 2 'git -C . commit -m x'
guard_expect 2 'git -c user.name=x commit -m x'
guard_expect 2 'touch a'
guard_expect 2 'ls; mkdir b'
guard_expect 2 'xargs touch'
guard_expect 2 '/usr/bin/install x y'
guard_expect 2 'curl -o f https://example.com'
guard_expect 2 'curl -sOL https://example.com/f'
guard_expect 2 'wget https://example.com'
guard_expect 2 'find . -name x -delete'
guard_expect 2 'perl -pi -e s/a/b/ f'
guard_expect 2 'node -e \"require('"'"'fs'"'"').writeFileSync('"'"'f'"'"','"'"'x'"'"')\"'
guard_expect 2 'python3 -c \"open('"'"'f'"'"','"'"'w'"'"').write('"'"'x'"'"')\"'
guard_expect 2 'python3 -c \"import pathlib;pathlib.Path('"'"'f'"'"').write_text('"'"'x'"'"')\"'
guard_expect 0 'python3 -c \"import json,sys;json.load(open(sys.argv[1]))\" a.json'
guard_expect 0 'python3 -c \"import yaml,sys;yaml.safe_load(open(sys.argv[1]))\" a.yml'
guard_expect 0 'node --check x.js'
guard_expect 0 'curl -sI https://example.com'
guard_expect 0 'find . -name \"*.md\"'
guard_expect 0 'git -C . status'
guard_expect 0 'git log --oneline'
guard_expect 0 'grep -rn rmdir src'
guard_expect 0 'grep -rn install src'
guard_expect 0 'ls scripts/install foo'
guard_expect 2 'git add x'
guard_expect 2 'git branch -D x'
guard_expect 2 'git config core.hooksPath x'
guard_expect 2 'git fetch origin'
guard_expect 2 'git worktree add ../w'
guard_expect 2 'git remote add o url'
guard_expect 0 'git branch -a --contains abc1234'
guard_expect 0 'git branch --show-current'
guard_expect 0 'git remote -v'
guard_expect 0 'git config --get user.name'
guard_expect 2 'awk '"'"'{print > \"f\"}'"'"' a'
guard_expect 2 'awk '"'"'BEGIN{system(\"touch f\")}'"'"
guard_expect 2 'sed -n '"'"'w out.txt'"'"' a'
guard_expect 2 'sed '"'"'s/a/b/w out.txt'"'"' a'
guard_expect 2 'sort -o f a'
guard_expect 2 'sort --output=f a'
guard_expect 2 'tar -xf a.tar'
guard_expect 2 'tar xzf a.tgz'
guard_expect 2 'tar -cf a.tar src'
guard_expect 2 'python3 script.py'
guard_expect 2 'node tools/run.js arg'
guard_expect 0 'awk '"'"'{print $1}'"'"' a'
guard_expect 0 'awk '"'"'$1 > 3'"'"' a'
guard_expect 0 'sed -n 1,5p a'
guard_expect 0 'sed '"'"'s/a/b/g'"'"' a'
guard_expect 0 'sort -u a'
guard_expect 0 'tar -tf a.tar'
guard_expect 0 'tar tzf a.tgz'
guard_expect 0 'node --check x.js'
guard_file_expect 0 Write file_path docs/improvement/BACKLOG.md
guard_file_expect 0 Write file_path "$root/guard/docs/improvement/cycles/005-x.md"
guard_file_expect 0 Edit file_path docs/improvement/BACKLOG.md
guard_file_expect 2 Edit file_path src/a.js
guard_file_expect 2 Write file_path docs/improvement/../src/a.js
guard_file_expect 2 Write file_path docs/improvementX/a.md
guard_file_expect 2 Write file_path /tmp/x.md
guard_file_expect 2 MultiEdit file_path README.md
guard_file_expect 2 NotebookEdit notebook_path nb.ipynb
guard_file_expect 2 Write file_path ""
guard_file_expect 2 - file_path src/a.js
guard_expect 0 'rm -f docs/improvement/.audit-active'
guard_expect 0 "rm -f $root/guard/docs/improvement/.audit-active"
guard_expect 0 "rm -f \\\"$root/guard/docs/improvement/.audit-active\\\""
guard_expect 2 "rm -f $root/guard/docs/improvement/.audit-active other.txt"
touch -t 202001010000 "$root/guard/docs/improvement/.audit-active"
guard_expect 0 'npm install left-pad'
guard_file_expect 0 Edit file_path src/a.js
rm -f "$root/guard/docs/improvement/.audit-active"
guard_expect 0 'npm install left-pad'
guard_file_expect 0 Edit file_path src/a.js
}
guard_cases
# Reduced subset for the no-node path: only the sed/grep payload parsing differs, the deny rules are shared.
guard_cases_nonode() {
: > "$root/guard/docs/improvement/.audit-active"
guard_expect 2 'npm install left-pad'
guard_expect 2 'echo x > out.txt'
guard_expect 2 'rm -f a\nnpm i x\nrm -f docs/improvement/.audit-active'
guard_expect 0 'git status'
guard_expect 0 'ls 2>/dev/null'
guard_expect 0 'grep -rn \"=>\" src'
guard_expect 2 'node -e \"require('"'"'fs'"'"').writeFileSync('"'"'f'"'"','"'"'x'"'"')\"'
guard_file_expect 0 Write file_path docs/improvement/BACKLOG.md
guard_file_expect 0 Write file_path "$root/guard/docs/improvement/cycles/005-x.md"
guard_file_expect 2 Edit file_path src/a.js
guard_file_expect 2 Write file_path docs/improvement/../src/a.js
guard_file_expect 2 NotebookEdit notebook_path nb.ipynb
guard_file_expect 2 - file_path src/a.js
guard_expect 0 'rm -f docs/improvement/.audit-active'
guard_expect 0 "rm -f \\\"$root/guard/docs/improvement/.audit-active\\\""
touch -t 202001010000 "$root/guard/docs/improvement/.audit-active"
guard_expect 0 'npm install left-pad'
rm -f "$root/guard/docs/improvement/.audit-active"
}
mkdir -p "$root/nonode"
for t in sh cat find tr sed grep touch rm; do
	s=$(command -v "$t") && ln -sf "$s" "$root/nonode/$t"
done
[ -x "$root/nonode/node" ] && guard_ok=1
# On MSYS/Git Bash `ln -sf` makes .exe copies that cannot load msys-2.0.dll when PATH holds only nonode/, so add the MSYS system dir (it has no node).
guard_extra=""
case "$(uname -s)" in MINGW* | MSYS* | CYGWIN*) guard_extra=":/usr/bin" ;; esac
GUARD_PATH="$root/nonode$guard_extra" GUARD_SH="$root/nonode/sh" guard_cases_nonode
unset GUARD_PATH GUARD_SH
if command -v node >/dev/null 2>&1; then
	node -e 'JSON.parse(require("fs").readFileSync("hooks/hooks.json","utf8"))' >/dev/null 2>&1 || guard_ok=1
else
	grep -q 'PreToolUse' hooks/hooks.json || guard_ok=1
fi
grep -q 'Write' hooks/hooks.json && grep -q 'NotebookEdit' hooks/hooks.json || guard_ok=1
check "audit-guard" "$guard_ok" "audit-guard.sh blocked or allowed the wrong command, or hooks.json is invalid"

# Scenario fixture generator runs in a fresh dir and exits 0
sh evals/scenario-fixtures.sh "$root/fixtures" >/dev/null 2>&1
fx_rc=$?
[ "$fx_rc" -eq 0 ] && [ -d "$root/fixtures" ] || fx_rc=1
check "scenario-fixtures" "$fx_rc" "evals/scenario-fixtures.sh failed to generate the S1-S9 fixture repos"

# Benchmark scorer on the sample backlog (3 of 5 defects found, 3 of 4 rows relevant)
bench=$(sh evals/score-backlog.sh evals/fixture-defects/sample-backlog.md 2>&1)
bench_ok=0
printf '%s\n' "$bench" | grep -qF 'RECALL 3/5' || bench_ok=1
printf '%s\n' "$bench" | grep -qF 'PRECISION 3/4' || bench_ok=1
check "benchmark-scorer" "$bench_ok" "score-backlog.sh did not print RECALL 3/5 and PRECISION 3/4"

# Scorer exits 1 when the answer key is missing
sh evals/score-backlog.sh evals/fixture-defects/sample-backlog.md "$root/missing.tsv" >/dev/null 2>&1
check "scorer-missing-key" "$([ "$?" -eq 1 ]; echo $?)" "score-backlog.sh did not exit 1 for a missing answer key"

# One backlog row satisfies only one expected row
printf '%s\n' '| IC-001 | P1 | 4.0 | Stability | readFileSync and JSON.parse in handler | app.js:9 | S | proposed | 001 |' > "$root/one.md"
sh evals/score-backlog.sh "$root/one.md" 2>/dev/null | grep -q '^RECALL 1/5$'
check "scorer-one-to-one" "$?" "score-backlog.sh let one row satisfy two expected rows"

# An invalid answer key row makes the scorer exit 1
printf 'id\tdimension\tfile\tkeyword\nD0\tSecurity\tdb.js\tsql\nD1\tSecurity\tdb.js\t\n' > "$root/badkey.tsv"
sh evals/score-backlog.sh evals/fixture-defects/sample-backlog.md "$root/badkey.tsv" >/dev/null 2>&1
check "scorer-invalid-key" "$([ "$?" -eq 1 ]; echo $?)" "score-backlog.sh did not exit 1 for an invalid answer key row"

# A known-true extra defect counts for precision, not for recall
cp evals/fixture-defects/sample-backlog.md "$root/extras.md"
printf '%s\n' '| IC-005 | P2 | 2.0 | UX & accessibility | No viewport meta tag | index.html:4 | S | proposed | 001 |' >> "$root/extras.md"
sh evals/score-backlog.sh "$root/extras.md" 2>/dev/null | tr '\n' ' ' | grep -q 'RECALL 3/5 PRECISION 4/5'
check "scorer-extras" "$?" "score-backlog.sh did not count a known-true extra row as relevant"

# A keyword that appears only in the "; std:" tail of a row is not a hit
printf '%s
' '| IC-001 | P1 | 4.0 | Security | Weak input handling | db.js:3; std: none: judgement sql inject; goal: none | S | proposed | 001 |' > "$root/tail.md"
sh evals/score-backlog.sh "$root/tail.md" 2>/dev/null | grep -q '^RECALL 0/5$'
check "scorer-std-tail" "$?" "score-backlog.sh counted a keyword that appears only in the std: tail as a hit"

# Band consistency: each main-table row's Pri matches its Score, Dimension and Evidence per references/scoring.md.
# band_bad <BACKLOG.md> prints "<ID> <reason>" for each row that breaks a band; rows with Status done/rejected/stale/blocked
# or Evidence "deferred twice" are skipped. Columns are counted from the end too, so an escaped "\|" in Evidence does not shift them.
band_bad() {
	awk -F'|' '
		function trim(s) { gsub(/^ +| +$/, "", s); return s }
		/^\| IC-/ {
			id = trim($2); pri = trim($3); score = trim($4); dim = trim($5)
			ev = ""; for (i = 7; i <= NF - 4; i++) ev = ev "|" $i
			effort = trim($(NF - 3)); status = tolower(trim($(NF - 2))); lev = tolower(ev)
			if (status ~ /^(done|rejected|stale|blocked)/ || lev ~ /deferred twice/) next
			if (score !~ /^[0-9]+(\.[0-9]+)?$/) { print id " score is not numeric"; next }
			if (effort !~ /^[SML]$/) print id " effort is not S, M or L"
			s = score + 0
			secsta = (dim == "Security" || dim == "Stability")
			ovr = (lev ~ /(^|[^a-z])override([^a-z]|$)/ || index(lev, "needs investigation") > 0)
			if (pri == "P0") { if (!((s >= 8 && secsta) || ovr)) print id " P0 without score band or override" }
			else if (pri == "P1") { if (dim == "New features" || !((s >= 4 && s < 8) || (s >= 8 && !secsta))) print id " P1 does not match score " score " in " dim }
			else if (pri == "P2") { if (!((s >= 2 && s < 4) || (dim == "New features" && s >= 2))) print id " P2 does not match score " score }
			else if (pri == "P3") { if (s >= 2) print id " P3 but score " score " is not below 2.0" }
			else print id " unknown priority " pri
		}
	' "$1"
}
bc_bad=$(band_bad evals/fixture-defects/band-cases.md)
bc_ok=0
[ -z "$bc_bad" ] || bc_ok=1
bc_dir=$(mktemp -d)
sed 's/^| IC-101 | P0 |/| IC-101 | P2 |/' evals/fixture-defects/band-cases.md > "$bc_dir/wrong.md"
band_bad "$bc_dir/wrong.md" | grep -q '^IC-101 ' || bc_ok=1
rm -rf "$bc_dir"
check "backlog-band-consistency" "$bc_ok" "band-cases.md has a row off its band, or a wrong Pri was not reported"
# Real backlog: WARN lines only, never a failure
if [ -f docs/improvement/BACKLOG.md ]; then
	band_bad docs/improvement/BACKLOG.md | sed 's/^/WARN: /'
fi

# A file name inside a longer one (a.sh in data.sh) is not a hit; a.sh:3 is
printf 'id\tdimension\tfile\tkeyword\nD0\tSecurity\ta.sh\tsql\n' > "$root/decoy.tsv"
printf '%s\n' '| IC-001 | P1 | 4.0 | Security | Raw SQL | data.sh:3 | S | proposed | 001 |' > "$root/decoy-data.md"
printf '%s\n' '| IC-001 | P1 | 4.0 | Security | Raw SQL | a.sh:3 | S | proposed | 001 |' > "$root/decoy-a.md"
decoy_ok=0
sh evals/score-backlog.sh "$root/decoy-data.md" "$root/decoy.tsv" 2>/dev/null | grep -qx 'RECALL 0/1' || decoy_ok=1
sh evals/score-backlog.sh "$root/decoy-a.md" "$root/decoy.tsv" 2>/dev/null | grep -qx 'RECALL 1/1' || decoy_ok=1
check "scorer-substring-decoy" "$decoy_ok" "score-backlog.sh counted data.sh as a.sh, or missed a.sh:3"

if [ "$fails" -eq 0 ]; then
	if [ -n "$skips" ]; then echo "CHECK: PASS (skipped:$skips)"; else echo "CHECK: PASS"; fi
	exit 0
fi
echo "CHECK: FAIL"
exit 1
