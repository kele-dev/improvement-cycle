# Improvement Cycle <NNN>

- Cycle: <NNN>
- Date: <YYYY-MM-DD>
- Branch: (set in phase 4; merge/push outcome recorded in phase 6)
- Focus: <dimensions | all>
- Options: <audit-only | max N items | incremental | new-idea | none>
- Base commit: <hash at audit time, n/a if not git>
- State location: <docs/improvement/ in the target repo | other absolute path chosen in phase 0>
- Budget: <open P0 n, open P1 n, reverts last cycle n | n/a (cycle 001)>
- Goal: <Purpose; Risk tier; Must not fail; X/Y targets met | empty (priorities are generic)> (<unchanged | changed: fields | new>)

## Stack

<languages, frameworks, package manager, CI, container, UI yes/no>

Commands used: test `<cmd>`, build `<cmd>`, lint `<cmd>`, typecheck `<cmd>`, audit `<cmd>`.

## Baseline metrics

| Metric | Value | Command |
|--------|-------|---------|
| Tests (pass/fail/skip) | | |
| Coverage | | |
| Lint warnings/errors | | |
| Type errors | | |
| Build status / time | | |
| Bundle / artifact size | | |
| Vulnerabilities (crit/high/med/low) | | |
| Outdated dependencies | | |

## Findings summary

Mark out-of-focus rows `out of focus`, no-UI rows `n/a`, and failed/unrun audit groups `incomplete (<reason>)`.

| Dimension | Findings | P0 | P1 | P2 | P3 |
|-----------|----------|----|----|----|----|
| Performance | | | | | |
| Security | | | | | |
| Stability | | | | | |
| New features | | | | | |
| UI | | | | | |
| UX & accessibility | | | | | |
| Code quality & tests | | | | | |
| DX/CI-CD/dependencies | | | | | |
| Observability & ops | | | | | |

## Refuted findings

| Temp ID | Dimension | Title | Reason |
|---------|-----------|-------|--------|

## Picked items

| ID | Dimension | Title | Chosen by user |
|----|-----------|-------|----------------|

## Results per item

### <IC-NNN> <title>
- Commit: <hash> `improve(<dimension>): <title>`
- Scope: <declared target files>
- Files changed: <actual files from git diff --name-only; note any approved outside-scope path>
- Verify: `<command>` -> <pass | partial (<reason>) | fail (<reason>)>
- Guard: `<the same verify command if it is a single repeatable command, else n/a>`. Not a bare `grep -c word file`: use `grep -qF '<distinctive phrase>' <file>` or a `sh`/`node` check script that asserts the expected count (the guard must be one plain command, so no pipes or `$(...)`).
- Status: done | blocked (<reason>)

## After metrics vs baseline

| Metric | Baseline | After | Delta |
|--------|----------|-------|-------|

Regressions and how they were handled: <none | description, fix or revert commit>
- Verification verdict: pass | partial (<reason>) | fail (<reason>)

## Goal progress

| Target | Kind | Before | After | Evidence | Remaining gap |
|--------|------|--------|-------|----------|---------------|

## Trend

Last 3 cycles including this one (fewer when there are fewer reports). Read the numbers from each report's Baseline metrics and from the open-by-priority counts in its `- Budget:` line; skip any `n/a` cell. Trend cell: an arrow plus a word, `↑ better`, `↓ worse` or `→ unchanged`, compared with the previous cycle in the table, so plain-text readers keep the direction.

| Metric | Cycle N-2 | Cycle N-1 | Cycle N | Trend |
|--------|-----------|-----------|---------|-------|
| Tests passing | | | | |
| Open P0 | | | | |
| Open P1 | | | | |
| Artifact size (lines) | | | | |

## Blocked / deferred

| ID | Status | Reason |
|----|--------|--------|

## Precision

Shown = items in the phase 3 table. Acted = shown items later picked. Action rate = acted / shown, cumulative over all cycles. Refuted findings count as shown, not acted.

| Dimension | Shown (this cycle) | Acted (this cycle) | Shown (all) | Acted (all) | Action rate (all) |
|-----------|--------------------|--------------------|-------------|-------------|-------------------|

## Next-cycle candidates

- <IC-NNN title, priority, why it is next>

## Cost

- Agents launched: <count and types; 0 (inline audit) when none>
- Tokens (from completion notices): <per agent and total; ? when no usage was shown>
- Duration: <approximate minutes>
- Metrics: agents=<N> tokens_k=<total in thousands, or ?> duration_min=<N> items_done=<N> items_blocked=<N> guard_blocks=<N> guard_open=<N>
- Versus previous cycle: <compare with the previous report's Metrics line, e.g. tokens_k per done item; `no previous Metrics line` when absent>

## New ideas

(new-idea mode only) One block per IC-ID: title, tier, why extraordinary, code anchor, sources, first slice and verify command, full effort, confidence, risks, licence note.

## Sources

(new-idea mode only) The research questions, verbatim, then one line per source: `- <title> (<date>) - <URL> - used for <ID>`
