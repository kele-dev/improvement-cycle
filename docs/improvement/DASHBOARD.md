# Improvement Dashboard

Date: 2026-11-23 (cycle 017)

Tick `[x]` to pre-select an item for the next cycle's phase 3. Ticks are suggestions; the skill still asks you.
Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.

- [ ] IC-110 P1 DX/CI-CD/dependencies: No release tags, so a plugin version cannot be mapped to an immutable commit
- [ ] IC-112 P1 Code quality & tests: guard.sh duplicates about 20 hook cases between the full and no-node lists
- [ ] IC-131 P1 UX & accessibility: install.sh prints the same usage line for any bad argument, has no --help and never names the bad token
- [ ] IC-150 P1 UX & accessibility: Guard block message offers only a POSIX rm -f command, no Windows or file-manager alternative (low: README says Git Bash is required)
- [ ] IC-151 P1 UX & accessibility: The guard hook runs via sh; when sh is not on PATH it silently does not run and README Requirements do not mention it (confidence 1, needs investigation)
- [ ] IC-169 P1 UX & accessibility: install.sh prints previous install restored even when the rollback move failed
- [ ] IC-170 P1 UX & accessibility: backlog-mcp read errors do not mention IC_STATE_DIR or a next step
- [ ] IC-171 P1 Code quality & tests: Drive-letter guard cases are skipped silently when the temp root is not a Git Bash /x/ path
- [ ] IC-116 P2 UX & accessibility: Goal edit flow puts None only in the second field question, so fields in question 1 plus None in question 2 is undefined
- [ ] IC-117 P2 UX & accessibility: README harness table uses "group a inline" without defining group a
- [ ] IC-118 P2 Performance: check-skill spends its 66 s mostly on one hook process per case (about 130 cases)
- [ ] IC-119 P2 Performance: Audit guard starts node on every hooked call while the marker exists, only to parse the JSON payload
- [ ] IC-120 P2 Performance: score-backlog.sh forks printf and grep for every key and row pair
- [ ] IC-132 P2 New features: proposal: read-only show last cycle view that summarises the newest cycle report (picks, results, blocked, next-cycle candidates) without an audit; hotspot x1.5, capped at P2
- [ ] IC-133 P2 New features: proposal: read-only prerequisite check for sh, node 18+, git and Git Bash on Windows that names what is missing before a run; capped at P2
- [ ] IC-134 P2 Code quality & tests: check area files depend on undeclared globals and on each other's load order
- [ ] IC-135 P2 Observability & ops: Guard deny message names no rule or command, and exit-0 stderr notices may never be shown
- [ ] IC-136 P2 Security: backlog-mcp result returns title and evidence as raw text with no in-band data marker
- [ ] IC-137 P2 Security: CI installs the claude CLI from npm with lifecycle scripts and no integrity check
- [ ] IC-138 P2 Performance: manifest.sh starts node three times to read plugin.json
- [ ] IC-139 P2 DX/CI-CD/dependencies: CI runs on every push including state-only commits, and the Linux job reinstalls the claude CLI with no cache
- [ ] IC-140 P2 DX/CI-CD/dependencies: The pinned claude CLI version is not tracked by dependabot and can go stale
- [ ] IC-141 P2 UX & accessibility: install.sh --remove deletes without a confirmation step (guarded by the name check and --dry-run)
- [ ] IC-142 P2 UX & accessibility: A mistyped --project path is created silently by mkdir -p
- [ ] IC-143 P2 UX & accessibility: Install refusal errors say what is wrong but not the next step
- [ ] IC-152 P2 DX/CI-CD/dependencies: CI workflow is never parsed or linted; check-skill only greps its text
- [ ] IC-153 P2 UX & accessibility: README install section has no failure step for the private-repo access requirement (hotspot x1.5)
- [ ] IC-154 P2 New features: proposal: list unmerged local improve/* and feature/* branches in phase 0 or the status view (read-only)
- [ ] IC-155 P2 Security: CI checkout keeps the GITHUB_TOKEN in .git/config (no persist-credentials: false) while later steps run npm install -g and repo scripts; token is contents: read
- [ ] IC-156 P2 DX/CI-CD/dependencies: Public repo has no SECURITY.md, CONTRIBUTING.md or CODEOWNERS
- [ ] IC-157 P2 UX & accessibility: cyclegoal and improvement-cycle skill descriptions claim the same goal trigger phrases, so both match with the plugin (overlap partly deliberate for non-plugin installs; downgraded by critic)
- [ ] IC-158 P2 UX & accessibility: install.sh never installs skills/cyclegoal, so non-plugin harnesses have only the phrase route (documented limitation; downgraded by critic)
- [ ] IC-159 P2 New features: proposal: read-only install.sh --status listing installed harness folders and their versions
- [ ] IC-172 P2 Stability: backlog-mcp buffers a whole input line before the 1 MB MAX_LINE check
- [ ] IC-173 P2 DX/CI-CD/dependencies: Plugin repo .gitignore does not ignore docs/improvement/.audit-active, though README says it is never committed
- [ ] IC-174 P2 Code quality & tests: backlog-mcp turns a non-integer limit into the default 20 while the schema says integer and a bad priority is rejected
- [ ] IC-121 P3 Performance: SKILL.md is loaded in full every cycle and five lines exceed 900 characters
- [ ] IC-122 P3 Code quality & tests: Several checks assert exact SKILL.md prose, so rewording breaks CI without a behaviour change
- [ ] IC-123 P3 Performance: backlog-mcp re-reads and re-parses BACKLOG.md on every tools/call
- [ ] IC-124 P3 Code quality & tests: backlog-mcp selftest ENOENT path loses its backslashes, so the leak case is not a real Windows path
- [ ] IC-144 P3 Code quality & tests: .shellcheckrc disables SC2319 for the whole repo instead of per file
- [ ] IC-160 P3 Code quality & tests: The check idiom "$([ ... ]; echo $?)" appears 47 times and scorer.sh depends on statement order (works today; fragility only, downgraded by critic)
- [ ] IC-161 P3 Performance: audit-guard.sh reads stdin before testing for the marker, so every hooked call pays for it even outside an audit (related to IC-119)
- [ ] IC-162 P3 UX & accessibility: install.sh redirect order prints a shell cannot-open error before the refusal when SKILL.md is missing
- [ ] IC-175 P3 Code quality & tests: backlog-mcp selftest (about 80 lines, spawns node) lives in the shipped server file
