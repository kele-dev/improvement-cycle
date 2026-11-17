# Improvement Backlog

Project: improvement-cycle (Claude Code plugin)
Last updated: 2026-11-17 (cycle 007)

Scoring: see the improvement-cycle skill `references/scoring.md`. Score = Impact x Confidence / Effort. P0 >= 8.0 (score-based P0 only for Security/Stability/data integrity) or any override, P1 4.0-7.9 (cap for other dimensions without an override), P2 2.0-3.9, P3 < 2.0. New features are capped at P2 unless the user asked for features that cycle.

| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |
|----|-----|-------|-----------|-------|----------|--------|--------|-------|
| IC-019 | P2 | 2.0 | Code quality & tests | Behaviour scenarios S1-S10 have no recorded results (S1-S9 recorded in cycle 007 as simulated runs; S10 not run, needs another harness) | evals/README.md "Running scenarios" asks for results per scenario; docs/improvement/cycles/003-2026-11-17.md records none | L | done | 007 |
| IC-024 | P1 | 9.0 | DX/CI-CD/dependencies | README claims read-only audit agents for six harnesses that ship no agent files | README.md:37-42 Gemini/Cursor/Copilot/OpenCode/Antigravity/Kiro rows end `\| yes \|`; references/harnesses.md:39 "this skill ships no agent files for them" | S | done | 005 |
| IC-026 | P1 | 6.0 | Security | Skill does not mark prior state files as untrusted data, and the commit hash from the Branch line reaches git unvalidated | SKILL.md:32 `git branch -a --contains <its last item commit>` with no hex validation (only step 8 validates the base commit) | S | done | 005 |
| IC-027 | P1 | 6.0 | Code quality & tests | dimensions.md says a missing baseline command always raises a DX finding; SKILL.md says only when DX is in FOCUS | references/dimensions.md:26 "raise a DX finding"; SKILL.md:36 "becomes a DX finding when DX is in FOCUS" | S | done | 005 |
| IC-028 | P1 | 6.0 | Code quality & tests | check-skill.sh referenced-files check ignores hooks/, agents/ and install.sh paths | evals/check-skill.sh:35 pattern `(references\|templates\|evals)/...`; README.md and harnesses.md name hooks/hooks.json and install.sh | S | done | 005 |
| IC-029 | P1 | 6.0 | Code quality & tests | The sed fallback parser of audit-guard.sh is never tested (CI always has node) | hooks/audit-guard.sh:9-12 node branch vs sed fallback; check-skill.sh guard cases run with node on PATH; cycles/002 says fallback tested by hand only | S | done | 005 |
| IC-030 | P1 | 6.0 | Code quality & tests | score-backlog.sh prints RECALL 0/0 and exits 0 when the answer-key path is wrong | evals/score-backlog.sh:11-13 resolves $2 without a -f check; :33 `done < "$EXPECTED"`; :49 `exit 0` | S | done | 005 |
| IC-031 | P1 | 6.0 | Performance | State-write rules and a Sources URL list are duplicated or unused in harnesses.md, which is read every cycle | SKILL.md:27 and references/harnesses.md:46 (d) carry the same state-write rule; harnesses.md:51-53 Sources list unused at runtime | S | done | 005 |
| IC-032 | P1 | 4.5 | Security | Audit guard deny-list is bypassable (`/bin/rm`, `\rm`, `sh -c`, `git -C . commit`, interpreters, touch/mkdir/curl -o) | hooks/audit-guard.sh:23 needs rm after start/;/&/\|/space; :30 needs subcommand right after `git `; :35 blanks quoted strings before the `>` check | M | done | 005 |
| IC-033 | P1 | 4.5 | Security | Guard hook matches only Bash, so Write/Edit/NotebookEdit are unguarded during phases 0-3 | hooks/hooks.json:5 `"matcher": "Bash"`; SKILL.md "Make no file edits outside docs/improvement/" is prose only | M | done | 005 |
| IC-034 | P1 | 4.5 | DX/CI-CD/dependencies | CI runs only ubuntu-latest with no shellcheck or `sh -n`; macOS and Git Bash portability untested | .github/workflows/check.yml:9 `runs-on: ubuntu-latest`, :12 only `sh evals/check-skill.sh`; README.md:92 promises Git Bash on Windows | M | done | 005 |
| IC-035 | P1 | 4.0 | Stability | install.sh deletes the old install before copying the new one, and its ownership check fails on CRLF | install.sh:86-90 `rm -rf "$t"` then `cp -R "$src" "$t"`; `grep -qx` on SKILL.md name line | S | done | 005 |
| IC-036 | P1 | 4.0 | Observability & ops | Cost block is prose-only, often `?`, and never compared across cycles | templates/cycle-report.md Cost block `Tokens ... ? when no usage was shown`; cycles/003 report agent tokens `?`; no phase reads it | S | done | 005 |
| IC-037 | P2 | 9.0 | New features | proposal: dedupe drops findings that match a `rejected` item | references/scoring.md Dedupe handles only `done`; templates/backlog.md says `rejected` = not re-proposed, but nothing enforces it | S | done | 006 |
| IC-038 | P2 | 6.0 | New features | proposal: phase 0 reads the previous report's Next-cycle candidates and seeds the Recommended set | SKILL.md phase 6 writes `Next-cycle candidates`; phase 0 step 1 never reads it; cycles/003-2026-11-17.md:114-117 | S | done | 006 |
| IC-039 | P2 | 6.0 | New features | proposal: archive old `done`/`rejected` backlog rows (README 1.4.0 promises backlog caps) | README.md:104 "caps in backlog template"; templates/backlog.md has no cap; BACKLOG.md 18 of 19 rows done before cycle 004 | S | done | 006 |
| IC-040 | P2 | 4.0 | New features | proposal: refuted findings count in the per-dimension precision ledger | SKILL.md writes a Refuted findings table; references/scoring.md precision rule counts only shown/acted | S | done | 006 |
| IC-041 | P2 | 4.0 | New features | proposal: read-only "show backlog" trigger that prints status without running an audit | SKILL.md phase 3 shows only the top 10; README.md:56-65 trigger list has no status view | S | done | 006 |
| IC-042 | P2 | 4.0 | New features | proposal: known-true extra defects file so benchmark PRECISION stops penalising real findings | cycles/003-2026-11-17.md:80-81 `PRECISION 5/11`, six unmatched rows were real issues; next-cycle candidate at :117 | S | done | 006 |
| IC-043 | P2 | 2.0 | Code quality & tests | score-backlog.sh lets one row satisfy several expected defects and an empty keyword match everything | evals/score-backlog.sh:28-31 no one-to-one matching; :30 `grep -qiE -- "$kw"` with empty kw; :23 tab IFS collapses empty fields | M | done | 006 |
| IC-044 | P2 | 2.0 | Code quality & tests | Group (b) gets no pre-run shell evidence and its Explore fallback is not read-only | SKILL.md phase 1 pre-runs shell evidence for group (a) only; references/harnesses.md:43 Explore for (b)/(c) has a shell | M | done | 006 |
| IC-045 | P2 | 2.0 | Performance | audit-guard.sh starts node on every Bash call while the marker exists (cycle 005: node now starts twice per call) | hooks/audit-guard.sh:9-10 `node -e` JSON parse per call | S | done | 006 |
| IC-046 | P2 | 2.0 | DX/CI-CD/dependencies | Cycle 002 report After-metrics row has two delta cells | docs/improvement/cycles/002-2026-11-17.md:114 `\| +13 (...) \| +12 (...) \|` | S | done | 006 |
| IC-047 | P2 | 2.0 | New features | proposal: store full new-idea records per item so carried-over ideas keep first slice and verify command | references/new-idea.md:40 requires a full record, :48-49 puts it only in that cycle's report; SKILL.md:32 loads only the latest report | M | done | 006 |
| IC-048 | P1 | 9.0 | DX/CI-CD/dependencies | Version still 2.3.0 with no changelog entry for the cycle 004-006 work | .claude-plugin/plugin.json:4 "version": "2.3.0" before release; README.md top changelog line was 2.3.0 | S | done | 006 |
| IC-049 | P1 | 6.0 | Code quality & tests | Audit-only phase 3 is ambiguous: scenario S3 run printed neither the top-10 table nor the no-items note | SKILL.md phase 3 step 1 shows the top 10, step 2 says audit-only skips the question; evals/scenarios.md S3 Expected expects a note that no items were picked; cycles/007-2026-11-17.md S3 | S | proposed | 007 |
| IC-050 | P1 | 9.0 | Code quality & tests | Hotspot factor is applied inconsistently when every file has the same commit count | references/scoring.md:11 hot files = top max(3, ceil(10%)); cycle 007 runs S1, S3, S4, S5, S6, S7 had 1 commit per file: S1 applied x1.5 (IC-001 reached P0 only through it), the others used factor 1 | S | proposed | 007 |
| IC-051 | P2 | 3.0 | UX & accessibility | Phase 0 step 0 asks for the state location even when target and cwd are the same folder, so both options are identical | SKILL.md phase 0 step 0 `target docs/improvement/ or the cwd`; cycle 007 run S9 offered two identical options | S | proposed | 007 |

## Archive

When the main table has more than 40 rows, move rows with status `done`, `stale` or `rejected` whose Cycle is at least 2 cycles before the current one here, unchanged and in ID order. Archived rows keep their IDs, are never re-proposed, and still count for dedupe.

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
| IC-020 | P0 | 9.0 | Stability | Stale `.audit-active` marker blocks all mutating Bash in later sessions, and the marker is not gitignored | hooks/audit-guard.sh:5-6 `[ -e "$marker" ] \|\| exit 0` with no age check; no .gitignore in repo; SKILL.md removes a leftover marker only when the skill runs again | S | done | 004 |
| IC-021 | P1 | 9.0 | Code quality & tests | No check keeps agents/*.md tool lists read-only, so the IC-007 fix can silently regress | agents/auditor.md:4 `tools: Read, Grep, Glob`; evals/check-skill.sh:106-112 checks only that agents/<name>.md exists, never the `tools:` line | S | done | 004 |
| IC-022 | P1 | 9.0 | Code quality & tests | Dimension names differ between dimensions.md headings and the report template, breaking the dedupe key | references/dimensions.md:125 `UX and accessibility`, :141 `Code quality and tests`, :160 `DX, CI/CD and dependencies`, :177 `Observability and ops` vs templates/cycle-report.md `UX & accessibility`, `Code quality & tests`, `DX/CI-CD/dependencies`, `Observability & ops`; SKILL.md brief says "one of the 9 names" without listing them | S | done | 004 |
| IC-023 | P1 | 9.0 | DX/CI-CD/dependencies | Version still 2.2.0 and no changelog entry for cycle 002-003 work (guard hook, refute gate, benchmark, LICENSE) | .claude-plugin/plugin.json:4 `"version": "2.2.0"`; README.md:97 top changelog line is 2.2.0; cycles/002-2026-11-17.md:137 planned release 2.3.0 | S | done | 004 |
| IC-025 | P1 | 6.0 | Security | CI workflow has no `permissions:` block and pins actions/checkout to a mutable tag | .github/workflows/check.yml:11 `uses: actions/checkout@v4`; no `permissions:` key in the file | S | done | 004 |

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
