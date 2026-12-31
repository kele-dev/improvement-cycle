# Improvement Backlog

Project: <name>
Last updated: <YYYY-MM-DD> (cycle <NNN>)

Scoring and priority bands: see the improvement-cycle skill `references/scoring.md` (Score = Impact x Confidence / Effort).

| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |
|----|-----|-------|-----------|-------|----------|--------|--------|-------|
| IC-001 | P1 | 6.0 | Security | <specific title> | <file:line or command> | S | proposed | 001 |

Evidence ends with `; std: <standard>; goal: <goal link>` (see references/standards.md); never put `|` inside a cell. Place applicable `; override: <reason>` and verified `; prior: hit IC-NNN` or `; prior: misses IC-NNN,IC-NNN` before this suffix per `references/scoring.md`.

## Archive

When the main table has more than 40 rows, move rows with status `done`, `stale` or `rejected` whose Cycle is at least 2 cycles before the current one here, unchanged and in ID order. Archived rows keep their IDs, are never re-proposed, and still count for dedupe.

| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |
|----|-----|-------|-----------|-------|----------|--------|--------|-------|

## Status legend

- `proposed`: found and scored, awaiting user choice.
- `picked`: user chose it for the current cycle.
- `in-progress`: being executed on the cycle branch.
- `done`: committed and verified. Never re-proposed.
- `blocked`: attempted, failed or reverted; reason recorded in the cycle report.
- `deferred`: user chose not to do it now; re-validated next cycle.
- `stale`: evidence no longer present; kept for history.
- `rejected`: user declined permanently; not re-proposed.

## Dimensions

Performance, Security, Stability, New features, UI, UX & accessibility, Code quality & tests, DX/CI-CD/dependencies, Observability & ops.
