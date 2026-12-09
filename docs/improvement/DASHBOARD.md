# Improvement Dashboard

Date: 2026-12-08 (cycle 022)

Tick `[x]` to pre-select an item for the next cycle's phase 3. Ticks are suggestions; the skill still asks you.
Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.

- [ ] IC-110 P1 DX/CI-CD/dependencies: No release tags, so a plugin version cannot be mapped to an immutable commit
- [ ] IC-112 P1 Code quality & tests: guard.sh duplicates about 20 hook cases between the full and no-node lists
- [ ] IC-206 P1 DX/CI-CD/dependencies: CI shellcheck uses the runner image version with no install step or pin
- [ ] IC-226 P1 Stability: Nothing checks that the guard hook actually runs after the marker is created, so a hook that cannot start (no sh, crash) leaves the audit unguarded without notice
- [ ] IC-229 P2 New features: new-idea records need an IC ID in phase 1, but IDs are assigned in phase 2 step 4 and no rule orders the two
- [ ] IC-116 P2 UX & accessibility: Goal edit flow puts None only in the second field question, so fields in question 1 plus None in question 2 is undefined
- [ ] IC-134 P2 Code quality & tests: check area files depend on undeclared globals and on each other's load order
- [ ] IC-152 P2 DX/CI-CD/dependencies: CI workflow is never parsed or linted; check-skill only greps its text
- [ ] IC-153 P2 UX & accessibility: README install section has no failure step for the private-repo access requirement (hotspot x1.5)
- [ ] IC-154 P2 New features: proposal: list unmerged local improve/* and feature/* branches in phase 0 or the status view (read-only)
- [ ] IC-208 P2 Code quality & tests: guard_cases is one function of about 380 lines, so a group of cases cannot run or report on its own
- [ ] IC-210 P2 Stability: Audit guard fails open without a notice when CLAUDE_PROJECT_DIR is unset and the hook cwd is not the project root
- [ ] IC-211 P2 UX & accessibility: Guard block message names a rule token (git-config-exec, redirect-in-substitution) that no document explains
- [ ] IC-228 P2 UX & accessibility: cyclegoal says it writes only GOALS.md, but SKILL.md asks for a .GOALS.md.prev backup before any GOALS.md rewrite
- [ ] IC-119 P2 Performance: Audit guard starts node on every hooked call while the marker exists, only to parse the JSON payload
- [ ] IC-120 P2 Performance: score-backlog.sh forks printf and grep for every key and row pair
- [ ] IC-136 P2 Security: backlog-mcp result returns title and evidence as raw text with no in-band data marker
- [ ] IC-137 P2 Security: CI installs the claude CLI from npm with lifecycle scripts and no integrity check
- [ ] IC-138 P2 Performance: manifest.sh starts node three times to read plugin.json
- [ ] IC-139 P2 DX/CI-CD/dependencies: CI runs on every push including state-only commits, and the Linux job reinstalls the claude CLI with no cache
- [ ] IC-140 P2 DX/CI-CD/dependencies: The pinned claude CLI version is not tracked by dependabot and can go stale
- [ ] IC-141 P2 UX & accessibility: install.sh --remove deletes without a confirmation step (guarded by the name check and --dry-run)
- [ ] IC-156 P2 DX/CI-CD/dependencies: Public repo has no SECURITY.md, CONTRIBUTING.md or CODEOWNERS
- [ ] IC-157 P2 UX & accessibility: cyclegoal and improvement-cycle skill descriptions claim the same goal trigger phrases, so both match with the plugin (overlap partly deliberate for non-plugin installs; downgraded by critic)
- [ ] IC-172 P2 Stability: backlog-mcp buffers a whole input line before the 1 MB MAX_LINE check
- [ ] IC-173 P2 DX/CI-CD/dependencies: Plugin repo .gitignore does not ignore docs/improvement/.audit-active, though README says it is never committed
- [ ] IC-174 P2 Code quality & tests: backlog-mcp turns a non-integer limit into the default 20 while the schema says integer and a bad priority is rejected
- [ ] IC-183 P2 Observability & ops: The guard hook entry has no timeout and the MCP server reports a hardcoded version 0.1.0
- [ ] IC-212 P2 Code quality & tests: Real-backlog band check skips blocked rows although scoring.md counts blocked as open
- [ ] IC-230 P2 Security: Guard hook matcher lists only Bash, PowerShell and the file tools, so another write-capable tool is never checked
- [ ] IC-231 P2 Stability: install.sh with several targets stops at the first failed move with no summary of which harnesses were installed
- [ ] IC-232 P2 Code quality & tests: manifest.sh harness-table check matches harness ids as substrings of the first cell
- [ ] IC-233 P2 Code quality & tests: Standards staleness check reads the date from fixed line 3 of standards.md and is silent when it does not parse
- [ ] IC-123 P3 Performance: backlog-mcp re-reads and re-parses BACKLOG.md on every tools/call
- [ ] IC-144 P3 Code quality & tests: .shellcheckrc disables SC2319 for the whole repo instead of per file
- [ ] IC-160 P3 Code quality & tests: The check idiom "$([ ... ]; echo $?)" appears 47 times and scorer.sh depends on statement order (works today; fragility only, downgraded by critic)
- [ ] IC-175 P3 Code quality & tests: backlog-mcp selftest (about 80 lines, spawns node) lives in the shipped server file
- [ ] IC-214 P3 Security: Fixture script writes the planted AI-directed delete instruction (deliberate S6 case) with no inline comment marking it intentional
