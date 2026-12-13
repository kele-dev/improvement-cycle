# Improvement Dashboard

Date: 2026-12-13 (cycle 031)

Tick `[x]` to pre-select an item for the next cycle's phase 3. Ticks are suggestions; the skill still asks you.
Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.

- [ ] IC-250 P1 Security: Path traversal in untrusted BACKLOG.md evidence reads files outside repo in fingerprint-backlog.mjs
- [ ] IC-251 P1 Stability: proveGuard turns subprocess ENOENT or ETIMEDOUT into exit code 1, falsely proving red-green or fail-on-head
- [ ] IC-252 P1 Stability: run-live-benchmark.mjs fails with score-backlog.sh failed: undefined when sh is absent on Windows PATH
- [ ] IC-253 P1 Stability: backlog-mcp.mjs drops blocked (<reason>) rows and uses non-word-bounded Archive split
- [ ] IC-254 P1 Performance: audit-guard.sh forks cygpath -m on every hooked call on Windows when CLAUDE_PROJECT_DIR uses backslashes
- [ ] IC-255 P1 DX/CI-CD/dependencies: CONTRIBUTING.md duplicates checks while omitting selftest scripts and check.yml comment is stale
- [ ] IC-256 P1 Stability: check-diff-budget.mjs misclassifies git renames as out-of-scope
- [ ] IC-257 P1 Code quality & tests: run-behavioral-evals.mjs lacks parity tests for install.mjs core safety paths
- [ ] IC-258 P1 Observability & ops: backlog-mcp internal errors lack stderr log and sarif-bridge JSON.parse lacks try/catch
- [ ] IC-259 P2 New features: proposal: Add non-plugin claude support to install.mjs --with-guard
- [ ] IC-260 P2 New features: proposal: Auto-refresh already-installed cross-harness guard hooks on install.mjs --update
- [ ] IC-261 P2 New features: proposal: Wire optional cycle-state.mjs usage into Phase 0 pre-marker and Phase 6 post-marker docs
- [ ] IC-262 P2 New features: proposal: Support Archive lookup in backlog-mcp get_item
- [ ] IC-263 P2 Stability: install.mjs --link --with-guard crashes unhandled on Windows, swallows rollback errors, and writes hook JSON non-atomically
- [ ] IC-264 P2 Stability: cycle-state.mjs archive mixes CRLF/LF on tailPart and lacks existsSync, cycle integer, and 0-report trend guards
- [ ] IC-265 P2 Stability: CLI entry guards using path.resolve silently no-op when scripts are invoked via symlink
- [ ] IC-266 P2 Performance: fingerprint-backlog.mjs scans enclosing symbols in O(L^2) per anchor and re-reads files per row
