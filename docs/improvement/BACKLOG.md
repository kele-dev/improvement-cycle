# Improvement Backlog

Project: improvement-cycle (Claude Code plugin)
Last updated: 2026-11-17 (cycle 003)

Scoring: see the improvement-cycle skill `references/scoring.md`. Score = Impact x Confidence / Effort. P0 >= 8.0 (score-based P0 only for Security/Stability/data integrity) or any override, P1 4.0-7.9 (cap for other dimensions without an override), P2 2.0-3.9, P3 < 2.0. New features are capped at P2 unless the user asked for features that cycle.

| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |
|----|-----|-------|-----------|-------|----------|--------|--------|-------|
| IC-001 | P0 | 9.0 | Stability | Cycle report template lacks the `- State location:` line that SKILL.md and scenario S9 rely on | skills/improvement-cycle/SKILL.md:12 and evals/scenarios.md:86 require it; templates/cycle-report.md:3-8 has no such line | S | done | 001 |
| IC-002 | P1 | 9.0 | DX/CI-CD/dependencies | No CI: `evals/check-skill.sh` only runs when someone remembers | no .github/ directory (`ls .github` fails); evals/README.md:9 says run before every commit | S | done | 001 |
| IC-003 | P1 | 9.0 | Code quality & tests | check-skill.sh does not verify the template fields SKILL.md references (would have caught IC-001) | evals/check-skill.sh:34-40 checks only file paths, not template header lines | S | done | 001 |
| IC-004 | P1 | 6.0 | DX/CI-CD/dependencies | README install adds a marketplace from another repo without saying why | README.md:10 `kele-dev/Claude-Orchestrator-Skill`; plugin repo is kele-dev/improvement-cycle (.claude-plugin/plugin.json:6) | S | done | 001 |
| IC-005 | P1 | 6.0 | DX/CI-CD/dependencies | README Usage omits resuming an interrupted cycle | README.md:40-48 lists no resume trigger; SKILL.md:3 and SKILL.md:29 support "lanjutkan siklus perbaikan" | S | done | 001 |
| IC-006 | P1 | 4.0 | DX/CI-CD/dependencies | No .gitattributes: Windows checkouts get CRLF in check-skill.sh, which breaks `sh` on WSL/Linux after a copy | `git ls-files --eol` shows w/crlf for evals/check-skill.sh; `file` reports "with CRLF line terminators"; no .gitattributes | S | done | 001 |
| IC-007 | P2 | 3.0 | Security | Auditor agent has unrestricted Bash; read-only is enforced only by prose, so injected repo text could trigger mutating commands | agents/auditor.md:4 `tools: Read, Grep, Glob, Bash`; agents/auditor.md:9 prose-only rule | M | done | 001 |
| IC-008 | P2 | 3.0 | Code quality & tests | Behaviour scenarios S1-S9 have no recorded results anywhere in the repo | evals/README.md:16 says record results in the cycle report; no docs/improvement/ existed before cycle 001 | L | done | 001 |
| IC-009 | P2 | 3.0 | Code quality & tests | changelog-version check treats dots in the version as regex wildcards | evals/check-skill.sh:46 `grep -q "^- $version:"` | S | done | 001 |
| IC-010 | P2 | 3.0 | Code quality & tests | Changelog order is inconsistent (1.x ascending, 2.x descending) | README.md:80-89 | S | done | 001 |
| IC-011 | P2 | 2.0 | Performance | Each audit agent is told to read dimensions.md (182 lines) for only its 3 dimensions, costing tokens per agent | SKILL.md:69 brief; `wc -l` dimensions.md = 182 | M | done | 001 |
| IC-012 | P1 | 4.0 | New features | Refute gate: a separate critic agent tries to disprove each finding before triage; only survivors reach the backlog | skills/improvement-cycle/SKILL.md:75 drops findings only for missing fields; https://arxiv.org/pdf/2604.19049 | M | done | 002 |
| IC-013 | P1 | 12.0 | New features | Precision ledger: track the share of shown findings the user acts on, per dimension, and tighten noisy dimensions | skills/improvement-cycle/templates/backlog.md:21 statuses exist but no cross-cycle rate is computed; https://cacm.acm.org/?p=95791 | S | done | 002 |
| IC-014 | P1 | 6.0 | New features | Churn-weighted ranking: a hotspot factor from git history raises findings in often-changed files | skills/improvement-cycle/references/scoring.md:5 has no churn term; references/dimensions.md:158 already computes hotspots; https://codescene.io/docs/guides/technical/hotspots.html | S | done | 002 |
| IC-015 | P1 | 6.0 | New features | Hook-enforced read-only audit: a plugin PreToolUse hook blocks mutating shell commands during phases 0-3 | .claude-plugin/ holds only plugin.json (no hooks); references/harnesses.md:43 fallback agents keep a shell; https://codex.danielvaughan.com/2026/07/27/friendly-fire-exploit-defensive-code-review-rce-codex-cli-sandbox-defence-untrusted-repos/ | M | done | 002 |
| IC-016 | P1 | 6.0 | New features | Quality budget: open P0/P1 count and last-cycle regressions decide whether the next cycle may spend effort on features | skills/improvement-cycle/references/scoring.md:56-58 feature cap ignores backlog health; https://sre.google/sre-book/service-best-practices/ | S | done | 002 |
| IC-017 | P1 | 4.0 | New features | Planted-defect benchmark: fixture repo with known defects plus a script that scores a cycle's backlog for recall and precision | evals/scenarios.md:3 scenarios are manual only; https://openai.com/index/why-we-no-longer-evaluate-swe-bench-verified/ | M | done | 002 |
| IC-018 | P1 | 4.0 | New features | Agent Skills spec conformance in check-skill.sh (description length, body size, license field) plus a LICENSE file | evals/check-skill.sh:108 checks only the name rule; no LICENSE in `git ls-files`; https://agentskills.io/specification | S | done | 002 |
| IC-019 | P2 | 2.0 | Code quality & tests | Behaviour scenarios S1-S10 have no recorded results (benchmark part done in IC-008) | evals/README.md "Running scenarios" asks for results per scenario; docs/improvement/cycles/003-2026-11-17.md records none | L | proposed | 003 |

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
