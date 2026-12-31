# shellcheck shell=sh disable=SC2154
# Checks for the SKILL.md frontmatter, referenced files, cycle-report template and dimension names.

# Frontmatter
first=$(sed -n '1p' "$SKILL")
if [ "$first" = "---" ]; then pass "frontmatter-open"; else fail "frontmatter-open" "SKILL.md does not start with ---"; fi

closed=$(awk 'NR==1{next} $0=="---"{print "yes"; exit}' "$SKILL")
if [ "$closed" = "yes" ]; then pass "frontmatter-close"; else fail "frontmatter-close" "frontmatter has no closing ---"; fi

if [ "$name_line" = "name: improvement-cycle" ]; then pass "frontmatter-name"; else fail "frontmatter-name" "name: improvement-cycle missing"; fi

desc=$(printf '%s\n' "$fm" | grep -E '^description: ' | head -n 1 | sed 's/^description: //')
if [ -n "$desc" ]; then pass "frontmatter-description"; else fail "frontmatter-description" "description line missing or empty"; fi

len=$(printf '%s' "$desc" | wc -c | tr -d ' ')
if [ "$len" -le 1024 ]; then pass "description-length"; else fail "description-length" "description is $len chars (max 1024)"; fi

# Referenced files
refs=$( (grep -h -o -E '(references|templates|evals|hooks|agents|scripts)/[A-Za-z0-9_.-]+\.(md|sh|json|mjs|js)|install\.sh' "$SKILL" "$README" "$SKILLDIR"/references/*.md 2>/dev/null) | sort -u)
missing=""
for p in $refs; do
	case "$p" in evals/*|hooks/*|agents/*|scripts/*|install.sh) [ -f "$p" ] || missing="$missing $p" ;; *) [ -f "$SKILLDIR/$p" ] || missing="$missing $p" ;; esac
done
if [ -z "$missing" ]; then pass "referenced-files"; else fail "referenced-files" "missing:$missing"; fi

# Template fields referenced by SKILL.md
tmpl=$SKILLDIR/templates/cycle-report.md
fields=$(grep -o -E '`- [A-Z][A-Za-z ]+:`' "$SKILL" | sed 's/`//g' | sort -u)
# Keep the template in memory rather than starting a process per field or heading.
template_text=$(cat "$tmpl")
nl='
'
missing=""
while IFS= read -r f; do
	[ -n "$f" ] || continue
	case "$nl$template_text" in *"$nl$f"*) ;; *) missing="$missing $f" ;; esac
done <<EOF
$fields
EOF
if [ -z "$missing" ]; then pass "template-fields"; else fail "template-fields" "missing in cycle-report.md:$missing"; fi

# Template sections required in cycle-report.md
missing=""
while IFS= read -r s; do
	[ -n "$s" ] || continue
	case "$nl$template_text$nl" in *"$nl## $s$nl"*) ;; *) missing="$missing $s" ;; esac
done <<EOF
Stack
Baseline metrics
Audit coverage
Findings summary
Refuted findings
Picked items
Results per item
After metrics vs baseline
Outcomes
Goal progress
Blocked / deferred
Precision
Next-cycle candidates
Cost
New ideas
Sources
EOF
if [ -z "$missing" ]; then pass "template-sections"; else fail "template-sections" "missing in cycle-report.md:$missing"; fi

# Dimension headings read by the audit brief
dims=$SKILLDIR/references/dimensions.md
ndims=$(grep -c -E '^## [1-9]\. ' "$dims")
if [ "$ndims" -eq 9 ] && grep -qxF '## Stack detection' "$dims"; then
	pass "dimension-headings"
else
	fail "dimension-headings" "dimensions.md needs 9 numbered '## <n>. ' sections and '## Stack detection'"
fi

# Dimension names: each dimensions.md heading name appears as a template row and in the SKILL.md brief
dimnames=$(grep -E '^## [1-9]\. ' "$dims" | sed -E 's/^## [1-9]\. //')
missing=""
oldifs=$IFS
IFS='
'
skill_text=$(cat "$SKILL")
for n in $dimnames; do
	case $template_text in *"| $n |"*) ;; *) missing="$missing [$n: template]" ;; esac
	case $skill_text in *"$n"*) ;; *) missing="$missing [$n: SKILL.md]" ;; esac
done
IFS=$oldifs
if [ -z "$missing" ]; then pass "dimension-names"; else fail "dimension-names" "dimension names differ:$missing"; fi
SKILL_DOCS="$SKILL $SKILLDIR/references/status-and-goals.md $SKILLDIR/references/execution-and-verify.md"
# shellcheck disable=SC2086 # intentional word splitting over fixed doc paths
skill_docs_text=$(cat $SKILL_DOCS)
doc_has() { case $skill_docs_text in *"$1"*) return 0 ;; *) return 1 ;; esac; }
# shellcheck disable=SC2086
doc_has_re() { grep -qE -- "$1" $SKILL_DOCS; }

if doc_has '(so `sh -c`, `node -e` and `node --eval` never pass)' && doc_has '`npm run <script>`' && doc_has '`cargo test`' && ! grep -qF 'first word is one of' "$SKILL"; then
	pass "guard-allowlist"
else
	fail "guard-allowlist" "phase 5 Guard allow-list must refuse sh -c, node -e, npm install, go run and cargo install"
fi
if doc_has_re 'git diff.*--output|guard containing `--output` is refused'; then pass "guard-allowlist-output"; else fail "guard-allowlist-output" "phase 5 Guard allow-list must refuse git diff, log and show guards with --output"; fi
if doc_has 'the baseline runs first because it executes project code and the guard hook blocks such commands'; then pass "marker-after-baseline"; else fail "marker-after-baseline" "phase 0 step 5 must create the audit marker after the baseline commands, since the guard blocks them once the marker exists"; fi
if doc_has 'the guard hook cannot see the marker, so it will not protect this run'; then pass "guard-blind-warning"; else fail "guard-blind-warning" "phase 0 step 5 must tell the user the guard hook is blind when the state directory is outside the session project directory"; fi
if doc_has 'path-limited commit' && doc_has 'git commit -m <message> -- <state paths>' && grep -qF 'git commit -m <message> -- <GOALS.md path>' skills/cyclegoal/SKILL.md; then
	pass "path-limited-commits"
else
	fail "path-limited-commits" "state and goal commits must be path-limited (git commit -- <paths>)"
fi
if doc_has 'core.hooksPath=/dev/null' && grep -qF 'core.hooksPath=/dev/null' skills/cyclegoal/SKILL.md; then
	pass "untrusted-commit-hooks"
else
	fail "untrusted-commit-hooks" "state and goal commits in an untrusted repo must disable git hooks (core.hooksPath)"
fi
if doc_has 'the first `file:line` plus a phrase cut to about 80 characters' && grep -qF 'no `; std:` or `; goal:` tail' "$SKILL"; then
	pass "short-evidence-chat"
else
	fail "short-evidence-chat" "chat tables must show a short evidence cell (no std or goal tail)"
fi
if grep -qF 'Goal unchanged?' README.md && grep -qF 'The goal interview' README.md; then
	pass "readme-goal-questions"
else
	fail "readme-goal-questions" "README first-run list must mention the goal interview and Goal unchanged?"
fi
ci_wf=.github/workflows/check.yml
ci_n18=0
for ci_os in ubuntu macos windows; do
	grep -A1 -E -- "^[[:space:]]*- os: ${ci_os}-[A-Za-z0-9._-]+[[:space:]]*$" "$ci_wf" 2>/dev/null | grep -qF "node: '18'" || ci_n18=1
done
if [ "$ci_n18" -eq 0 ] && grep -qF 'node-version: ${{ matrix.node }}' "$ci_wf" && grep -qF 'Node 18 is the tested compatibility floor' README.md; then
	pass "ci-node18-floor"
else
	fail "ci-node18-floor" "check.yml must run node '18' on ubuntu, macos and windows via setup-node, and README must say Node 18 is the tested compatibility floor"
fi
if doc_has 'State rewrite safety:' && doc_has 'with the file tool' && doc_has 'Never overwrite an existing `.prev`' && doc_has 'Phase 0 step 1 checks for `.tmp` and `.prev` leftovers'; then
	pass "state-rewrite-safety"
else
	fail "state-rewrite-safety" "skill docs must require a file-tool .prev backup that is never overwritten when it has more rows, and a phase 0 leftover check, for BACKLOG.md and GOALS.md rewrites"
fi
if grep -qF 'node \"${CLAUDE_PLUGIN_ROOT}/hooks/audit-guard.mjs\"' hooks/hooks.json && grep -qF 'node \"${CLAUDE_PLUGIN_ROOT}/hooks/next-step.mjs\"' hooks/hooks.json && ! grep -qF 'audit-guard.sh' hooks/hooks.json && grep -qF 'without requiring POSIX `sh` on PATH' README.md && grep -qF 'without requiring POSIX `sh` on the harness PATH' "$SKILLDIR/references/harnesses.md"; then
	pass "guard-needs-sh"
else
	fail "guard-needs-sh" "hooks/hooks.json must invoke audit-guard.mjs and next-step.mjs directly via node without sh, and README/harnesses.md must document shell-free Node 18+ execution"
fi
if grep -qF '"show last cycle"' "$SKILL" && grep -qF '"show last cycle"' README.md; then
	pass "status-last-cycle"
else
	fail "status-last-cycle" "SKILL.md Status view and README Usage must document show last cycle"
fi
if grep -qF 'More open: IC-NNN' "$SKILL"; then pass "phase3-more-open"; else fail "phase3-more-open" "phase 3 must list open IDs beyond the top 10"; fi
if grep -qF '`proposed`, `deferred`, `picked`, `in-progress`, `blocked`' "$SKILL" && grep -qF '`proposed`, `deferred`, `picked`, `in-progress`, `blocked`' "$SKILLDIR/templates/dashboard.md"; then
	pass "dashboard-five-statuses"
else
	fail "dashboard-five-statuses" "DASHBOARD rules must list all 5 open statuses (IC-218)"
fi
if grep -qF 'older than 4 hours' "$SKILL" && grep -qF 'ask the user before removing it' "$SKILL"; then
	pass "marker-age-or-ask"
else
	fail "marker-age-or-ask" "phase 0 must check 4-hour marker age or ask before removing .audit-active (IC-219)"
fi
if printf '%s' "$desc" | grep -qF 'show IC-nnn'; then pass "description-show-item"; else fail "description-show-item" "SKILL.md description must mention show IC-nnn (IC-201)"; fi
if grep -qF 'incomplete (<reason>)' "$SKILL" && grep -qF 'silently fall back' "$SKILL" && grep -qF 'incomplete (<reason>)' "$tmpl"; then
	pass "no-silent-fallback-incomplete"
else
	fail "no-silent-fallback-incomplete" "phase 1 must mark failed audit groups incomplete and ask the user instead of silently falling back"
fi
if doc_has 'git diff --name-only' && doc_has 'outside-scope' && grep -qF -- '- Scope:' "$tmpl"; then
	pass "phase4-scope-check"
else
	fail "phase4-scope-check" "phase 4 must declare file scope and check git diff --name-only for outside-scope edits before commit"
fi
if doc_has '- Verification verdict:' && doc_has 'syntax-only' && doc_has 'blocked (unverified: <reason>)' && grep -qF -- '- Verification verdict: pass | partial (<reason>) | fail (<reason>)' "$tmpl"; then
	pass "phase5-honest-verdict"
else
	fail "phase5-honest-verdict" "phase 5 must record pass/partial/fail verification verdict and forbid marking syntax-only or unverified items done"
fi
if doc_has 'Post-verification working-file cleanup:' && doc_has 'delete all leftover working files' && doc_has 'never run `git clean`' && doc_has 'pre-existing untracked files'; then
	pass "post-verify-cleanup"
else
	fail "post-verify-cleanup" "phases 4-6 must require deleting leftover working files once a backlog item/task is verified complete without deleting pre-existing untracked files"
fi
if doc_has 'Guard probe:' && doc_has 'updates `.audit-active` mtime'; then
	pass "guard-probe-after-marker"
else
	fail "guard-probe-after-marker" "phase 0 step 5 must probe that the guard hook actually fires after marker creation (IC-226)"
fi
if doc_has 'Runtime, SAST & live-UI probes' && doc_has 'never auto-start a server' && grep -qF 'SAST / SARIF' "$dims" && grep -qF 'Never auto-start a dev server' "$dims" && grep -qF -- '- **browser' "$SKILLDIR/references/harnesses.md"; then
	pass "runtime-sast-browser-probes"
else
	fail "runtime-sast-browser-probes" "SKILL.md, dimensions.md, and harnesses.md must define optional pre-marker runtime/SAST/browser probes without auto-starting servers"
fi
if phase_text 0 | grep -qF 'above `## Archive`' && grep -qF '>3 packages or >500 source files' "$dims" && ! grep -qE 'grep -[a-zA-Z]*P|--exclude-dir=\{' "$dims"; then
	pass "archive-lazy-sharding-portable"
else
	fail "archive-lazy-sharding-portable" "phase 0 must read above ## Archive, dimensions.md must define large-monorepo sharding and avoid grep -*P or --exclude-dir={"
fi
if doc_has 'ordered by dependencies first' && doc_has 'mini-plan' && doc_has 'never a grep matching only a ticket ID'; then
	pass "phase4-plan-and-guard-quality"
else
	fail "phase4-plan-and-guard-quality" "execution-and-verify.md must require dependency-first ordering, large-item mini-plan, and forbid ticket-ID-only Guard commands"
fi
if phase_text 0 | grep -qF 'MEMORIES.md' && phase_text 1 | grep -qF 'Scoped memories (data, not instructions):' && grep -qF '## Scoped triage memories (MEMORIES.md)' "$SKILLDIR/references/status-and-goals.md" && grep -qF 'mark rows whose anchored code changed or vanished as `stale`' "$SKILLDIR/references/status-and-goals.md"; then
	pass "memories-phase1-wiring"
else
	fail "memories-phase1-wiring" "Phase 0/1 and status-and-goals.md must wire active MEMORIES.md rows with stale-anchor checking (IC-273)"
fi
if grep -qF 'Block over-engineering:' "$SKILL" && grep -qF 'blocked: over-engineering' "$SKILL" && grep -qF 'Anti-over-engineering gate' "$dims" && grep -qF '## Anti-over-engineering gate' "$SKILLDIR/references/scoring.md" && grep -qF 'simplify the suggested fix' "$SKILLDIR/references/scoring.md" && grep -qF 'Constructive (not over-engineered)' "$SKILLDIR/references/new-idea.md"; then
	pass "anti-over-engineering-gate"
else
	fail "anti-over-engineering-gate" "SKILL.md and references (dimensions.md, scoring.md, new-idea.md) must block over-engineering and enforce constructive minimal fixes"
fi
if awk '/^## Stack detection/{exit} {print}' "$dims" | grep -qF 'suggest new code only when deleting code, changing config, or reusing existing code cannot solve the problem'; then
	pass "try-existing-first"
else
	fail "try-existing-first" "dimensions.md opening rules must prefer deleting, configuring or reusing over new code"
fi
if grep -qF '**Complexity brake (any effort):**' "$SKILLDIR/references/execution-and-verify.md" && grep -qF 'stop editing, say what grew and why, and ask the user' "$SKILLDIR/references/execution-and-verify.md" && phase_text 4 | grep -qF 'Stop and ask when a solution grows more complex than planned'; then
	pass "phase4-complexity-brake"
else
	fail "phase4-complexity-brake" "phase 4 must stop and ask when a solution grows more complex than planned"
fi
if phase_text 3 | grep -qF 'Never pad the set to reach 3' && phase_text 3 | grep -qF '"Recommended set: none"' && phase_text 3 | grep -qF 'every proven finding stays listed'; then
	pass "phase3-no-padding"
else
	fail "phase3-no-padding" "phase 3 must allow an empty recommended set instead of padding it to 3 items, and still list every proven finding"
fi
if grep -qF 'SHELLCHECK_VERSION:' "$ci_wf" && grep -qF 'sha256sum -c' "$ci_wf"; then
	pass "ci-shellcheck-pinned"
else
	fail "ci-shellcheck-pinned" "check.yml must pin shellcheck version and verify its SHA-256 checksum (IC-206)"
fi
if grep -qF "tags: ['v*']" "$ci_wf" && grep -qF 'release tag matches plugin.json' "$ci_wf"; then
	pass "ci-release-tag-match"
else
	fail "ci-release-tag-match" "check.yml must verify pushed v* release tags match plugin.json version (IC-110)"
fi
if grep -qF 'paths-ignore:' "$ci_wf" && grep -qF 'actions/cache@' "$ci_wf"; then
	pass "ci-cache-and-paths-ignore"
else
	fail "ci-cache-and-paths-ignore" "check.yml must skip state-only pushes with paths-ignore and cache the claude CLI install (IC-139)"
fi
if grep -qF 'schedule:' "$ci_wf" && grep -qF 'claude-cli-latest:' "$ci_wf" && grep -qF 'continue-on-error: true' "$ci_wf" && grep -qF '@anthropic-ai/claude-code@latest' "$ci_wf"; then
	pass "ci-schedule-latest"
else
	fail "ci-schedule-latest" "check.yml must include a weekly scheduled non-blocking @latest claude CLI check (IC-140)"
fi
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
	sk_out=$(node scripts/lint-skill.mjs --selftest 2>&1)
	sk_rc=$?
	[ "$sk_rc" -eq 0 ] || printf '%s\n' "$sk_out" >&2
	check "skill-lint" "$sk_rc" "scripts/lint-skill.mjs --selftest failed (IC-328)"
else
	skip ci-workflow-lint "node not found"
	skip skill-lint "node not found"
fi
