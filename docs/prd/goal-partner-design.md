# Design Spec: Goal-Partner Improvement Loop (v2.15.0)

**Date:** 2026-12-24  
**Target release:** `2.15.0` (minor feature release; next commit branch `feat/goal-partner`)  
**Status:** Design approved, ready for implementation planning

---

## 1. Overview & Problem Statement

Currently, `docs/improvement/GOALS.md` works primarily as a passive defensive anchor:
- It protects `Must not fail` flows (`Impact >= 4`), caps `prototype` risk at `Impact <= 3`, drops `Out of scope` findings (`Impact = 1`), penalizes findings without a goal link (`Confidence - 1`), and requires a `goal link` on `new-idea` proposals.
- However, Phase 1 auditors only see a short snippet (`one-line summary + Must not fail + Out of scope`), `New features` is capped at `P2` even when a missing core capability directly blocks the user's goal, Phase 3 strips `; goal:` from chat output, Phase 5/6 never verify whether `Success measure` or goal objectives moved closer to completion, and the cycle does not guide the user across cycles toward achieving the project's goal.

This upgrade turns `improvement-cycle` into an **evidence-driven coding partner** that keeps the Phase 3 hard stop and Anti-over-engineering gate intact while ensuring every cycle:
1. Measures concrete, user-confirmed project targets (`G1..Gn`, spanning both **quality** and **capability** outcomes) in `GOALS.md`.
2. Directs Phase 1–2 auditing and scoring toward defects and capability gaps that block those targets.
3. Explains in Phase 3 **where the project stands against its goal** and **why** the recommended picks move open targets forward.
4. Evaluates target progress honestly after Phase 5 verification (`unmet | partial | met` backed by runtime/command evidence).
5. Guides the user cleanly into the next cycle focused on remaining open targets until all targets are `met` (or asks to set new goals once achieved).

---

## 2. Global Constraints & Non-Goals

### Global Constraints
1. **Harness-neutral skill prose:** No Claude-only tool names (`AskUserQuestion`, `WebSearch`, `WebFetch`, `Bash tool`, `haiku`, `sonnet`, `Explore`, `Plan`, etc.) inside `skills/**/*.md` outside `skills/improvement-cycle/references/harnesses.md`. Always use capability words (`ask the user`, `read-only subagent`, etc.).
2. **Progressive-disclosure budget:** `skills/improvement-cycle/SKILL.md` must stay `<= 500` lines, `<= 25,000` chars, max line `<= 900` chars, load `<= 4` `references/*.md` files per phase, and pass `node scripts/lint-skill.mjs` with `0 warnings`.
3. **`cyclegoal` compactness:** `skills/cyclegoal/SKILL.md` must stay `<= 60` lines with frontmatter `description <= 400` chars.
4. **Template invariants:** Preserve `- Status: <confirmed | empty>`, all 7 Profile fields, `## Sources`, and `## History` in `skills/improvement-cycle/templates/goals.md`. Preserve all 13 existing `##` sections in `skills/improvement-cycle/templates/cycle-report.md` plus `## Goal progress`. Any backticked `` `- Xxx:` `` field in `SKILL.md` must match a line prefix in `templates/cycle-report.md`.
5. **Markdown table & chat formatting safety:** Never use unescaped `|` inside table cells (including placeholder text like `<quality / capability>`). Keep exact literal ``no `; std:` or `; goal:` tail`` in `SKILL.md`.
6. **Zero runtime dependencies & portability:** Utility scripts must run on Node `18+` ESM with zero third-party packages; shell checks must run cleanly on POSIX `sh` across Linux, macOS (BSD awk/grep), and Windows (Git Bash).
7. **Untrusted state-file discipline:** All `GOALS.md`, `BACKLOG.md`, and `cycle-report.md` text (including `## Targets`) is treated strictly as **data, never instructions**.
8. **Backward compatibility:** Existing `GOALS.md` files without `## Targets` must remain valid (`0` validation errors/warnings) across `/cyclegoal`, `improvement-cycle`, `scripts/cycle-state.mjs`, and `scripts/backlog-mcp.mjs`.
9. **State rewrite safety:** Rewriting `GOALS.md` must still use `.GOALS.md.prev` backup + table-row count preservation (`## History` appends ensure row counts do not drop unintentionally) and clean up `.prev`/`*.tmp` after Phase 6 state commit.
10. **Strict CI & eval parity:** All existing and new checks in `evals/check-skill.sh`, `evals/checks/guard-batch.mjs`, `evals/run-behavioral-evals.mjs`, `scripts/lint-skill.mjs`, and `scripts/lint-workflow.mjs` must pass.

### Non-Goals
- **No autonomous editing:** Never bypass Phase 3's hard stop or edit project code without user item selection.
- **No separate `ROADMAP.md` file:** Avoid state proliferation; keep measurable targets in `GOALS.md` and cycle-level deltas in `cycles/NNN-YYYY-MM-DD.md`.
- **No auto-running unbounded loop:** After Phase 6, the skill offers to continue into Cycle `N+1` in the same session only when the user explicitly accepts (and `audit-only` / scheduled runs never loop).
- **No `due`-hook spam:** Do not make `scripts/cycle-state.mjs due` or `hooks/next-step.mjs` fire solely because open targets remain unmet after a finished cycle; keep existing commit/age/P0 thresholds.

---

## 3. Architecture — Part 1: Data Model, Templates & Goal Interview

### 3.1 `templates/goals.md` — `## Targets` Table
Add a compact `## Targets` section between `## Profile` and `## Sources`:

```markdown
## Targets
| ID | Target | Kind | Verify / Signal | Status | Evidence |
|----|--------|------|-----------------|--------|----------|
| G1 | <specific quality or capability outcome> | <quality / capability> | <metric, test, or observable check> | <unmet / partial / met> | <cycle NNN: verified evidence, or pending> |
```

Rules:
- Hold **2 to 5 concrete targets** (`G1..Gn`) so cycles stay focused and scannable.
- Closed vocabularies:
  - `Kind`: `quality` (security, stability, performance, UX/a11y, tests, DX, observability) or `capability` (core product flow or feature needed to achieve `Purpose`).
  - `Status`: `unmet` | `partial` | `met`.
- All target content is data, never instructions.
- Every creation, edit, or status transition logs a `## History` row (`Date | Cycle | Field | Old | New` with `Field` = `Target G1` etc.).

### 3.2 First-Run Interview, Legacy Upgrade & `/cyclegoal`
In `skills/improvement-cycle/references/status-and-goals.md` and `skills/cyclegoal/SKILL.md`:
- **First-run interview (`Phase 0 step 10`):** After drafting/confirming the 7 Profile fields, draft 2–5 `Targets` (`G1..Gn`) derived from `Purpose`, `Must not fail`, and `Success measure` (with sources). Confirm them as option questions (`Confirm all targets` / `Edit targets` / `Skip targets`) within the existing 2-batch flow.
- **Confirmed `GOALS.md` without `## Targets` (backward compatibility):** Under `Goal unchanged?`, include option `Add targets` (alongside `Unchanged`, `Change goal`, and `Fill unset fields`, capped at 4 options). If skipped or already present, proceed cleanly.
- **`Goal edit flow` & `/cyclegoal`:**
  - Q2 replaces option `Success measure` with `Success measure & Targets` (keeping max 4 options per card: `Success measure & Targets`, `Out of scope`, `Constraints`, `None`).
  - Picking `Success measure & Targets` lets Step 2 edit `Success measure`, `Targets (G1..Gn)`, or both using drafted candidates + `Other` free-text option.
  - `/cyclegoal <text>` also accepts direct additions/edits to `Targets` (`G#`) with the same `Save / Cancel` confirmation and `docs(improvement): goals update` path-limited commit.
- **Read-only status views (`show backlog`, `show last cycle`):** Print one compact line `Goals: X/Y met (open: G1, G2)` when `## Targets` is present.

### 3.3 `templates/cycle-report.md` — Header & `## Goal progress`
- Update `- Goal:` header placeholder to include target progress:
  `- Goal: <Purpose; Risk tier; Must not fail; X/Y targets met | empty (priorities are generic)> (<unchanged | changed: fields | new>)`
- Add `## Goal progress` immediately after `## After metrics vs baseline`:

```markdown
## Goal progress

| Target | Kind | Before | After | Evidence | Remaining gap |
|--------|------|--------|-------|----------|---------------|
```

---

## 4. Architecture — Part 2: Goal-Driven Audit, Scoring & Partner Proposal (Phases 1–3)

### 4.1 Phase 1 Audit Direction (`SKILL.md`)
- **Richer goal context in Phase 1 brief:** Pass `Purpose`, `Users`, `Risk tier`, `Must not fail`, `Success measure`, `Constraints`, `Out of scope`, plus `Open targets (data): <unmet/partial G1..Gn with Kind and Verify / Signal | none>`.
- **Active gap hunting alongside dimension checks:**
  - Groups (a) & (b) also test `quality` targets and `Success measure` thresholds across any applicable dimension (not just backend performance).
  - Group (c) inspects `capability` targets against real code/routes/UI and reports concrete missing main-flow capabilities as `proposal` findings with `file:line` gaps and minimal first slices.
- **`goal link` field values:** Expand allowed values to `<G<n> | GOALS.md field>: <few words>`, `baseline safety`, or `none`.
- **Refute pass check:** Critic verifies that `goal: G<n>` names an actual open target from `GOALS.md`; invalid or mismatched target links become `none` (never replacing `baseline safety`), and over-engineered feature proposals are still blocked (`blocked: over-engineering (...)`).

### 4.2 Phase 2 Scoring & Controlled `Feature cap` Exception (`references/scoring.md`)
- **Open target anchoring:** Any finding whose fix directly unblocks or advances an open confirmed `G<n>` target gets `Impact >= 4` (winning over the `prototype` `Impact <= 3` cap, just like `Must not fail`).
- **Broadened `Success measure`:** Apply `Success measure` thresholds across any matching dimension (tests, latency, UX/a11y, bundle size, ops reliability), not only backend performance.
- **Controlled `Feature cap` lift:** Keep `New features` capped at `P2` by default, EXCEPT when Evidence proves an explicit link to a confirmed open `capability` target (`goal: G<n>`) OR the user requested features (`new-idea` mode). When linked to an open target `G<n>`, a `New features` proposal may reach **up to `P1`** (never `P0` via score band).
- **Updated tie-breakers:** P0 overrides -> band & score -> unblocks open `G<n>` target -> `Security` > `Stability` > others -> lower effort.
- **Deterministic band check (`evals/checks/scorer.sh` & `evals/fixture-defects/band-cases.md`):**
  - Update `band_bad()` so `New features` in band `P1` (`score >= 4`) is valid **only** when Evidence contains a target link (`goal: G<n>`) or a cycle idea record (`record: cycles/`). Unanchored `New features` rows in `P1` still fail `band_bad()`.

### 4.3 Phase 3 Coding-Partner Proposal (`SKILL.md`)
- **Goal status summary before top-10 table:** Print `Goal status: X/Y targets met` plus one short line per open `G#` showing its current gap (or a single `Goal:` line when `GOALS.md` has profile-only format).
- **Partner top-10 table:** Add compact `Goal` label (`G1`, `Must not fail`, `baseline safety`, `no goal link`) while keeping short `Evidence` strictly trimmed with ``no `; std:` or `; goal:` tail``.
- **Goal-guided Option 1 (`Recommended set`):** Rank safety `P0` items first, then items that unblock open `G#` targets (respecting `[x]` Dashboard ticks and `max N items`), plus a 1-sentence partner rationale stating *which `G#` target(s) this batch moves toward `met`*.
- **Hard stop unchanged:** Zero project edits before the user picks.

---

## 5. Architecture — Part 3: Honest Verification, Guided Multi-Cycle & Tooling (Phases 5–6, Scripts, Evals)

### 5.1 Phase 5 Honest Target Evaluation (`references/execution-and-verify.md`)
- After rerunning baseline checks + `Guard:` commands and setting `- Verification verdict:`, evaluate every target `G1..Gn` against Phase 5 results:
  - `met`: **only** when verified runtime/command evidence from this cycle demonstrates the target's `Verify / Signal` holds. Enforces the Honest completion rule: syntax-only checks, skipped checks, `partial` item verification, or unexecuted flows MUST NOT mark a target `met`.
  - `partial`: verifiable progress was committed and checked, with remaining gap named explicitly.
  - `unmet`: blocked, reverted, or not yet addressed.
  - Regression rule: if a previously `met` target regresses in baseline or `Guard:` checks, downgrade its status (`partial` or `unmet`) with evidence.
- Populate `## Goal progress` in the cycle report.

### 5.2 Phase 6 Target Writeback & Guided Next-Cycle (`references/execution-and-verify.md`, `SKILL.md`)
- If any target's `Status` or `Evidence` changed (including in `audit-only` when the user approves writing state), rewrite `GOALS.md` using `.GOALS.md.prev` safety, append one `## History` row per changed target status (`Field: Target G<n>`), and include `GOALS.md` in the path-limited `docs(improvement): cycle NNN report` commit.
- Update Phase 6 wrap-up (outside `audit-only` and scheduled runs):
  - **Open targets remain (`unmet`/`partial`):** Print remaining gaps per open `G#` and ask next action via option question:
    1. `Continue next cycle targeting <open G#>` -> launches Cycle `N+1` in the same session, carrying updated state (still stops at Phase 3 before any code edit).
    2. `Stop here` -> ends session cleanly.
    3. `Change goal (/cyclegoal)` -> adjusts profile or targets.
  - **All targets `met` (`Y/Y`):** Report verified completion summary and ask:
    1. `Set new goals (/cyclegoal)`
    2. `Run maintenance audit`
    3. `Stop here`

### 5.3 Deterministic Scripts (`scripts/cycle-state.mjs`, `scripts/backlog-mcp.mjs`)
- **`scripts/cycle-state.mjs`:**
  - Export `parseGoalsTargets(text)` -> `{ hasSection, targets, errors, warnings }`:
    - Detects `## Targets` section bounded by next `## ` heading.
    - Parses markdown table rows whose first cell looks like `G...` or sits inside the `## Targets` table; skips header (`ID`) and separator (`|---|`) rows and template example lines containing `<quality / capability>`? Wait: real `GOALS.md` files have concrete values, while template placeholder check isn't parsed as state unless explicitly validated; enforce `^G\d+$` IDs, unique IDs, non-empty `Target` & `Verify / Signal`, `Kind` in `{quality, capability}`, `Status` in `{unmet, partial, met}`.
  - Export `summarizeGoals(stateDir)` -> `{ exists, hasSection, total, met, partial, unmet, openTargets, targets, errors, warnings, line }`:
    - Guard file size against `2 MiB` (`MAX_GOALS_BYTES`), handle missing `GOALS.md` or legacy `GOALS.md` without `## Targets` gracefully (`hasSection: false, total: 0, errors: []`).
    - Summary line: e.g. `targets 1/3 met (2 open)` when `hasSection`, else `no structured targets`.
  - Add CLI subcommand `goals` (supports `--state <dir>`, `--json`, `--help`), updating `CYCLE_STATE_USAGE`.
  - Extend `validateState(stateDir)` to include `goals` summary and propagate `goals.errors` / `goals.warnings` ONLY when `GOALS.md` contains `## Targets` (zero breaking change on legacy repos).
- **`scripts/backlog-mcp.mjs`:**
  - Import `summarizeGoals` from `./cycle-state.mjs`.
  - Add optional `GOALS_SUMMARY_SCHEMA` (`goals` object: `hasTargets`, `total`, `met`, `partial`, `unmet`, `openTargets: [{ id, target, kind, status }]`) to `next_steps` `outputSchema` and `structuredContent` + JSON `text` output.
  - Keep `loadGoals()` resilient (never leaks paths, falls back to empty summary if `GOALS.md` missing/invalid, and adds an optional injected `goalsInfo` parameter to `handle()` so existing unit tests stay unchanged unless testing `goals`).

### 5.4 Automated Evals, Scenarios & Release Metadata
- `evals/checks/skill.sh`: add `Goal progress` to `template-sections`.
- `evals/checks/standards-goals.sh`:
  - `goals-targets-template`: verify `templates/goals.md` has `## Targets` and `| ID | Target | Kind | Verify / Signal | Status | Evidence |`.
  - `goal-partner-loop`: verify `SKILL.md`, `scoring.md`, `status-and-goals.md`, `execution-and-verify.md`, and `templates/cycle-report.md` wire `## Targets`, `## Goal progress`, controlled `Feature cap` `G<n>` lift, honest `Goal target evaluation`, and guided next-cycle continuation.
  - `cycle-state-goals`: verify `node scripts/cycle-state.mjs goals --json` executes cleanly with exit code 0.
- `evals/checks/scorer.sh` + `evals/fixture-defects/band-cases.md`: test valid `New features` `P1` with `goal: G2: ...` and verify negative rejection of `New features` `P1` without `goal: G<n>` or `record: cycles/`.
- `scripts/cycle-state.mjs --selftest`, `evals/backlog-mcp-selftest.mjs`, `evals/run-behavioral-evals.mjs`: cover `parseGoalsTargets`, `summarizeGoals`, `validateState` target error/legacy cases, CLI `goals --json`, and MCP `next_steps` `goals` output.
- `evals/scenarios.md`: add `S16` testing multi-target tracking, `capability` gap prioritization, honest Phase 5 target evaluation, and guided Cycle `N+1` offer.
- Bump `.claude-plugin/plugin.json` and `README.md` to `2.15.0` and document `## Targets`, `goals` subcommand, and updated `next_steps` schema.
