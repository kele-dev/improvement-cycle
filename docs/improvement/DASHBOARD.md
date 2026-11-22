# Improvement Dashboard

Date: 2026-11-22 (cycle 014)

Tick `[x]` to pre-select an item for the next cycle's phase 3. Ticks are suggestions; the skill still asks you.
Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.

- [ ] IC-103 P1 Code quality & tests: Guard path handling and tests ignore Windows-style payload paths (backslash or drive-letter prefix not normalized before the docs/improvement strip)
- [ ] IC-104 P1 DX/CI-CD/dependencies: Standards staleness WARN uses GNU-only date -d and silently never fires on macOS
- [ ] IC-105 P1 UX & accessibility: README "first run asks" list omits the goal interview and the per-run "Goal unchanged?" question
- [ ] IC-125 P1 Code quality & tests: regression of IC-060, IC-062, IC-066, IC-084, IC-087, IC-091, IC-092: recorded Guard lines grep evals/check-skill.sh, but the checks moved to evals/checks/ in d1f9764
- [ ] IC-106 P1 Security: Audit guard is silently off when the state directory is not under CLAUDE_PROJECT_DIR (other target path or session opened in a parent folder)
- [ ] IC-107 P1 Security: Guard deny-list misses sh or bash running a script file, make, npm run, test or exec, npx, and git diff or log --output=
- [ ] IC-108 P1 Stability: Interrupted install between the two mv calls leaves the old install stranded as .old.<pid> with no restore
- [ ] IC-109 P1 Observability & ops: Marker mtime is never refreshed, so an audit longer than 4 hours loses the guard mid-run (follow-up of IC-065)
- [ ] IC-110 P1 DX/CI-CD/dependencies: No release tags, so a plugin version cannot be mapped to an immutable commit
- [ ] IC-111 P1 DX/CI-CD/dependencies: Dependabot update to actions/checkout 7.0.1 is open and undecided while CI pins v4.4.0
- [ ] IC-112 P1 Code quality & tests: guard.sh duplicates about 20 hook cases between the full and no-node lists
- [ ] IC-113 P1 UX & accessibility: Installer prints no success line and a dry run prints the same lines as a real install
- [ ] IC-114 P1 UX & accessibility: Stale-marker notice repeats on every Bash, Write and Edit call until the marker is removed
- [ ] IC-115 P2 New features: proposal: back up BACKLOG.md and DASHBOARD.md before rewriting them when the state directory is not in git
- [ ] IC-116 P2 UX & accessibility: Goal edit flow puts None only in the second field question, so fields in question 1 plus None in question 2 is undefined
- [ ] IC-117 P2 UX & accessibility: README harness table uses "group a inline" without defining group a
- [ ] IC-118 P2 Performance: check-skill spends its 66 s mostly on one hook process per case (about 130 cases)
- [ ] IC-119 P2 Performance: Audit guard starts node on every hooked call while the marker exists, only to parse the JSON payload
- [ ] IC-120 P2 Performance: score-backlog.sh forks printf and grep for every key and row pair
- [ ] IC-121 P3 Performance: SKILL.md is loaded in full every cycle and five lines exceed 900 characters
- [ ] IC-122 P3 Code quality & tests: Several checks assert exact SKILL.md prose, so rewording breaks CI without a behaviour change
- [ ] IC-123 P3 Performance: backlog-mcp re-reads and re-parses BACKLOG.md on every tools/call
- [ ] IC-124 P3 Code quality & tests: backlog-mcp selftest ENOENT path loses its backslashes, so the leak case is not a real Windows path
