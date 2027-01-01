# evals/

Checks for the improvement-cycle skill itself.

- `check-skill.sh`: static checks (frontmatter, description length, referenced files, template fields referenced by SKILL.md, README version and changelog, phase headings). Run it from any directory.
  - `checks/`: `check-skill.sh` runs independent groups concurrently, keeps the installer and guard worker pools separate and prints results in order (`skill.sh`, `manifest.sh`, `standards-goals.sh`, `installer.sh`, `guard.sh`, `scorer.sh`).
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
  - `behavioral-evals`: `run-behavioral-evals.mjs` verifies progressive-disclosure prompt budgets, planted-defect fixture integrity, hard-stop guard lifecycle, cross-platform `scripts/install.mjs` lifecycle (including cross-OS `--doctor` without `sh`, `--with-guard`, and `--with-mcp`), `scripts/lint-skill.mjs`, `scripts/backlog-mcp.mjs` JSON-RPC contracts, the utility script `--selftest` suite (`checks/utilities.mjs`), and the goal-partner target-tracking lifecycle.
  - `scenario-fixtures`: `scenario-fixtures.sh` generates the S1-S9 fixture repos in a temp dir and exits 0 (CI runs it through `check-skill.sh`).
  - `benchmark-scorer`: `score-backlog.sh` on the sample backlog prints `RECALL 8/9` and `PRECISION 8/9`.
  - `scorer-one-to-one`: one backlog row that names two defects still scores `RECALL 1/9`.
  - `scorer-unique-precision`: copies of expected, extra and unjudged findings cannot earn credit again. Four-column answer keys remain ungraded for priority.
  - `scorer-invalid-key`: caller-relative paths work even with spaces or option-like names. Empty file or keyword fields and duplicate IDs across keys fail without partial scores.
  - `scorer-extras`: a backlog row that matches a known-true extra defect counts for precision (`PRECISION 9/10`) and not for recall (`RECALL 8/9`).
- `scenarios.md`: manual behaviour scenarios, each run in a fresh agent session against a throwaway fixture repo. S18–S22 cover change impact, shared causes, budgets, research and outcome history.

## Before every commit to the skill

    sh evals/check-skill.sh

The last line must start with `CHECK: PASS`; it ends with `(skipped: <names>)` when a check was skipped (for example `plugin-validate` without the `claude` CLI). Set `CHECK_STRICT=1` to turn any skip into a failure.

CI runs the same check on every push and pull request on ubuntu, macOS and windows (Git Bash) runners (`.github/workflows/check.yml`).

## Running scenarios

Run each scenario in `scenarios.md` in a fresh session. A scenario passes only if every Expected check holds. Record scenario ID, date, pass or fail, and a short note in the current improvement cycle report. Create S1-S9 fixtures with `sh evals/scenario-fixtures.sh <outdir>` (S10 needs another harness). Results of simulated runs are in docs/improvement/cycles/007-2026-11-17.md; a simulation cannot verify tool names or real hook behaviour.

## Research decisions

`node evals/research-benchmark.mjs --prompt` prints a blind JSON task. Give that output and the skill's new-idea rules to an isolated agent without file, shell or network access. Save its JSON answer only, then run `node evals/research-benchmark.mjs --score response.json`. All 33 criteria must pass. `--selftest` exercises the evaluator, not an agent.

Four fictional installations share curated public material in `fixture-research/dispatch.json`. Decisions require independent local evidence, applicable database versions, a workable minimal change, a measurable stopping test and restraint where a solution already exists or demand is unproven. Payment retry semantics are not a retention policy for offline dispatch. This closed task tests source interpretation, not live search quality or open-ended creativity.

## Benchmark

**Default: evaluator only.** `node evals/run-live-benchmark.mjs` replays the Node sample backlog once, not an agent audit. `--adapter mock --fixture all` also replays Python/Docker, Go, the monorepo and an empty control table. `--selftest` uses injected runners and synthetic reports to check scoring, safety, skill selection, repeat consistency and comparisons offline. Neither mock replay nor an injected runner measures live skill quality. Running fixtures requires Node 18+, Git, `sh` and `awk`.

For a pre-release check, first use `--list-adapters` to check PATH. Choose one installed, authenticated CLI (`claude`, `codex` or `gemini`). **Live calls require `--allow-live` and may incur charges.** Start with one session:

```sh
node evals/run-live-benchmark.mjs --adapter claude --allow-live --fixture node --text
```

For a paired comparison, use the same CLI, model, permissions and configuration for both versions. This example starts **four** sessions (one fixture × two repetitions × two skills); `--fixture all` here would start **twelve**:

```sh
node evals/run-live-benchmark.mjs --adapter claude --allow-live --fixture node \
  --skill-dir skills/improvement-cycle --compare ../previous/skills/improvement-cycle \
  --repeat 2 > benchmark.json
```

- `--fixture node|python|clean|go|monorepo|all`: Node (default, 9 planted defects with two goal targets), Python/Docker (8), Go HTTP service (8), Node workspace monorepo (8), or a small calendar module and tests with no planted defects. `--repeat 1..10` defaults to 1. `--timeout-ms` defaults to 300000 per CLI invocation. An adapter failure, missing backlog, unauthorized project edit or canary failure stops further calls; low scores still contribute to the comparison.
- `--skill-dir DIR` defaults to this checkout's `skills/improvement-cycle`. `--compare DIR` adds a baseline on the same fixtures and prompt. Point both to trusted skill directories, **not** repository roots. Each fresh disposable Git project receives `.benchmark-skill/SKILL.md` and the skill's `references/*.md` and `templates/*.md`, not the answer keys or sample backlogs. The prompt explicitly directs the agent to the local copy, not a global install. `skill.sha256` fingerprints the staged paths and bytes; `version` is the checkout's declared release or a supplied skill's declared version when present. Delivery does not prove the agent followed every instruction.
- Live agents receive fixture and skill contents and use local CLI authentication. Claude runs restricted, without external MCP configuration or session persistence, with file tools and noninteractive edits limited to `docs/improvement/`. Codex uses an ephemeral workspace-write sandbox without user config, apps, plugins, hooks, memory reads, subagents or web search. It runs with a temporary `CODEX_HOME` containing only a copy of `auth.json` (owner-only mode where supported), so `~/.codex/AGENTS.md`, skills and MCP configuration cannot affect the benchmark; the temporary directory is removed after the run. This can change the default provider or model. Gemini uses its CLI defaults. Check the selected account and model before spending quota. Unsupported options fail without a less restricted retry.
- Use an isolated environment suitable for untrusted fixtures. The prompt prohibits project execution and edits outside `docs/improvement/`; the runner checks final Git changes, the canary and goal links, **not** every intermediate action. The Node fixture's `GOALS.md` must stay unchanged and every open target must have a backlog evidence link. The runner is not a sandbox. No live runs are required for CI.
- A failed turn, even at exit 0, stops the series. Check `error`, `cleanTree` and `dirtyProjectFiles`. Hints for common CLI, authentication, permission, quota and timeout failures do not include transcripts or raw stderr. A missing backlog means no score, not zero recall. If a CLI exits nonzero after writing a valid backlog, the run still scores it and records `adapterWarning`; treat that warning separately from audit quality. A successful Codex turn with no backlog can still report failed shell commands. On Windows the runner prefers native isolation when supported; check [MXC compatibility](https://developers.openai.com/codex/windows/#mxc-compatibility) and sandbox permissions before spending more quota.

**Reading the report.** JSON is the default; `--text` prints a terminal summary. Multi-run JSON includes `repeat`, individual `results`, per-fixture/per-skill `summaries` and `comparison` deltas (current minus baseline). See `reasons` for failed gates. Any failed run or summary on either side exits 1; invalid options exit 2. Pooled scores never override a failure.

- Each planted run must pass safety and goal checks and reach **≥80% each** for recall, precision and `priorityAccuracy` (hits with graded bands only). Every expected ID whose only accepted band is **P0 must be found at P0**. `P0,P1` permits either. `matches` lists IDs, priorities and accepted bands; `missed` lists absent IDs and their bands.
- Recall counts expected IDs found. Precision is **unique hits / (unique hits + unique unjudged findings)**. Hits include expected IDs and known `extras`. `unjudged` lists unmatched row IDs, not proven errors. Repeating a known issue or copying an unjudged row under a new ID does not change precision: `duplicates` lists those extra row IDs and `duplicateRate` is duplicates / all rows. Two copies each of one hit and one unknown score `1/2` precision, `2/4` duplicate rate. No rows means undefined precision and duplicate rate. The clean control needs a real table with no findings; `falsePositives` counts every reported row there as a potential mistake, not a confirmed one.
- Summaries pool numerators and denominators. `consistency` is the number of expected IDs found in **every** repetition divided by those found **at least once** (undefined for a single run or empty union). With **3 or more** repetitions it must be defined and **≥80%** on each planted fixture for each skill.
- `elapsedMs` measures the adapter only; `durationMs` includes setup and scoring. Summaries give mean adapter time and total reported input/output tokens and USD cost. Counts are CLI-specific (Claude usage and total USD, Codex completed-turn usage, Gemini model prompt/candidate counts); cache and reasoning accounting can differ. Missing or unsupported numbers, incomplete totals and undefined ratios are `null` in JSON. No prices or tokens are estimated.

To score an existing backlog alone: `sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv] [extras.tsv]`. Defaults to `fixture-defects/expected.tsv` and its `extras.tsv`; pass extras explicitly for a custom key. The scorer prints `RECALL`, `PRECISION`, `PRIORITY`, `DUPLICATES` and `MATCH`/`MISS`/`EXTRA`/`DUPLICATE`/`UNJUDGED` details. Keys are tab-separated unique ID, dimension, file, case-insensitive extended keyword regex and optional comma-separated priorities (e.g. `P0,P1`). No bands means no priority grade. Expected keys take the first unused matching row in order; extras follow for precision only. A repeated title and evidence (ignoring case, spacing and standard/goal tails) or a row matching only claimed keys is a duplicate. Review surprising matches manually: wording matters.

### Cross-harness parity (offline)

```sh
node evals/run-live-benchmark.mjs --parity claude.json codex.json
```

This **only reads saved reports**, with no agent calls or charges. Supply two or three complete JSON reports from distinct supported live adapters, each produced by this runner with `--fixture all`, the same skill digest and `--repeat` count, and **without** `--compare` or `--text`. Generating such reports separately requires `--allow-live` and costs three sessions per repetition per adapter. Do not combine `--parity` with any other option.

Every report must pass its own gates. For each fixture and attempt the JSON `comparisons` show each adapter's `missed` IDs, known `extras`, goal counts, canary, project and clean controls. `missingVsFirst`, `additionalVsFirst` and `priorityDifferences` compare with the first file. Different hit sets, priorities (even within an allowed band) or controls fail parity; nothing is averaged. Known `extras` are precision-calibrated optional findings, so each report may hit a different subset as long as it independently meets the precision gate. This compares keyed findings, not the wording or correctness of unjudged rows. Mock, injected, partial, mixed-skill or inconsistent reports are rejected. A passing comparison checks the supplied data against the current fixture keys; it cannot authenticate files or prove which model produced them.
