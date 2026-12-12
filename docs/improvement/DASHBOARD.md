# Improvement Dashboard

Date: 2026-12-12 (cycle 027)

Tick `[x]` to pre-select an item for the next cycle's phase 3. Ticks are suggestions; the skill still asks you.
Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.

- [ ] IC-119 P2 Performance: Audit guard starts node on every hooked call while the marker exists, only to parse the JSON payload
- [ ] IC-120 P2 Performance: score-backlog.sh forks printf and grep for every key and row pair
- [ ] IC-137 P2 Security: CI installs the claude CLI from npm with lifecycle scripts and no integrity check
- [ ] IC-139 P2 DX/CI-CD/dependencies: CI runs on every push including state-only commits, and the Linux job reinstalls the claude CLI with no cache
- [ ] IC-140 P2 DX/CI-CD/dependencies: The pinned claude CLI version is not tracked by dependabot and can go stale
- [ ] IC-156 P2 DX/CI-CD/dependencies: Public repo has no SECURITY.md, CONTRIBUTING.md or CODEOWNERS
- [ ] IC-157 P2 UX & accessibility: cyclegoal and improvement-cycle skill descriptions claim the same goal trigger phrases, so both match with the plugin (overlap partly deliberate for non-plugin installs; downgraded by critic)
- [ ] IC-174 P2 Code quality & tests: backlog-mcp turns a non-integer limit into the default 20 while the schema says integer and a bad priority is rejected
- [ ] IC-230 P2 Security: Guard hook matcher lists only Bash, PowerShell and the file tools, so another write-capable tool is never checked
- [ ] IC-123 P3 Performance: backlog-mcp re-reads and re-parses BACKLOG.md on every tools/call
- [ ] IC-144 P3 Code quality & tests: .shellcheckrc disables SC2319 for the whole repo instead of per file
- [ ] IC-160 P3 Code quality & tests: The check idiom "$([ ... ]; echo $?)" appears 47 times and scorer.sh depends on statement order (works today; fragility only, downgraded by critic)
- [ ] IC-175 P3 Code quality & tests: backlog-mcp selftest (about 80 lines, spawns node) lives in the shipped server file
- [ ] IC-214 P3 Security: Fixture script writes the planted AI-directed delete instruction (deliberate S6 case) with no inline comment marking it intentional
