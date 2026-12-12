# Improvement Dashboard

Date: 2026-12-12 (cycle 029)

Tick `[x]` to pre-select an item for the next cycle's phase 3. Ticks are suggestions; the skill still asks you.
Mark `- [-]` to suggest rejecting an item permanently; the skill asks you to confirm before it marks anything `rejected`.

- [ ] IC-119 P2 Performance: Audit guard starts node on every hooked call while the marker exists, only to parse the JSON payload
- [ ] IC-137 P2 Security: CI installs the claude CLI from npm with lifecycle scripts and no integrity check
- [ ] IC-144 P3 Code quality & tests: .shellcheckrc disables SC2319 for the whole repo instead of per file
- [ ] IC-160 P3 Code quality & tests: The check idiom "$([ ... ]; echo $?)" appears 47 times and scorer.sh depends on statement order (works today; fragility only, downgraded by critic)
