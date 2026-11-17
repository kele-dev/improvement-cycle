# Improvement Backlog

Project: improvement-cycle (Claude Code plugin)
Last updated: 2026-11-17 (cycle 001)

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
| IC-008 | P2 | 3.0 | Code quality & tests | Behaviour scenarios S1-S9 have no recorded results anywhere in the repo | evals/README.md:16 says record results in the cycle report; no docs/improvement/ existed before cycle 001 | L | deferred | 001 |
| IC-009 | P2 | 3.0 | Code quality & tests | changelog-version check treats dots in the version as regex wildcards | evals/check-skill.sh:46 `grep -q "^- $version:"` | S | done | 001 |
| IC-010 | P2 | 3.0 | Code quality & tests | Changelog order is inconsistent (1.x ascending, 2.x descending) | README.md:80-89 | S | deferred | 001 |
| IC-011 | P2 | 2.0 | Performance | Each audit agent is told to read dimensions.md (182 lines) for only its 3 dimensions, costing tokens per agent | SKILL.md:69 brief; `wc -l` dimensions.md = 182 | M | proposed | 001 |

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
