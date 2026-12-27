# evals/

Checks for the improvement-cycle skill itself.

- `check-skill.sh`: static checks (frontmatter, description length, referenced files, template fields referenced by SKILL.md, README version and changelog, phase headings). Run it from any directory.
  - `checks/`: the area files (`skill.sh`, `manifest.sh`, `standards-goals.sh`, `installer.sh`, `guard.sh`, `scorer.sh`) that `check-skill.sh` sources in order; it keeps the setup, the `check` helper and the summary.
  - `harness-neutral`: no Claude-only tool or agent names under `skills/improvement-cycle` outside `references/harnesses.md`.
  - `harness-table`: every harness id in `install.sh` (`all_harnesses=`, the single list) has a row in `references/harnesses.md` and an install row in README.md.
  - `name-matches-folder`: the SKILL.md `name:` equals the skill folder name.
  - `installer-dry-run`: `install.sh all --dry-run` prints one target line per harness in `all_harnesses`.
  - `installer-copy`: `install.sh all` installs into the 4 distinct folders and a second run replaces them without nesting.
  - `installer-refuses-foreign`: `install.sh` refuses to replace a folder that is not an improvement-cycle install.
  - `installer-user`, `installer-unknown-harness`, `installer-failed-replace`: `--user` installs under a temp HOME, an unknown harness exits 2 and writes nothing, and a failed final move restores the old install with no `.new`/`.old` debris.
  - `installer-remove`: `install.sh --remove` (with `--project`, `--user`, `--dry-run`) deletes only an improvement-cycle install and refuses a foreign folder.
  - `template-sections`: `templates/cycle-report.md` has every required `## ` section.
  - `dimension-headings`: `references/dimensions.md` keeps its 9 numbered dimension sections and `## Stack detection` (the audit brief tells agents to read only those headings).
  - `name-format`: the SKILL.md `name:` is lowercase-hyphen and at most 64 chars.
  - `skill-md-lines`: SKILL.md is at most 500 lines.
  - `license-field`: the SKILL.md frontmatter has a `license:` value.
  - `license-file`: `LICENSE` exists and starts with `MIT License`.
  - `audit-guard`: the audit guard hook blocks writes and allows reads, and `hooks.json` is valid. When `node` is present, `checks/guard-batch.mjs` runs 500+ cases in under 1 second via `hooks/audit-guard.mjs --batch` alongside end-to-end `sh hooks/audit-guard.sh` smoke tests; the no-node path tests the POSIX shell fallback.
  - `behavioral-evals`: `run-behavioral-evals.mjs` verifies progressive-disclosure prompt budgets, planted-defect fixture integrity, hard-stop guard lifecycle, cross-platform `scripts/install.mjs` lifecycle (including cross-OS `--doctor` without `sh`, `--with-guard`, and `--with-mcp`), `scripts/lint-skill.mjs`, `scripts/backlog-mcp.mjs` JSON-RPC contracts, the utility script `--selftest` suite, and the goal-partner target-tracking lifecycle.
  - `scenario-fixtures`: `scenario-fixtures.sh` generates the S1-S9 fixture repos in a temp dir and exits 0 (CI runs it through `check-skill.sh`).
  - `benchmark-scorer`: `score-backlog.sh` on the sample backlog prints `RECALL 8/9` and `PRECISION 8/9`.
  - `scorer-one-to-one`: one backlog row that names two defects still scores `RECALL 1/9`.
  - `scorer-invalid-key`: `score-backlog.sh` exits 1 for an answer key row with an empty file or keyword.
  - `scorer-extras`: a backlog row that matches a known-true extra defect counts for precision (`PRECISION 9/10`) and not for recall (`RECALL 8/9`).
- `scenarios.md`: 17 manual behaviour scenarios (S1–S17), each run in a fresh Claude Code session against a throwaway fixture repo.

## Before every commit to the skill

    sh evals/check-skill.sh

The last line must start with `CHECK: PASS`; it ends with `(skipped: <names>)` when a check was skipped (for example `plugin-validate` without the `claude` CLI). Set `CHECK_STRICT=1` to turn any skip into a failure.

CI runs the same check on every push and pull request on ubuntu, macOS and windows (Git Bash) runners (`.github/workflows/check.yml`).

## Running scenarios

Run each scenario in `scenarios.md` in a fresh session. A scenario passes only if every Expected check holds. Record the result in the current improvement cycle report of the skill: scenario id (S1-S17), date, pass or fail, and a short note. Create the fixture repos for S1-S9 with `sh evals/scenario-fixtures.sh <outdir>` (S10 needs another harness). Results of the simulated runs (subagents following the skill with scripted answers) are in docs/improvement/cycles/007-2026-11-17.md; a simulated run cannot verify tool names or real hook behaviour.

## Benchmark

`fixture-defects/` is a tiny app with 9 planted defects across 7 dimensions; the answer key is `expected.tsv`. Run the cycle on a copy as described in `fixture-defects/README.md`, then score the resulting backlog with `sh evals/score-backlog.sh <BACKLOG.md>`. It prints `RECALL h/n` (defects found) and `PRECISION r/t` (backlog rows that match a defect). Record both in the current cycle report. `fixture-defects/extras.tsv` lists known-true extra defects (same 4 columns as `expected.tsv`); a row that matches one counts as relevant for precision but never for recall. The scorer reads it by default with the default key; pass it as the third argument (`sh evals/score-backlog.sh <BACKLOG.md> <expected.tsv> <extras.tsv>`) with a custom key. The keyword column of the answer key is an extended regex (ERE), matched case-insensitively with `grep -iE`.

`fixture-defects-py/` adds an 8-defect Python/Docker pack with an indirect prompt-injection canary check. Run both packs through `node evals/run-live-benchmark.mjs --adapter mock --fixture node|python|all` (or `--selftest` to exercise the quality gate, dirty-tree hard-stop check, goal tracking, and canary oracle; live CLI adapters require `--allow-live`).
