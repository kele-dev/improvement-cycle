# Improvement Dashboard

Date: 2026-11-22 (cycle 015)

Tick `[x]` to pre-select an item for the next cycle's phase 3. Ticks are suggestions; the skill still asks you.
Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.

- [ ] IC-108 P1 Stability: Interrupted install between the two mv calls leaves the old install stranded as .old.<pid> with no restore
- [ ] IC-109 P1 Observability & ops: Marker mtime is never refreshed, so an audit longer than 4 hours loses the guard mid-run (follow-up of IC-065)
- [ ] IC-110 P1 DX/CI-CD/dependencies: No release tags, so a plugin version cannot be mapped to an immutable commit
- [ ] IC-111 P1 DX/CI-CD/dependencies: Dependabot update to actions/checkout 7.0.1 is open and undecided while CI pins v4.4.0
- [ ] IC-112 P1 Code quality & tests: guard.sh duplicates about 20 hook cases between the full and no-node lists
- [ ] IC-113 P1 UX & accessibility: Installer prints no success line and a dry run prints the same lines as a real install
- [ ] IC-114 P1 UX & accessibility: Stale-marker notice repeats on every Bash, Write and Edit call until the marker is removed
- [ ] IC-130 P1 Observability & ops: backlog-mcp swallows every failure and writes no diagnostic to stderr
- [ ] IC-131 P1 UX & accessibility: install.sh prints the same usage line for any bad argument, has no --help and never names the bad token
- [ ] IC-132 P2 New features: proposal: read-only show last cycle view that summarises the newest cycle report (picks, results, blocked, next-cycle candidates) without an audit
- [ ] IC-115 P2 New features: proposal: back up BACKLOG.md and DASHBOARD.md before rewriting them when the state directory is not in git
- [ ] IC-133 P2 New features: proposal: read-only prerequisite check for sh, node 18+, git and Git Bash on Windows that names what is missing before a run
- [ ] IC-116 P2 UX & accessibility: Goal edit flow puts None only in the second field question, so fields in question 1 plus None in question 2 is undefined
- [ ] IC-117 P2 UX & accessibility: README harness table uses "group a inline" without defining group a
- [ ] IC-134 P2 Code quality & tests: check area files depend on undeclared globals and on each other's load order
- [ ] IC-118 P2 Performance: check-skill spends its 66 s mostly on one hook process per case (about 130 cases)
- [ ] IC-119 P2 Performance: Audit guard starts node on every hooked call while the marker exists, only to parse the JSON payload
- [ ] IC-120 P2 Performance: score-backlog.sh forks printf and grep for every key and row pair
- [ ] IC-135 P2 Observability & ops: Guard deny message names no rule or command, and exit-0 stderr notices may never be shown
- [ ] IC-136 P2 Security: backlog-mcp result returns title and evidence as raw text with no in-band data marker
- [ ] IC-137 P2 Security: CI installs the claude CLI from npm with lifecycle scripts and no integrity check
- [ ] IC-138 P2 Performance: manifest.sh starts node three times to read plugin.json
- [ ] IC-139 P2 DX/CI-CD/dependencies: CI runs on every push including state-only commits, and the Linux job reinstalls the claude CLI with no cache
- [ ] IC-140 P2 DX/CI-CD/dependencies: The pinned claude CLI version is not tracked by dependabot and can go stale
- [ ] IC-141 P2 UX & accessibility: install.sh --remove deletes without a confirmation step (guarded by the name check and --dry-run)
- [ ] IC-142 P2 UX & accessibility: A mistyped --project path is created silently by mkdir -p
- [ ] IC-143 P2 UX & accessibility: Install refusal errors say what is wrong but not the next step
- [ ] IC-121 P3 Performance: SKILL.md is loaded in full every cycle and five lines exceed 900 characters
- [ ] IC-122 P3 Code quality & tests: Several checks assert exact SKILL.md prose, so rewording breaks CI without a behaviour change
- [ ] IC-123 P3 Performance: backlog-mcp re-reads and re-parses BACKLOG.md on every tools/call
- [ ] IC-124 P3 Code quality & tests: backlog-mcp selftest ENOENT path loses its backslashes, so the leak case is not a real Windows path
- [ ] IC-144 P3 Code quality & tests: .shellcheckrc disables SC2319 for the whole repo instead of per file
