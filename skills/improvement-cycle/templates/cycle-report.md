# Improvement Cycle <NNN>

- Cycle: <NNN>
- Date: <YYYY-MM-DD>
- Branch: (set in phase 4; merge/push outcome recorded in phase 6)
- Focus: <dimensions | all>
- Options: <audit-only | quick | max N items | incremental | new-idea | none>
- Audit limit: <time and/or tokens, start, actuals, unknowns | none>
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

## Audit coverage

- Scope: <seeds incl. deletions, affected packages, checked and skipped paths, unresolved boundaries>
- Contracts: <old → new; anchored callers, consequences and tests>
- Journey: <actor, goal, steps, first break, recovery, observations: source/test/live>
- Gaps: <none | incomplete (reason), remaining paths and next check>

| ID | Symptoms / dimensions | Common cause and anchors | Alternative checked | Acceptance checks |
|----|-----------------------|--------------------------|---------------------|-------------------|

## Coverage checkpoints

One row per attempted dimension and repo-relative package (`.` for root), no placeholders. `complete` = clean pre-edit commit fully covered; `incomplete` = `n/a`. No rows for excluded pairs.

| Dimension | Package | Status | Commit |
|-----------|---------|--------|--------|

## Project map

Only verified deltas. Use repo-relative paths, one row per consumer/provider pair. Name flow, contract and goal in Journey or use `removed`. Evidence includes a `file:line` anchor.

| Consumer | Provider | Journey | Evidence |
|----------|----------|---------|----------|

- Depth: <trigger, additional paths, stop reason or gap>
- Rework risk: <IDs, cycles, measured pattern, exposed flow, next check | none>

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

## Decisions

Only for consequential changes. Compare a minimal option to doing nothing and any credible alternative before picks. No invented gains.

| ID | Option | Evidence and expected effect | Effort and risk | Rollback or irreversibility | Decision and disproof test |
|----|--------|------------------------------|-----------------|-----------------------------|----------------------------|

## Picked items

| ID | Dimension | Title | Chosen by user |
|----|-----------|-------|----------------|

## Results per item

### <IC-NNN> <title>
- Commit: <hash> `improve(<dimension>): <title>`
- Scope: <declared target files>
- Risk: <critical | normal>
- Files changed: <actual files from git diff --name-only; note any approved outside-scope path>
- Verify: `<command>` -> <pass | partial (<reason>) | fail (<reason>)>
- Guard cwd: `<repo-relative package directory, . for root>`
- Guard: `<the same verify command if it is a single repeatable command, else n/a>`. Not a bare `grep -c word file`: use `grep -qF '<distinctive phrase>' <file>` or a `sh`/`node` check script that asserts the expected count (the guard must be one plain command, so no pipes or `$(...)`).
- Status: done | blocked (<reason>)

## After metrics vs baseline

| Metric | Baseline | After | Delta |
|--------|----------|-------|-------|

Regressions and how they were handled: <none | description, fix or revert commit>
- Verification verdict: pass | partial (<reason>) | fail (<reason>)

## Guard coverage

| IDs | Reason selected or skipped | Guard cwd | Command | Result |
|-----|----------------------------|-----------|---------|--------|

## Outcomes

One primary signal per picked ID. Use a stable `component:operation-failure` cause key and name the approach. Put units in Signal; use numbers for Before and Actual and `<=N` or `>=N` for Target. Result: `met`, `maintained`, `improved`, `missed`, `regressed` or `unverified`. Use `n/a` with a reason in Evidence when unavailable. State workload and verification evidence. No pipes inside cells. No rows for audit-only runs.

| ID | Cause | Approach | Signal | Before | Target | Actual | Result | Evidence | Conditions |
|----|-------|----------|--------|--------|--------|--------|--------|----------|------------|

## Follow-up measurements

Original done ID, unchanged signal/unit and workload key (e.g. `cart-20-cold`). One comparable reading per ID in this later verified cycle. Describe the check, drift and any target breach in Evidence. No measurements in audit-only or partial runs; list gaps under Next-cycle candidates.

| ID | Signal | Conditions | Actual | Evidence |
|----|--------|------------|--------|----------|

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

- Basis: choices-only

Shown = unique IDs in the phase 3 decision table. Acted = those picked then. Exclude refutations and non-decisions. Carry forward only choices-only totals; no legacy backfill. This measures preference, not accuracy.

| Dimension | Shown (this cycle) | Acted (this cycle) | Shown (all) | Acted (all) | Action rate (all) |
|-----------|--------------------|--------------------|-------------|-------------|-------------------|

## Next-cycle candidates

- <IC-NNN title, priority, why it is next>

## Cost

- Agents launched: <count and types; 0 (inline audit) when none>
- Tokens (from completion notices): <per agent and total; ? when no usage was shown>
- Duration: <active audit minutes and total cycle minutes, or ?>
- Limit outcome: <within limit | incomplete: actuals, remaining checks | unmetered | none>
- Metrics: agents=<N> tokens_k=<total in thousands, or ?> duration_min=<N> items_done=<N> items_blocked=<N> guard_blocks=<N> guard_open=<N>
- Versus previous cycle: <compare with the previous report's Metrics line, e.g. tokens_k per done item; `no previous Metrics line` when absent>

## New ideas

(new-idea mode only) One block per IC-ID: actor and gap, tier, advantage vs workaround/no-build, goal, code anchor, demand and feasibility evidence, counterevidence, risks, licence, benefit/stop signal, first slice and verification, full effort, confidence.

## Sources

(new-idea mode only) Generic questions verbatim; channel, failures or `no web research`; one row per original source: `- <title> (<date or undated>) - <URL> - <claim supported or disputed> - used for <ID>`

## Research memory

New or revised public leads only. Canonical HTTPS URL without query, role `demand`, `feasibility`, `cost`, `against`, `analogy` or `retired`, version/market context and UTC `YYYY-MM-DD` dates. Never fetch automatically.

| Topic | URL | Claim | Role | Context | Checked | Expires |
|-------|-----|-------|------|---------|---------|---------|
