# shellcheck shell=sh disable=SC2154,SC2319
# Checks for the SKILL.md frontmatter, referenced files, cycle-report template and dimension names.

# Frontmatter
first=$(sed -n '1p' "$SKILL")
check "frontmatter-open" "$([ "$first" = "---" ]; echo $?)" "SKILL.md does not start with ---"

closed=$(awk 'NR==1{next} $0=="---"{print "yes"; exit}' "$SKILL")
check "frontmatter-close" "$([ "$closed" = "yes" ]; echo $?)" "frontmatter has no closing ---"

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
SKILL_DOCS="$SKILL $SKILLDIR/references/status-and-goals.md $SKILLDIR/references/execution-and-verify.md"
# shellcheck disable=SC2086 # intentional word splitting over fixed doc paths
doc_has() { grep -qF -- "$1" $SKILL_DOCS; }
# shellcheck disable=SC2086
doc_has_re() { grep -qE -- "$1" $SKILL_DOCS; }

check "guard-allowlist" "$(doc_has '(so `sh -c`, `node -e` and `node --eval` never pass)' && doc_has '`npm run <script>`' && doc_has '`cargo test`' && ! grep -qF 'first word is one of' "$SKILL"; echo $?)" "phase 5 Guard allow-list must refuse sh -c, node -e, npm install, go run and cargo install"
check "guard-allowlist-output" "$(doc_has_re 'git diff.*--output|guard containing `--output` is refused'; echo $?)" "phase 5 Guard allow-list must refuse git diff, log and show guards with --output"
check "marker-after-baseline" "$(doc_has 'the baseline runs first because it executes project code and the guard hook blocks such commands'; echo $?)" "phase 0 step 5 must create the audit marker after the baseline commands, since the guard blocks them once the marker exists"
check "guard-blind-warning" "$(doc_has 'the guard hook cannot see the marker, so it will not protect this run'; echo $?)" "phase 0 step 5 must tell the user the guard hook is blind when the state directory is outside the session project directory"
check "path-limited-commits" "$(doc_has 'path-limited commit' && doc_has 'git commit -m <message> -- <state paths>' && grep -qF 'git commit -m <message> -- <GOALS.md path>' skills/cyclegoal/SKILL.md; echo $?)" "state and goal commits must be path-limited (git commit -- <paths>)"
check "untrusted-commit-hooks" "$(doc_has 'core.hooksPath=/dev/null' && grep -qF 'core.hooksPath=/dev/null' skills/cyclegoal/SKILL.md; echo $?)" "state and goal commits in an untrusted repo must disable git hooks (core.hooksPath)"
check "short-evidence-chat" "$(doc_has 'the first `file:line` plus a phrase cut to about 80 characters' && grep -qF 'no `; std:` or `; goal:` tail' "$SKILL"; echo $?)" "chat tables must show a short evidence cell (no std or goal tail)"
check "readme-goal-questions" "$(grep -qF 'Goal unchanged?' README.md && grep -qF 'The goal interview' README.md; echo $?)" "README first-run list must mention the goal interview and Goal unchanged?"
ci_wf=.github/workflows/check.yml
ci_n18=0
for ci_os in ubuntu-latest macos-latest windows-latest; do
	grep -A1 -F -- "- os: $ci_os" "$ci_wf" 2>/dev/null | grep -qF "node: '18'" || ci_n18=1
done
check "ci-node18-floor" "$([ "$ci_n18" -eq 0 ] && grep -qF 'node-version: ${{ matrix.node }}' "$ci_wf" && grep -qF 'Node 18 is the tested compatibility floor' README.md; echo $?)" "check.yml must run node '18' on ubuntu, macos and windows via setup-node, and README must say Node 18 is the tested compatibility floor"
check "state-rewrite-safety" "$(doc_has 'State rewrite safety:' && doc_has 'with the file tool' && doc_has 'Never overwrite an existing `.prev`' && doc_has 'Phase 0 step 1 checks for `.tmp` and `.prev` leftovers'; echo $?)" "skill docs must require a file-tool .prev backup that is never overwritten when it has more rows, and a phase 0 leftover check, for BACKLOG.md and GOALS.md rewrites"
check "guard-needs-sh" "$(grep -qF 'the guard hook does not run' README.md && grep -qF 'if `sh` is not on the harness PATH' "$SKILLDIR/references/harnesses.md"; echo $?)" "README Requirements and harnesses.md must say the guard hook needs sh on PATH"
check "status-last-cycle" "$(grep -qF '"show last cycle"' "$SKILL" && grep -qF '"show last cycle"' README.md; echo $?)" "SKILL.md Status view and README Usage must document show last cycle"
check "phase3-more-open" "$(grep -qF 'More open: IC-NNN' "$SKILL"; echo $?)" "phase 3 must list open IDs beyond the top 10"
check "phase3-precision-notice" "$(grep -qF 'precision rule lowered Confidence' "$SKILL"; echo $?)" "phase 3 must state when the precision rule lowered Confidence (IC-221)"
check "dashboard-five-statuses" "$(grep -qF '`proposed`, `deferred`, `picked`, `in-progress`, `blocked`' "$SKILL" && grep -qF '`proposed`, `deferred`, `picked`, `in-progress`, `blocked`' "$SKILLDIR/templates/dashboard.md"; echo $?)" "DASHBOARD rules must list all 5 open statuses (IC-218)"
check "marker-age-or-ask" "$(grep -qF 'older than 4 hours' "$SKILL" && grep -qF 'ask the user before removing it' "$SKILL"; echo $?)" "phase 0 must check 4-hour marker age or ask before removing .audit-active (IC-219)"
check "description-show-item" "$(printf '%s' "$desc" | grep -qF 'show IC-nnn'; echo $?)" "SKILL.md description must mention show IC-nnn (IC-201)"
check "no-silent-fallback-incomplete" "$(grep -qF 'incomplete (<reason>)' "$SKILL" && grep -qF 'silently fall back' "$SKILL" && grep -qF 'incomplete (<reason>)' "$tmpl"; echo $?)" "phase 1 must mark failed audit groups incomplete and ask the user instead of silently falling back"
check "phase4-scope-check" "$(doc_has 'git diff --name-only' && doc_has 'outside-scope' && grep -qF -- '- Scope:' "$tmpl"; echo $?)" "phase 4 must declare file scope and check git diff --name-only for outside-scope edits before commit"
check "phase5-honest-verdict" "$(doc_has '- Verification verdict:' && doc_has 'syntax-only' && doc_has 'blocked (unverified: <reason>)' && grep -qF -- '- Verification verdict: pass | partial (<reason>) | fail (<reason>)' "$tmpl"; echo $?)" "phase 5 must record pass/partial/fail verification verdict and forbid marking syntax-only or unverified items done"
check "guard-probe-after-marker" "$(doc_has 'Guard probe:' && doc_has 'updates `.audit-active` mtime'; echo $?)" "phase 0 step 5 must probe that the guard hook actually fires after marker creation (IC-226)"
check "ci-shellcheck-pinned" "$(grep -qF 'SHELLCHECK_VERSION:' "$ci_wf" && grep -qF 'sha256sum -c' "$ci_wf"; echo $?)" "check.yml must pin shellcheck version and verify its SHA-256 checksum (IC-206)"
check "ci-release-tag-match" "$(grep -qF "tags: ['v*']" "$ci_wf" && grep -qF 'release tag matches plugin.json' "$ci_wf"; echo $?)" "check.yml must verify pushed v* release tags match plugin.json version (IC-110)"
check "ci-cache-and-paths-ignore" "$(grep -qF 'paths-ignore:' "$ci_wf" && grep -qF 'actions/cache@' "$ci_wf"; echo $?)" "check.yml must skip state-only pushes with paths-ignore and cache the claude CLI install (IC-139)"
check "ci-schedule-latest" "$(grep -qF 'schedule:' "$ci_wf" && grep -qF 'claude-cli-latest:' "$ci_wf" && grep -qF 'continue-on-error: true' "$ci_wf" && grep -qF '@anthropic-ai/claude-code@latest' "$ci_wf"; echo $?)" "check.yml must include a weekly scheduled non-blocking @latest claude CLI check (IC-140)"
if grep -qF 'npm ci --prefix' "$ci_wf" && grep -qF -- '--ignore-scripts' "$ci_wf" && grep -qF '.github/claude-cli/package-lock.json' "$ci_wf" && [ -f .github/claude-cli/package-lock.json ] && ! grep -qE 'npm install .*@anthropic-ai/claude-code@2\.' "$ci_wf"; then
	pass "ci-claude-cli-hardened"
else
	fail "ci-claude-cli-hardened" "check.yml must install pinned claude CLI via npm ci --ignore-scripts with .github/claude-cli/package-lock.json (IC-137)"
fi
if command -v node >/dev/null 2>&1; then
	wf_out=$(node scripts/lint-workflow.mjs --selftest 2>&1)
	wf_rc=$?
	[ "$wf_rc" -eq 0 ] || printf '%s\n' "$wf_out" >&2
	check "ci-workflow-lint" "$wf_rc" "scripts/lint-workflow.mjs failed on .github/workflows/check.yml (IC-152)"
else
	skip ci-workflow-lint "node not found"
fi
