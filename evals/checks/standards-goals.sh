# shellcheck shell=sh disable=SC2154
# Checks for goal profile, standards table, staleness, cyclegoal skill and the plugin validator.

# Goal profile and standards basis
STD=$SKILLDIR/references/standards.md
dims_ok=0
for n in "Performance" "Security" "Stability" "New features" "UI" "UX & accessibility" "Code quality & tests" "DX/CI-CD/dependencies" "Observability & ops"; do
	grep -qxF "## $n" "$STD" 2>/dev/null || { dims_ok=1; dims_why="$dims_why $n"; }
done
check "standards-dimensions" "$dims_ok" "standards.md lacks a section for:${dims_why:-}"
wcag3_bad=$(grep -i 'WCAG 3' "$STD" 2>/dev/null | grep -vi 'never')
if grep -q 'verify before citing' "$STD" && grep -q 'none: judgement' "$STD" && [ -z "$wcag3_bad" ]; then
	pass "standards-unconfirmed"
else
	fail "standards-unconfirmed" "standards.md needs 'verify before citing', 'none: judgement', and every WCAG 3 line must say never"
fi
# standards.md table rules: data rows are "| " lines that are not the header or a separator
bad_cols=$(awk -F'|' '/^\| / && !/^\| Standard/ && !/^\|[-: |]*\|$/ && NF != 7 { print NR; exit }' "$STD" 2>/dev/null)
if [ -z "$bad_cols" ]; then pass "standards-columns"; else fail "standards-columns" "standards.md data row at line ${bad_cols:-?} does not have 5 cells"; fi
bad_status=$(awk -F'|' '/^\| / && !/^\| Standard/ && !/^\|[-: |]*\|$/ { s = $5; sub(/^ +/, "", s); if (s !~ /^(C|U|practice|convention|verify|none)/) { print NR; exit } }' "$STD" 2>/dev/null)
if [ -z "$bad_status" ]; then pass "standards-status-vocab"; else fail "standards-status-vocab" "standards.md Status cell at line ${bad_status:-?} is not C, U, practice, convention, verify or none"; fi
bad_cite=$(awk -F'|' '/^\| / && !/^\| Standard/ && !/^\|[-: |]*\|$/ { s = $5; sub(/^ +/, "", s); if (s ~ /^verify/ && $6 !~ /none: judgement/) { print NR; exit } }' "$STD" 2>/dev/null)
if [ -z "$bad_cite" ]; then pass "standards-verify-cite"; else fail "standards-verify-cite" "standards.md verify row at line ${bad_cite:-?} does not cite 'none: judgement'"; fi
# staleness: WARN only, never changes the exit status. Day arithmetic is done in awk
# (no GNU date -d, no BSD date -j), so it behaves the same on Linux, macOS and Windows.
std_age_days() { # std_age_days <YYYY-MM-DD> <YYYY-MM-DD>: whole days from the first to the second
	awk -v a="$1" -v b="$2" '
		function dn(s,  p, y, m, d) {
			split(s, p, "-"); y = p[1] + 0; m = p[2] + 0; d = p[3] + 0
			if (m < 3) { y--; m += 9 } else { m -= 3 }
			return 365 * y + int(y / 4) - int(y / 100) + int(y / 400) + int((153 * m + 2) / 5) + d
		}
		BEGIN { print dn(b) - dn(a) }'
}
std_extract_date() { # std_extract_date <file>: find 'Data verified <token>' on any line (not fixed line 3; IC-233)
	sed -n 's/.*Data verified \([^ .]*\).*/\1/p' "$1" 2>/dev/null | head -n 1
}
std_stale_warn() { # std_stale_warn <date> <today>: prints WARN when missing/unparseable or older than 180 days
	if ! printf '%s\n' "$1" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'; then
		echo "WARN: standards.md Data verified date missing or unparseable: ${1:-empty}"
		return 0
	fi
	if [ "$(std_age_days "$1" "$2")" -gt 180 ]; then
		echo "WARN: standards.md Data verified date is older than 180 days"
	fi
}
std_date=$(std_extract_date "$STD")
std_today=$(date +%Y-%m-%d)
std_stale_warn "$std_date" "$std_today"
printf '# Standards\n\n\n\nData verified 2020-01-01.\n' > "$root/std-moved.md"
if [ "$(std_age_days 2024-02-28 2024-03-01)" = 2 ] && [ "$(std_extract_date "$root/std-moved.md")" = "2020-01-01" ] && printf '%s\n' "$std_date" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' && [ -n "$(std_stale_warn "" "$std_today")" ] && [ -n "$(std_stale_warn "bad-date" "$std_today")" ] && [ -n "$(std_stale_warn 2020-01-01 "$std_today")" ] && [ -z "$(std_stale_warn "$std_today" "$std_today")" ]; then
	pass "standards-stale-warn"
else
	fail "standards-stale-warn" "std_stale_warn must extract Data verified from any line, warn on missing/unparseable or stale dates, stay silent for today and count days across a leap day"
fi
goals_ok=0
for f in "- Purpose:" "- Users:" "- Risk tier:" "- Must not fail:" "- Success measure:" "- Out of scope:" "- Constraints:" "## History"; do
	grep -qF -- "$f" "$SKILLDIR/templates/goals.md" 2>/dev/null || { goals_ok=1; goals_why="$goals_why $f"; }
done
check "goals-template-fields" "$goals_ok" "templates/goals.md lacks:${goals_why:-}"
if phase_text 0 | grep -q 'GOALS.md' && phase_text 1 | grep -q 'standards.md' && phase_text 1 | grep -q 'goal link' && grep -q 'none: judgement' "$SKILL"; then
	pass "skill-goals-standards"
else
	fail "skill-goals-standards" "SKILL.md must mention GOALS.md in phase 0, standards.md and goal link in phase 1, and none: judgement"
fi
if phase_text 1 | grep -q '^- standard:' && phase_text 1 | grep -q '^- goal link:'; then
	pass "skill-finding-fields"
else
	fail "skill-finding-fields" "SKILL.md phase 1 must contain lines '- standard:' and '- goal link:'"
fi
if grep -q '^## Goal anchoring' "$SKILLDIR/references/scoring.md" && grep -q 'can never reach P0 by score band' "$SKILLDIR/references/scoring.md" && grep -q 'baseline safety' "$SKILLDIR/references/scoring.md"; then
	pass "scoring-goals"
else
	fail "scoring-goals" "scoring.md needs '## Goal anchoring', the judgement-never-P0-by-score-band rule and 'baseline safety'"
fi
if grep -qxF -- '- Status: <confirmed | empty>' "$SKILLDIR/templates/goals.md"; then
	pass "goals-status"
else
	fail "goals-status" "templates/goals.md lacks the '- Status: <confirmed | empty>' line"
fi
if grep -qxF '## Targets' "$SKILLDIR/templates/goals.md" && grep -qxF '| ID | Target | Kind | Verify / Signal | Status | Evidence |' "$SKILLDIR/templates/goals.md"; then
	pass "goals-targets-template"
else
	fail "goals-targets-template" "templates/goals.md needs '## Targets' and '| ID | Target | Kind | Verify / Signal | Status | Evidence |'"
fi
if command -v node >/dev/null 2>&1; then
	bmcp_out=$(node scripts/backlog-mcp.mjs --selftest 2>&1)
	bmcp_rc=$?
	[ "$bmcp_rc" -eq 0 ] || printf '%s\n' "$bmcp_out" >&2
	check "backlog-mcp-selftest" "$bmcp_rc" "scripts/backlog-mcp.mjs --selftest failed"
elif [ "${CI:-}" = "true" ]; then
	check "backlog-mcp-selftest" 1 "node is required in CI (selftest would be skipped)"
else
	skip backlog-mcp-selftest "node not found"
fi

# Frontmatter keys limited to the open Agent Skills spec
bad_keys=$(printf '%s\n' "$fm" | grep -E '^[A-Za-z][A-Za-z0-9_-]*:' | sed 's/:.*//' | grep -vxE 'name|description|license|compatibility|metadata|allowed-tools')
if [ -z "$bad_keys" ]; then pass "frontmatter-keys"; else fail "frontmatter-keys" "frontmatter has keys outside the Agent Skills spec: $(printf '%s' "$bad_keys" | tr '\n' ' ')"; fi

# Second skill: cyclegoal (plugin only; install.sh copies just skills/improvement-cycle)
CG=skills/cyclegoal/SKILL.md
cg_fm=$([ -f "$CG" ] && awk 'NR==1{next} $0=="---"{exit} {print}' "$CG")
cg_name=$(printf '%s
' "$cg_fm" | grep -E '^name: ' | head -n 1)
cg_desc=$(printf '%s
' "$cg_fm" | grep -E '^description: ' | head -n 1 | sed 's/^description: //')
cg_keys=$(printf '%s
' "$cg_fm" | grep -E '^[A-Za-z][A-Za-z0-9_-]*:' | sed 's/:.*//' | grep -vxE 'name|description|license|compatibility|metadata|allowed-tools')
if [ -f "$CG" ] && [ "$cg_name" = "name: cyclegoal" ] && [ -n "$cg_desc" ] && [ "${#cg_desc}" -le 400 ] && [ -z "$cg_keys" ] && printf '%s
' "$cg_fm" | grep -qE '^license: .+' && grep -q 'GOALS.md' "$CG" && grep -q 'goals update' "$CG" && [ "$(wc -l < "$CG" | tr -d ' ')" -le 60 ]; then
	pass "cyclegoal-skill"
else
	fail "cyclegoal-skill" "skills/cyclegoal/SKILL.md missing, name not cyclegoal, description empty or over 400 chars, bad frontmatter keys, no license, no GOALS.md or 'goals update', or over 60 lines"
fi
main_desc=$(printf '%s\n' "$fm" | grep -E '^description: ' | head -n 1 | sed 's/^description: //')
if printf '%s' "$main_desc" | grep -qF '/cyclegoal' && ! printf '%s' "$main_desc" | grep -qE '"ubah tujuan"|"ganti goal"'; then
	pass "cyclegoal-desc-separation"
else
	fail "cyclegoal-desc-separation" "improvement-cycle description must yield to /cyclegoal and avoid duplicating cyclegoal-only triggers (IC-157)"
fi

if grep -q 'Goal edit flow' "$SKILL" && grep -q 'Goal edit flow' "$SKILLDIR/references/status-and-goals.md" && grep -q 'Goal edit flow' "$CG" && ! grep -qF 'Ask for changes as' "$SKILL" && ! grep -qF 'types `field: value`' "$SKILL"; then
	pass "goal-cards"
else
	fail "goal-cards" "goal questions must use the Goal edit flow (option questions), never typed field: value"
fi

if grep -q 'Open targets (data):' "$SKILL" \
	&& grep -q 'Goal status:' "$SKILL" \
	&& grep -q 'goal: G<n>' "$SKILLDIR/references/scoring.md" \
	&& grep -q 'Goal target evaluation' "$SKILLDIR/references/execution-and-verify.md" \
	&& grep -q 'Goal-partner wrap-up' "$SKILLDIR/references/execution-and-verify.md" \
	&& grep -q 'Success measure & Targets' "$SKILLDIR/references/status-and-goals.md"; then
	pass "goal-partner-loop"
else
	fail "goal-partner-loop" "goal-partner loop wiring missing across SKILL.md, scoring.md, status-and-goals.md, or execution-and-verify.md"
fi

if command -v node >/dev/null 2>&1; then
	goals_cli_out=$(node scripts/cycle-state.mjs goals --json 2>&1)
	goals_cli_rc=$?
	[ "$goals_cli_rc" -eq 0 ] || printf '%s\n' "$goals_cli_out" >&2
	check "cycle-state-goals" "$goals_cli_rc" "node scripts/cycle-state.mjs goals --json failed"
elif [ "${CI:-}" = "true" ]; then
	check "cycle-state-goals" 1 "node is required in CI"
else
	skip cycle-state-goals "node not found"
fi

# Plugin validator, only where the claude command exists
if command -v claude >/dev/null 2>&1; then
	pv_out=$(claude plugin validate . 2>&1)
	pv_rc=$?
	if [ "$pv_rc" -eq 0 ]; then
		pass "plugin-validate"
	else
		[ -z "$pv_out" ] || printf '%s\n' "$pv_out" >&2
		fail "plugin-validate" "claude plugin validate . failed"
	fi
else
	skip plugin-validate "claude command not found"
fi
