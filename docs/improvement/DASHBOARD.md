# Improvement Dashboard

Date: 2026-12-03 (cycle 021)

Tick `[x]` to pre-select an item for the next cycle's phase 3. Ticks are suggestions; the skill still asks you.
Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.

- [ ] IC-201 P1 UX & accessibility: Skill description does not name the show IC-nnn item view, so that request may not route to the skill
- [ ] IC-202 P1 UX & accessibility: show last cycle lists a Status value partial that the cycle report template never defines
- [ ] IC-203 P1 UX & accessibility: Status view has no row cap while phase 3 caps the More-open line at 30; 42 items are open
- [ ] IC-110 P1 DX/CI-CD/dependencies: No release tags, so a plugin version cannot be mapped to an immutable commit
- [ ] IC-112 P1 Code quality & tests: guard.sh duplicates about 20 hook cases between the full and no-node lists
- [ ] IC-205 P1 UX & accessibility: install.sh --remove --dry-run prints would remove for folders that a real run reports as not installed
- [ ] IC-206 P1 DX/CI-CD/dependencies: CI shellcheck uses the runner image version with no install step or pin
- [ ] IC-116 P2 UX & accessibility: Goal edit flow puts None only in the second field question, so fields in question 1 plus None in question 2 is undefined
- [ ] IC-117 P2 UX & accessibility: README harness table uses "group a inline" without defining group a
- [ ] IC-134 P2 Code quality & tests: check area files depend on undeclared globals and on each other's load order
- [ ] IC-152 P2 DX/CI-CD/dependencies: CI workflow is never parsed or linted; check-skill only greps its text
- [ ] IC-153 P2 UX & accessibility: README install section has no failure step for the private-repo access requirement (hotspot x1.5)
- [ ] IC-154 P2 New features: proposal: list unmerged local improve/* and feature/* branches in phase 0 or the status view (read-only)
- [ ] IC-207 P2 Code quality & tests: Audit guard keeps its deny policy in one grep with 36 patterns and names the rule by a family word match, so the reported rule can be wrong
- [ ] IC-208 P2 Code quality & tests: guard_cases is one function of about 380 lines, so a group of cases cannot run or report on its own
- [ ] IC-209 P2 Observability & ops: .guard.log has no size cap or rotation while the marker exists
- [ ] IC-210 P2 Stability: Audit guard fails open without a notice when CLAUDE_PROJECT_DIR is unset and the hook cwd is not the project root
- [ ] IC-211 P2 UX & accessibility: Guard block message names a rule token (git-config-exec, redirect-in-substitution) that no document explains
- [ ] IC-119 P2 Performance: Audit guard starts node on every hooked call while the marker exists, only to parse the JSON payload
- [ ] IC-120 P2 Performance: score-backlog.sh forks printf and grep for every key and row pair
- [ ] IC-136 P2 Security: backlog-mcp result returns title and evidence as raw text with no in-band data marker
- [ ] IC-137 P2 Security: CI installs the claude CLI from npm with lifecycle scripts and no integrity check
- [ ] IC-138 P2 Performance: manifest.sh starts node three times to read plugin.json
- [ ] IC-139 P2 DX/CI-CD/dependencies: CI runs on every push including state-only commits, and the Linux job reinstalls the claude CLI with no cache
- [ ] IC-140 P2 DX/CI-CD/dependencies: The pinned claude CLI version is not tracked by dependabot and can go stale
- [ ] IC-141 P2 UX & accessibility: install.sh --remove deletes without a confirmation step (guarded by the name check and --dry-run)
- [ ] IC-143 P2 UX & accessibility: Install refusal errors say what is wrong but not the next step
- [ ] IC-155 P2 Security: CI checkout keeps the GITHUB_TOKEN in .git/config (no persist-credentials: false) while later steps run npm install -g and repo scripts; token is contents: read
- [ ] IC-156 P2 DX/CI-CD/dependencies: Public repo has no SECURITY.md, CONTRIBUTING.md or CODEOWNERS
- [ ] IC-157 P2 UX & accessibility: cyclegoal and improvement-cycle skill descriptions claim the same goal trigger phrases, so both match with the plugin (overlap partly deliberate for non-plugin installs; downgraded by critic)
- [ ] IC-158 P2 UX & accessibility: install.sh never installs skills/cyclegoal, so non-plugin harnesses have only the phrase route (documented limitation; downgraded by critic)
- [ ] IC-159 P2 New features: proposal: read-only install.sh --status listing installed harness folders and their versions
- [ ] IC-172 P2 Stability: backlog-mcp buffers a whole input line before the 1 MB MAX_LINE check
- [ ] IC-173 P2 DX/CI-CD/dependencies: Plugin repo .gitignore does not ignore docs/improvement/.audit-active, though README says it is never committed
- [ ] IC-174 P2 Code quality & tests: backlog-mcp turns a non-integer limit into the default 20 while the schema says integer and a bad priority is rejected
- [ ] IC-183 P2 Observability & ops: The guard hook entry has no timeout and the MCP server reports a hardcoded version 0.1.0
- [ ] IC-184 P2 Code quality & tests: CI backlog-mcp selftest output is discarded, so a failure names no failing case
- [ ] IC-185 P2 DX/CI-CD/dependencies: CI loops over tracked shell files with unquoted command substitution, so a path with a space would break sh -n and shellcheck
- [ ] IC-186 P2 Code quality & tests: scorer.sh removes its mktemp directory inline with no trap, unlike installer.sh and score-backlog.sh
- [ ] IC-192 P2 Observability & ops: open-unparsed is logged for JSON that parses but has no tool_name (file-tool payload), which inflates guard_open in the cycle Metrics line
- [ ] IC-212 P2 Code quality & tests: Real-backlog band check skips blocked rows although scoring.md counts blocked as open
- [ ] IC-213 P2 New features: proposal: backlog-mcp get_item tool returns one item by ID, like the show IC-nnn view
- [ ] IC-131 P3 UX & accessibility: install.sh prints the same usage line for any bad argument, has no --help and never names the bad token
- [ ] IC-121 P3 Performance: SKILL.md is loaded in full every cycle and five lines exceed 900 characters
- [ ] IC-122 P3 Code quality & tests: Several checks assert exact SKILL.md prose, so rewording breaks CI without a behaviour change
- [ ] IC-123 P3 Performance: backlog-mcp re-reads and re-parses BACKLOG.md on every tools/call
- [ ] IC-124 P3 Code quality & tests: backlog-mcp selftest ENOENT path loses its backslashes, so the leak case is not a real Windows path
- [ ] IC-144 P3 Code quality & tests: .shellcheckrc disables SC2319 for the whole repo instead of per file
- [ ] IC-160 P3 Code quality & tests: The check idiom "$([ ... ]; echo $?)" appears 47 times and scorer.sh depends on statement order (works today; fragility only, downgraded by critic)
- [ ] IC-161 P3 Performance: audit-guard.sh reads stdin before testing for the marker, so every hooked call pays for it even outside an audit (related to IC-119)
- [ ] IC-162 P3 UX & accessibility: install.sh redirect order prints a shell cannot-open error before the refusal when SKILL.md is missing
- [ ] IC-175 P3 Code quality & tests: backlog-mcp selftest (about 80 lines, spawns node) lives in the shipped server file
- [ ] IC-189 P3 UX & accessibility: install.sh success line gives no next step (trigger phrase, restart the harness)
- [ ] IC-214 P3 Security: Fixture script writes the planted AI-directed delete instruction (deliberate S6 case) with no inline comment marking it intentional
