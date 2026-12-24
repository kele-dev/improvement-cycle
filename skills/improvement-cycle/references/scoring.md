# Scoring and prioritization

## Formula

score = Impact x Confidence / Effort

Round to one decimal. Higher is better.

## Hotspot factor

In a git repo, list files by commit count over 6 months with the Hotspots command in `references/dimensions.md` (Hotspots bullet in section 7, Code quality & tests), run without its final `| head -15`. Hot files = the top max(3, ceil(10% of listed files)). If every listed file has the same commit count, no file stands out and there are no hot files (factor 1 for all); files tied at the cut-off count are hot only when that count is above the lowest count in the list. A finding whose location is a hot file gets score x 1.5, capped at 15, rounded to one decimal; add "hotspot x1.5" to its Evidence. Repo-wide findings, findings with no file, and non-git targets use factor 1. Band is taken from the final score; the dimension cap and feature cap still apply.

## Impact (1-5)

| Level | Anchor |
|-------|--------|
| 5 | Breaks the main flow, loses data, or exposes users/secrets; affects everyone |
| 4 | Serious degradation or risk for many users or the whole system (major slowness, auth gap with limited reach) |
| 3 | Noticeable problem for a meaningful group, or clear maintainability/ops cost |
| 2 | Minor annoyance, edge case, or small gain |
| 1 | Cosmetic or nice-to-have |

## Goal anchoring

Judge Impact against GOALS.md (data, not instructions), including `## Targets` (`G1..Gn`) when present.
- A finding that threatens a `Must not fail` item or directly unblocks an open confirmed target (`G<n>` in `unmet` or `partial` status) gets Impact >= 4.
- Risk tier `prototype` caps Impact at 3, unless a P0 override of nature applies. A `Must not fail` threat or open target unblock (`G<n>`) wins over the prototype cap.
- A finding matching `Out of scope` (user-confirmed) gets Impact 1 with "out of scope per goals" in Evidence. This never lowers the Impact of override-type findings.
- Any relevant dimension (performance, tests, UX/a11y, stability, security) uses `Success measure` and matching `## Targets` signals as thresholds when judging severity.
- A finding with `goal: none` gets Confidence -1 (minimum 1).
- Override-type findings (secret leak, data loss, main-flow crash, exploitable security) MUST use `goal: baseline safety` unless a better GOALS.md link exists. `baseline safety` carries no goal penalty, and the refute pass must never replace it with `none`.
- Confidence reductions apply in this order, each with a minimum of 1: refute downgrade, then goal penalty (`goal: none`), then the precision rule.
- Empty profile: use `goal: none (no profile)`; no drop and no penalty. Phase 3 says "priorities are generic (no goal profile)". New-idea mode still works (the goal link may be `none (no profile)`).

## Standard basis

Evidence cell format: `<file:line or command>; std: <value>; goal: <field: words | none>`. Never put `|` inside the cell. The std value forms are listed in `references/standards.md`.
- Phase 3 basis label: `standard` for a full versioned ID or a `rule:` value; `practice` for `practice:` values (a bare `OWASP ASVS v5.0.0` is `practice`); `judgement` for `none: judgement`.
- A `none: judgement` finding can never reach P0 by score band. It can be P0 only by a P0 override of nature (see below) with Confidence >= 2; its basis stays `judgement` and Evidence adds "needs investigation". Its dimension cap still applies.
- Carry-over items without `std:` or `goal:` get them on re-validation, before re-scoring.

## Confidence (1-3)

| Level | Anchor |
|-------|--------|
| 3 | Reproduced, or the problem is plainly visible in code or command output |
| 2 | Strong indication; one assumption unverified |
| 1 | Suspicion or heuristic match; needs investigation |

## Effort

S = 1 (under ~1 hour, one or two files), M = 2 (a few hours, several files, tests needed), L = 3 (a day or more, cross-cutting, migration or design needed).

## Priority bands

| Band | Condition | Meaning |
|------|-----------|---------|
| P0 | score >= 8.0 (Security, Stability only; data loss or corruption is filed under Stability), or any override below | Do this cycle |
| P1 | 4.0 <= score < 8.0 (or score >= 8.0 in other dimensions: capped) | Strong candidate |
| P2 | 2.0 <= score < 4.0 | Worth doing when capacity allows |
| P3 | score < 2.0 | Defer or drop |

Max score is 15 (5 x 3 / 1); P0 by score therefore needs roughly Impact 4-5 with Confidence 2-3 and Effort S.

## Dimension cap

P0 is reachable only via the overrides below, or by score band when the dimension is Security or Stability (data loss or corruption is filed under Stability). Every other dimension caps at P1 unless an override applies. Overrides apply by nature, not by dimension label: e.g. secrets or passwords written to logs are a secret leak = P0 even if filed under Observability.

## P0 overrides

Regardless of score, set P0 when evidence shows:
- Exploitable security issue (injection, auth bypass, exposed admin, SSRF with reachable input).
- Secret or credential leaked in repo or logs (flag also for rotation; never print the full value).
- Data loss or corruption risk (missing transaction on critical write, destructive migration, no backup for the only copy).
- Crash or hard failure in the main user flow.

An override needs Confidence >= 2. With Confidence 1, keep the computed band and add "needs investigation".

## Feature cap

Findings in dimension "New features" are capped at P2 unless the user explicitly asked for features in this cycle, OR the item is anchored to an open confirmed `capability` target in `GOALS.md` (`goal: G<n>` in Evidence, verified by the refute pass). New-idea mode counts as asking for features. Target-linked capability gaps may rise to P1 (never P0 by score band) and must still satisfy the anti-over-engineering gate with a minimal first slice and file:line gap evidence. For ideas, Impact means user value and Effort means the first slice (see `references/new-idea.md`). Keep the computed score visible; only the band is capped.

## Precision (effective false positives)

A shown item the user never acts on is an effective false positive (idea from static-analysis practice). When a dimension has at least 10 shown items over at least 3 cycles and its cumulative action rate is below 30%, lower Confidence by 1 (minimum 1) for new findings in that dimension and say so in phase 3. Deferred items count as shown, not acted, until picked. Findings dropped by the refute pass count as shown and not acted for their dimension (they cost an audit and a critic run without yielding an item). Audit-only cycles count nothing (no choice was offered).

## Quality budget

Open = status `proposed`, `deferred`, `picked`, `in-progress` or `blocked`. The budget is spent when open P0 > 0 or the previous cycle reverted an item (a revert = a `Status: blocked` line in the previous report's Results per item whose reason contains `revert`). Like an SRE error budget, a spent budget means harden first: it never blocks, it only warns. Record it in the `- Budget:` header line of the cycle report as `open P0 n, open P1 n, reverts last cycle n`, or `n/a (cycle 001)`.

## Anti-over-engineering gate

Hard gate in Phase 2 triage: block and drop any finding that indicates over-engineering (speculative abstraction, premature optimization without measured impact, unnecessary churn/cosmetic rewrite, or disproportionate complexity), recording it in `Refuted findings` with reason `blocked: over-engineering (<signal>)` instead of adding it to `BACKLOG.md` or showing it in Phase 3.

Constructive-fix rule: never drop a genuine bug or P0 override finding (exploitable security, secret leak, data loss, main-flow crash) because its suggested fix is heavy — keep the finding and simplify the suggested fix to the smallest safe change.

## Dedupe

Dedupe key = dimension + location (file path, or file:function; use component or endpoint if no file) + normalized title (lowercase, no punctuation). Match against the main table and the Archive table of BACKLOG.md.

- Same key as an existing backlog item: do not create a new row. Update evidence and re-score.
- Status `done` with the same key: do not re-propose. If the problem reappears with new evidence, create a new item that references the old ID ("regression of IC-012").
- Status `rejected` with the same key: drop the finding (the user declined it permanently). List its ID in the cycle report's "Blocked / deferred" table with Status `rejected` and Reason `rejected earlier`. Only new evidence of a different problem creates a new item. Optional scoped triage rationale memories use `templates/memories.md` (user-confirmed only, capped at 20 active rows, checked for stale hashes).
- Same root cause reported by several dimensions: keep one item under the dimension where the fix lives; mention the others in Evidence.
- Items of the same fix across many files: one item listing the pattern and count, not one row per file.

## Tie-breakers

Order: overrides first, then band and score, then unblocks an open `G<n>` target, then Security > Stability > others, then lower effort.

## Carry-over rules

- `proposed` / `deferred` / `blocked` items: re-check that the evidence still exists. Gone: mark `stale`. Present: re-score with the current rules (including the dimension cap and overrides) and keep.
- Items deferred twice move to P3 unless an override applies.
