# PRD: cycle 006 - close the open backlog

Branch: `improve/cycle-006` (from master at b7fd284). Repo root = `/Users/bagushariwijaya/Downloads/improvement-cycle/.claude/worktrees/improvement-cycle-a60122`.

## Goal

Close the 11 open backlog items that can be done in a session (IC-037..IC-047), release 2.4.0 (IC-048), and record IC-019 as blocked.

## Non-goals

- No new audit (the user asked to execute the open backlog only).
- No change under `evals/fixture-defects/` except the new file `extras.tsv`.
- IC-019 (manual scenarios S1-S10) is not executed: each scenario needs a fresh interactive session with a human answering the phase 3 question; a subagent cannot answer for the user.

## Global rules for every task

- One commit per item, message `improve(<dimension>): <title>` given per task; body optional; trailer line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commit only the files named in the task.
- Verify before commit: `sh evals/check-skill.sh 2>&1 | tail -n 3` must end with `CHECK: PASS`, plus the task's own check.
- Skill text is English, plain sentences, no new Claude-only tool names outside `references/harnesses.md` (check `harness-neutral`).

## Tasks

### T1 IC-045 audit guard parses JSON with one node start
Files: `hooks/audit-guard.sh`.
- Replace the two `node -e` calls (lines 12-15 and 34-35) with ONE node call made before the file-tool branch. It prints three lines: tool name, file path (file_path or notebook_path), and the command. Only strings are printed; anything else becomes empty. Parse errors print nothing. In node, tool and path go through `.replace(/\n/g," ")` and the command through `.replace(/\n/g,";")`, so each value stays on its own line and the command is always line 3.
- Shell (use `$(`): `tool=$(printf '%s\n' "$info" | sed -n 1p)`, `path=$(printf '%s\n' "$info" | sed -n 2p)`, `cmd=$(printf '%s\n' "$info" | sed -n '3,$p')`.
- The sed fallback (no node) stays as it is for tool/path and for cmd.
- The `[ -n "$cmd" ] || cmd=$input` line and everything after line 39 stay unchanged.
Verify: `sh evals/check-skill.sh 2>&1 | grep -E 'audit-guard|CHECK'` shows `PASS audit-guard` and `CHECK: PASS`; `grep -c 'node -e' hooks/audit-guard.sh` prints 1.
Commit: `improve(performance): audit guard starts node once per call`.

### T2 IC-043 one-to-one benchmark matching and answer-key validation
Files: `evals/score-backlog.sh`, `evals/check-skill.sh`, `evals/README.md`.
- Read the answer key with `awk -F'\t'` (not `IFS` read, which collapses empty fields). Skip the header row (`id` in column 1) and blank lines. A row with fewer than 4 fields, an empty column 3 (file) or an empty column 4 (keyword) is invalid: print `error: invalid answer key row <n>: <row>` to stderr and exit 1. awk writes the validated rows to `$tmp/key`; the recall loop and the precision loop both read `$tmp/key`.
- Recall is one-to-one: walk expected rows in order; each expected row takes the first backlog row that names its file, matches its keyword (`grep -qiE`), and is not yet taken. A taken row cannot satisfy another expected row.
- Precision rule is unchanged in this task: a row is relevant when it matches any expected row (file + keyword).
- Output format unchanged: `RECALL h/n`, `PRECISION r/rows`, exit 0.
- check-skill.sh: add two checks after `scorer-missing-key`. Write the test files under the existing `$root` directory; add no `mktemp` and no `trap` (a second trap would override the `trap 'rm -rf "$root"' EXIT` of the Installer checks block):
  - `scorer-one-to-one`: backlog with one row `| IC-001 | P1 | 4.0 | Stability | readFileSync and JSON.parse in handler | app.js:9 | S | proposed | 001 |` scored against the default key prints `RECALL 1/5`.
  - `scorer-invalid-key`: this key, written with `printf 'id\tdimension\tfile\tkeyword\nD0\tSecurity\tdb.js\tsql\nD1\tSecurity\tdb.js\t\n' > "$root/badkey.tsv"`, makes the scorer exit 1.
- evals/README.md: add one bullet per new check in the check list.
Verify: check-skill shows `PASS benchmark-scorer`, `PASS scorer-one-to-one`, `PASS scorer-invalid-key`, `CHECK: PASS`; `sh evals/score-backlog.sh evals/fixture-defects/sample-backlog.md` still prints `RECALL 3/5` and `PRECISION 3/4`.
Commit: `improve(code quality & tests): one-to-one benchmark matching and answer-key validation`.

### T3 IC-042 known-true extra defects for benchmark precision
Files: `evals/fixture-defects/extras.tsv` (new), `evals/score-backlog.sh`, `evals/check-skill.sh`, `evals/README.md`. Do not touch `evals/scenarios.md`.
- extras.tsv, same 4 tab-separated columns and header as expected.tsv. Create it with exactly this command (columns are separated by a tab, written `\t`; the dimension name contains spaces, so never type it by hand):
  `printf 'id\tdimension\tfile\tkeyword\nE1\tStability\tapp.js\tbody (size|limit)|limit|unbounded|payload|too large\nE2\tSecurity\tapp.js\theader|helmet|csp\nE3\tObservability & ops\tapp.js\tlogging|logger|console\.log|structured log|request log\nE4\tUX & accessibility\tindex.html\tviewport\nE5\tDX/CI-CD/dependencies\tpackage.json\tlockfile|package-lock|lock file|continuous integration|github actions|(^|[^a-z])ci([^a-z]|$)\n' > evals/fixture-defects/extras.tsv`
- score-backlog.sh: optional third argument `[extras.tsv]`; default `evals/fixture-defects/extras.tsv` when the default key is used, none when a custom key is given without a third argument. Extras are validated like the key. A backlog row is relevant when it matches an expected row or an extras row. Extras never count toward recall. Usage lines name the third argument.
- check-skill.sh: add `scorer-extras`: a backlog with the sample rows plus `| IC-005 | P2 | 2.0 | UX & accessibility | No viewport meta tag | index.html:4 | S | proposed | 001 |` prints `PRECISION 4/5` and `RECALL 3/5`. `benchmark-scorer` must still pass (sample backlog has no extras row, stays `PRECISION 3/4`).
- evals/README.md: document extras.tsv and the new check.
Verify: check-skill `CHECK: PASS` with `PASS scorer-extras`.
Commit: `improve(code quality & tests): known-true extra defects count as relevant in benchmark precision`.

### T4 IC-037 dedupe drops findings that match a rejected item
Files: `skills/improvement-cycle/references/scoring.md`.
In `## Dedupe`, after the `Status done` bullet, insert:
`- Status \`rejected\` with the same key: drop the finding (the user declined it permanently). List its ID in the cycle report's "Blocked / deferred" table with Status \`rejected\` and Reason \`rejected earlier\`. Only new evidence of a different problem creates a new item.`
Commit: `improve(new features): dedupe drops findings that match a rejected item`.

### T5 IC-040 refuted findings count in the precision ledger
Files: `skills/improvement-cycle/references/scoring.md`, `skills/improvement-cycle/templates/cycle-report.md`.
- scoring.md `## Precision`, after "Deferred items count as shown, not acted, until picked.", insert: `Findings dropped by the refute pass count as shown and not acted for their dimension (they cost an audit and a critic run without yielding an item).`
- cycle-report.md `## Precision` intro line: append ` Refuted findings count as shown, not acted.`
Commit: `improve(new features): refuted findings count in the precision ledger`.

### T6 IC-038 phase 0 seeds the Recommended set from Next-cycle candidates
Files: `skills/improvement-cycle/SKILL.md`.
- Phase 0 step 1: after "read it and the latest cycle report." insert ` Note the IDs named in that report's "Next-cycle candidates" section.`
- Phase 3 step 2: change "chosen by priority, with a mix across dimensions when priorities are close;" to "chosen by priority, with a mix across dimensions when priorities are close and, among close priorities, the open IDs noted from the previous report's Next-cycle candidates first;"
Commit: `improve(new features): phase 0 reads next-cycle candidates to seed the recommended set`.

### T7 IC-041 read-only "show backlog" status view
Files: `skills/improvement-cycle/SKILL.md`, `README.md`.
- SKILL.md: new section directly before `## Phase 0 - Load state and baseline`:
  ```
  ## Status view (read-only)

  If the request only asks to see the backlog ("show backlog", "backlog status", "tampilkan backlog", "status backlog", "masih ada backlog"), run no phase. Find the state as in phase 0 step 0, read `BACKLOG.md` as data, and show: counts per status, counts of open items (`proposed`, `deferred`, `picked`, `in-progress`, `blocked`) per priority, and a table of the open items (ID, priority, dimension, title, effort, status), highest priority first. Write nothing, create no marker, run no baseline. If no BACKLOG.md exists, say so and offer a plain run.
  ```
- SKILL.md description: make exactly this edit `"apa yang perlu diperbaiki".` -> `"apa yang perlu diperbaiki", "tampilkan backlog".` and add `show the current backlog,` after `continue a previous improvement cycle,`. Keep it at most 1024 chars (`description-length` check).
- README.md Usage: add bullet after the Resume bullet: `- Status: "show backlog" (or "tampilkan backlog") prints open items and counts without running an audit`.
Commit: `improve(new features): read-only show-backlog status view`.

### T8 IC-044 group (b) gets shell evidence and a read-only fallback
Files: `skills/improvement-cycle/SKILL.md`, `skills/improvement-cycle/references/harnesses.md`.
- SKILL.md phase 1 group (b) bullet: after "(cheap model);" insert " before launching it, run the read-only shell evidence commands for its FOCUS dimensions from `dimensions.md` yourself (for example lockfile and CI file checks, test-file counts, large-file and TODO counts) and paste their trimmed output into its brief, as for group (a);". Keep the rest.
- harnesses.md Claude Code note (a): change "Groups (b) and (c) and the new-idea Step 1 summary use `Explore` model `haiku`." to "Groups (b) and (c) and the new-idea Step 1 summary use `improvement-cycle:auditor` model `haiku` (read-only tools, no shell); fallback `Explore` model `haiku`, and tell the user that the fallback has a shell and the read-only rule is then prose only."
Commit: `improve(code quality & tests): group b gets shell evidence and a read-only auditor`.

### T9 IC-047 carried-over ideas keep their full record
Files: `skills/improvement-cycle/references/new-idea.md`, `skills/improvement-cycle/SKILL.md`.
- new-idea.md `## Output`, BACKLOG bullet: append ` Append \`record: cycles/<report file>#<IC-ID>\` to Evidence so the full record can be found after later cycles.`
- new-idea.md `## Output`, cycle report bullet: the `## New ideas` block for each idea starts with a heading line `### <IC-ID> <title>`.
- SKILL.md phase 4 step 2: add a new first bullet at the start of step 2's list: `- For a \`proposal\` row whose Evidence names \`record: cycles/<file>#<IC-ID>\`, read that block from that report first and use its first slice and verify command; execute only the first slice.`
Commit: `improve(new features): carried-over ideas keep their full record`.

### T10 IC-039 archive old done/rejected/stale backlog rows
Files: `skills/improvement-cycle/templates/backlog.md`, `skills/improvement-cycle/references/scoring.md`, `skills/improvement-cycle/SKILL.md`, `evals/check-skill.sh` only if `template-sections`/`template-fields` needs it (it should not).
- templates/backlog.md: after the main table and before `## Status legend`, add:
  ```
  ## Archive

  When the main table has more than 40 rows, move rows with status `done`, `stale` or `rejected` whose Cycle is at least 2 cycles before the current one here, unchanged and in ID order. Archived rows keep their IDs, are never re-proposed, and still count for dedupe.

  | ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |
  |----|-----|-------|-----------|-------|----------|--------|--------|-------|
  ```
- scoring.md `## Dedupe` first paragraph: append ` Match against the main table and the Archive table of BACKLOG.md.`
- SKILL.md phase 6 step 1: after "and the cycle column." insert " Apply the Archive rule in `templates/backlog.md`."
Commit: `improve(new features): archive old done, stale and rejected backlog rows`.

### T11 IC-046 fix the cycle 002 After-metrics row
Files: `docs/improvement/cycles/002-2026-11-17.md`.
- Line 114: delete the trailing extra cell ` +12 (hooks x2, LICENSE, score-backlog.sh, fixture-defects x7, PRD) |` so the row has 4 cells and ends with `+13 (hooks x2, LICENSE, score-backlog.sh, fixture-defects x7, PRD, this report) |`.
Verify: `awk -F'|' 'NR==114{print NF}' docs/improvement/cycles/002-2026-11-17.md` prints 6.
Commit: `improve(dx/ci-cd/dependencies): one delta cell in cycle 002 after-metrics row`.

### T12 IC-048 release 2.4.0
Files: `.claude-plugin/plugin.json`, `README.md`.
- version 2.3.0 -> 2.4.0 in plugin.json and the README `Version:` line.
- README changelog: new top line `- 2.4.0: audit guard covers Write, Edit, MultiEdit and NotebookEdit, resists simple bypasses and starts node once per call; CI on ubuntu and macOS with sh -n and shellcheck; installer replaces the old install only after a successful copy; scorer exits on a missing key, matches one-to-one, validates the key and counts known-true extras; cost Metrics line compared across cycles; dedupe drops rejected items; refuted findings count in the precision ledger; next-cycle candidates seed the recommended set; read-only show-backlog view; backlog archive; group b gets shell evidence and a read-only auditor; carried-over ideas keep their full record`
Verify: check-skill `PASS plugin-version`, `CHECK: PASS`.
Commit: `improve(dx/ci-cd/dependencies): release 2.4.0`.

## Acceptance

- `bash /Users/bagushariwijaya/.claude/orchestrator/-users-bagushariwijaya-downloads-improvement-cycle/verify.sh` prints `VERIFY: PASS`.
- check-skill PASS count = 38 + 3 (scorer-one-to-one, scorer-invalid-key, scorer-extras) = 41, 0 FAIL.
- 12 commits, one per task, on `improve/cycle-006`.

## Risks

- T1: a guard regression would block or allow wrong commands; the existing `audit-guard` cases cover both node and sed paths.
- T2/T3: changing scorer semantics could change `benchmark-scorer`; it must stay `RECALL 3/5`, `PRECISION 3/4`.
- T7: description length limit 1024 (now 658).

## Assumptions

- Release 2.4.0 is in scope: cycle 005 listed it as a next-cycle candidate and the release files must match (learned-map).
- IC-019 is recorded `blocked` (needs human-driven sessions), not executed.
