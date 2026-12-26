# Improvement Dashboard

Date: 2026-12-26 (cycle 038)

Tick `[x]` to pre-select an item for the next cycle's phase 3. Ticks are suggestions; the skill still asks you.
Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.

- [ ] IC-316 P1 Security: sed -i.bak/-Ei, env -S split-string, and bundled Python short flags (python -uc"...") bypass both audit guards
- [ ] IC-317 P1 Security: curl -sI allows --remote-name-all and exfil long flags (--header, --cookie, --user, --user-agent, --url-query, -e/--referer), and no-node audit-guard.sh skips per-segment curl checks
- [ ] IC-320 P1 Observability & ops: .guard.log discards the specific block rule token and mislabels non-git blocks mentioning git as git-write
- [ ] IC-321 P1 Security: hooks/audit-guard.mjs and hooks/audit-guard.sh follow symlinks when writing .guard.log and .guard.stale
- [ ] IC-323 P1 Stability: Disposable git repos in run-live-benchmark.mjs, prove-guard.mjs, and scenario-fixtures.sh omit commit.gpgsign=false, failing on commit-signing workstations
- [ ] IC-326 P1 New features: proposal: Add automated goal-partner target-tracking verification to evals/run-live-benchmark.mjs and evals/run-behavioral-evals.mjs
- [ ] IC-327 P1 Code quality & tests: evals/checks/guard-batch.mjs lacks PowerShell parity tests for 45+ guarded cmdlets, aliases, .NET writers, and pwsh normalization
- [ ] IC-328 P1 Code quality & tests: scripts/lint-skill.mjs ignores warnings in --selftest, skips references/ budgets, and is unasserted in check-skill.sh
- [ ] IC-329 P1 Performance: evals/run-behavioral-evals.mjs spawns ~62 sequential node subprocesses (19s) and duplicates run-live-benchmark.mjs --adapter mock
- [ ] IC-330 P1 Performance: evals/checks/installer.sh invokes sh install.sh 47 times and install.sh forks subshells and grep per harness
- [ ] IC-331 P1 Performance: evals/checks/scorer.sh and evals/scenario-fixtures.sh spawn 8 score-backlog.sh runs and 49 git subprocesses duplicating s1
- [ ] IC-332 P1 Stability: cycle-state.mjs parseBacklogFull() parses rows after post-Archive headings, and cycle-state.mjs / fingerprint-backlog.mjs leave state I/O throws uncaught without CLI subprocess tests
- [ ] IC-333 P1 Observability & ops: scripts/install.mjs crashes without a multi-target installed/failed/remaining summary when an install or guard merge fails mid-run
- [ ] IC-334 P1 Code quality & tests: scripts/sarif-bridge.mjs CLI file I/O (export --out, ingest --in) has no automated --selftest coverage
- [ ] IC-335 P2 DX/CI-CD/dependencies: .github/dependabot.yml omits npm updates for .github/claude-cli/package-lock.json
