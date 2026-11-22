# Amendments to goals-standards.md (these WIN over the PRD where they differ; from opus-reviewer, 2026-11-20)

A1 Scoring (replaces the P0/judgement/goal-penalty rules in T3 and Decisions Q1):
- Confidence reductions apply in this order, each with a minimum of 1: refute downgrade, then goal penalty (`goal: none`), then the precision rule.
- Override-type findings (secret leak, data loss, main-flow crash, exploitable security) MUST use `goal: baseline safety` unless a better GOALS.md link exists. The refute pass must never replace `baseline safety` with `none`. `baseline safety` carries no goal penalty.
- A `none: judgement` finding can NEVER reach P0 by score band. It can be P0 only by a P0 override of nature (exploitable security, secret leak, data loss, main-flow crash) with Confidence >= 2, labelled basis `judgement` plus "needs investigation". No requirement of a Must-not-fail link or Confidence 3.
- Empty profile: `goal: none (no profile)`; no drop, no penalty, phase 3 says "priorities are generic (no goal profile)"; new-idea mode still works (goal link may be `none (no profile)`).

A2 Standards (replaces parts of T1):
- CWE entries confirmed on cwe.mitre.org on 2026-11-20: CWE-798 Use of Hard-coded Credentials (C, not in Top 25 2025), CWE-89 SQL Injection (C, Top 25 2025), CWE-532 Insertion of Sensitive Information into Log File (C, not in Top 25 2025), CWE-918 Server-Side Request Forgery (C, Top 25 2025), CWE-306 Missing Authentication for Critical Function(ality) (C for the ID; the official name wording differs between sources, so cite the ID only, name UNCONFIRMED). Mark the first four C and CWE-306 as "C (ID only)". Also keep CWE-79, -862, -22, -78 as C. Drop the Top 25 rank numbers from the Cite-as column.
- A bare citation `OWASP ASVS v5.0.0` (no requirement ID) gets basis `practice`, never `standard`. Only a full versioned requirement ID read in this session or a CWE/Top10/SC ID gives basis `standard`.
- WCAG 2.2 SC 1.4.3 (Contrast Minimum) and SC 2.5.8 (Target Size Minimum): statuses are set by the verification result in the main session's task brief; default "verify before citing".
- Remove the "never audit against WCAG 3.0" wording trap: the standards.md sentence must be "Never audit against WCAG 3.0 (draft)." and the T5 check must use `grep -i never`.

A3 Interview and modes (replaces parts of T4):
- Statuses are only `confirmed` and `empty` (remove `draft` from templates/goals.md).
- Batch 1 options: "Confirm all" and "Correct" (the user types corrections as `field: value` via Other). Free-text fields (Must not fail, Users, Success measure, Constraints) get 2-3 drafted candidates plus "None"; corrections go in batch 2.
- A value drafted from the repo is never applied until the user confirms it. `Out of scope` applies only when user-confirmed and never lowers Impact of override-type findings.
- After a skipped interview (Status empty), later cycles ask only "Set goals now?" (Not now / Start), not the full interview.
- A scheduled run with no GOALS.md proceeds generic, writes nothing and does NOT count as a phase 0 question stop; with GOALS.md it uses the file as is.
- Amend the state-write rule at SKILL.md line ~23: GOALS.md may be written in any phase when the user asks to change it; a standalone goal change is committed by itself in a separate commit `docs(improvement): goals update` in the repo that holds the state (if the state is in no git repo, commit nothing and say so).
- Add trigger phrases ("change goal", "ubah tujuan", "ganti goal", "set project goals") to the skill description in SKILL.md frontmatter, keeping it <= 1024 characters (currently 706).

A4 Evals and verification fixes (replaces parts of T5 and acceptance tests):
- T5 checks must be inserted AFTER `phase_text()` is defined (about check-skill.sh:174).
- The WCAG-3 check uses `grep -i`.
- Acceptance test 4 must exclude references/harnesses.md (it legitimately names AskUserQuestion): `grep -rn "AskUserQuestion" skills/ --exclude=harnesses.md` must print nothing.
- evals/score-backlog.sh (lines ~63 and ~76) matches keywords against the whole backlog row; new `; std:`/`; goal:` text would inflate scores. Strip everything from `; std:` onward in the Evidence text before matching, and add evals/score-backlog.sh to T5's file list. Verify the benchmark scorer checks in check-skill.sh still pass.
- Acceptance test 2 command: `node -e` importing the exported row parser from scripts/backlog-mcp.mjs (check its real export name first; if nothing is exported, run `node scripts/backlog-mcp.mjs --selftest` and add a selftest case with an Evidence cell containing `; std: CWE-79; goal: must not fail: checkout`, which is allowed because the file is only extended inside its selftest data, no logic change).

A5 T0: run `git fetch origin` first; the local origin/main ref may be stale. Branch feature/goals-standards from the fetched origin/main; its plugin.json must say 2.6.0. If it does not, STOP and report.
