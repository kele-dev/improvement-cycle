# Improvement Cycle <NNN>

- Cycle: <NNN>
- Date: <YYYY-MM-DD>
- Branch: (set in phase 4)
- Focus: <dimensions | all>
- Options: <audit-only | max N items | incremental | none>
- Base commit: <hash at audit time, n/a if not git>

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

## Picked items

| ID | Dimension | Title | Chosen by user |
|----|-----------|-------|----------------|

## Results per item

### <IC-NNN> <title>
- Commit: <hash> `improve(<dimension>): <title>`
- Files changed: <list>
- Verify: `<command>` -> <result>
- Status: done | blocked (<reason>)

## After metrics vs baseline

| Metric | Baseline | After | Delta |
|--------|----------|-------|-------|

Regressions and how they were handled: <none | description, fix or revert commit>

## Blocked / deferred

| ID | Status | Reason |
|----|--------|--------|

## Next-cycle candidates

- <IC-NNN title, priority, why it is next>

## Cost

- Agents launched: <count and types; 0 (inline audit) when none>
- Tokens (from completion notices): <per agent and total; ? when no usage was shown>
- Duration: <approximate minutes>
