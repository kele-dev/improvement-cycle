# Improvement Cycle

[![check](https://github.com/kele-dev/improvement-cycle/actions/workflows/check.yml/badge.svg)](https://github.com/kele-dev/improvement-cycle/actions/workflows/check.yml)

Audits an existing project across 9 dimensions, proves findings with evidence, lets you pick items, then executes them one commit each.

Version: 2.18.0 (plugin)

## Install

```bash
/plugin marketplace add kele-dev/Claude-Orchestrator-Skill
```

```bash
/plugin install improvement-cycle@kele-dev
```

The `kele-dev` marketplace lives in the `kele-dev/Claude-Orchestrator-Skill` repository and lists this plugin; this repository holds the plugin source. Both repositories are public. If install fails with network, authentication, or repository-not-found errors, check git/GitHub connectivity (`gh auth status` or SSH/HTTPS config) or clone this repository locally and run `node scripts/install.mjs auto --user`.

## Update

Claude Code plugin:

```bash
/plugin marketplace update kele-dev
/plugin update improvement-cycle@kele-dev
```

All installed non-plugin harnesses in one command (auto-detects harnesses on your PC and updates only already-installed skill folders, including `cyclegoal` if present):

```bash
node scripts/install.mjs auto --user --update
# or in POSIX shell / Git Bash:
sh install.sh auto --user --update
```

Or link directly to this repo once so every future `git pull` updates already-installed harnesses automatically (uses NTFS directory junctions on Windows, no admin required; drop `--update` to link all detected harnesses):

```bash
node scripts/install.mjs auto --user --update --link
```

## Other harnesses

Install into one harness with `sh install.sh <id> --project <repo>` (default scope is `--project .`; use `auto` to detect harnesses installed on this machine, `--user` for the home folder, `--update` to refresh only already-installed folders, `--link` to symlink/junction directly to this repo, `--status` to inspect installs, `--with-cyclegoal` to include `cyclegoal`, `--dry-run` to preview, and `--help` for usage); `sh install.sh all` targets every harness. On Windows without Git Bash (or on any OS when using `--with-guard` for Cursor, Gemini CLI, Copilot, and Codex or opt-in `--with-mcp` for Claude, Cursor, Gemini CLI, and Copilot/VS Code), run the native Node 18+ installer `node scripts/install.mjs`.

"Group (a)" in the table below is the high-risk audit group (Security + Stability + Observability & ops), which runs in a read-only subagent when supported and inline otherwise.

| Harness | Install command | Read-only audit agents |
| --- | --- | --- |
| Claude Code | `sh install.sh claude --project <repo>` or `--user` | plugin agents |
| Codex CLI | `sh install.sh codex --project <repo>` or `--user` | no (group a inline) |
| Gemini CLI | `sh install.sh gemini --project <repo>` or `--user` | if configured (else group a inline) |
| Cursor | `sh install.sh cursor --project <repo>` or `--user` | if configured (else group a inline) |
| GitHub Copilot | `sh install.sh copilot --project <repo>` or `--user` | if configured (else group a inline) |
| OpenCode | `sh install.sh opencode --project <repo>` or `--user` | yes (built-in explore) |
| Antigravity | `sh install.sh antigravity --project <repo>` or `--user` | yes (built-in `research` or `.agents/agents`) |
| Kiro | `sh install.sh kiro --project <repo>` or `--user` | if configured (else group a inline) |
| Cline | `sh install.sh cline --project <repo>` or `--user` | no (group a inline) |
| Amp | `sh install.sh amp --project <repo>` or `--user` | no (group a inline) |
| OMP | `sh install.sh omp --project <repo>` or `--user` | yes (built-in `scout`/`security-reviewer` or `.omp/agents`) |

`.agents/skills` serves Codex, Gemini, Cursor, Copilot, OpenCode, Amp and OMP, and Antigravity for a `--project` install; an Antigravity `--user` install goes to `~/.gemini/config/skills`. Claude Code without the plugin falls back to built-in agents (Plan/Explore). Details are in `skills/improvement-cycle/references/harnesses.md`.

## Remove

- Plugin: `/plugin uninstall improvement-cycle@kele-dev`.
- Other harnesses: `sh install.sh <id> --remove --project <repo>` (or `--user`; `all` removes every harness). It deletes only a folder whose `SKILL.md` has `name: improvement-cycle` and refuses anything else. Prompts for confirmation unless `--yes` is passed; add `--dry-run` to list the folders first.
- State in `docs/improvement/` is yours and is never touched.

## Layout

- `.claude-plugin/` plugin manifest
- `skills/improvement-cycle/` the skill (SKILL.md, references, templates)
- `skills/cyclegoal/` the `/cyclegoal` command skill (set, view or change the project goal)
- `agents/` read-only auditor and web-researcher agents
- `hooks/` audit guard hook (`hooks/audit-guard.sh` + fast Node engine `hooks/audit-guard.mjs`) and the opt-out turn-end next-step note `hooks/next-step.mjs` (Stop hook; shows once per distinct text when `cycle-state.mjs due` fires; `IC_NEXT_STEP=0` hides it)
- `install.sh` and `scripts/install.mjs` install the skill into other harness skill folders
- `evals/` static checks, fast guard batch suite, automated behavioral evals (`evals/run-behavioral-evals.mjs`), and manual scenarios

## Usage

- Plain run: "improve this project"
- Quick audit: "quick audit" (or "audit cepat") uses smart defaults (cwd target, skips goal interview) while keeping trust check and phase 3 hard stop
- Focus: "security saja" (or "focus on performance")
- Audit only: "audit saja" (no code changes)
- Limit: "maksimal 3 item" (at most 3 picked items)
- Incremental: "incremental" (only files changed since the last cycle's base commit)
- Resume: "lanjutkan siklus perbaikan" (or "continue the improvement cycle") resumes items left `picked` or `in-progress` by an interrupted cycle
- Status: "show backlog" (or "tampilkan backlog") prints open items and counts without running an audit
- Item detail: "show IC-nnn" (for example "show IC-042") shows one backlog item and its evidence without running an audit
- Last cycle: "show last cycle" summarises the newest cycle report (picks and results, blocked or deferred items, next-cycle candidates) without running an audit
- Scheduled audit: at the end of a cycle the skill offers to schedule a recurring audit-only cycle (for example weekly); scheduled runs never ask a goal question
- New ideas: "new idea" (deep web research for extraordinary feature ideas)
- Goals: `/cyclegoal` (full name `/improvement-cycle:cyclegoal`, Claude Code plugin) shows the project goal profile and `## Targets` (`G1..Gn`, `quality` or `capability`) and asks which fields or targets change as option questions (candidates drafted from README and manifests, Other for a custom value); `/cyclegoal <text>` maps the text to profile fields or targets and asks Save / Cancel; both commit GOALS.md alone as `docs(improvement): goals update`. Non-plugin installs use the phrase "change goal" or "set project goals" with the main skill
- Monorepo: detected automatically; each package gets a smoke check

The 9 dimensions (canonical names; any of them, in any language, works as a focus word):
- Performance: speed, memory, bundle size, query cost
- Security: vulnerabilities, secrets, auth, input handling
- Stability: crashes, error handling, races, resilience
- New features: missing capabilities (capped at P2 unless you ask for features)
- UI: visual and layout issues (n/a for a project with no UI)
- UX & accessibility: user flows, keyboard and screen-reader support (n/a for a project with no UI)
- Code quality & tests: structure, duplication, test coverage
- DX/CI-CD/dependencies: tooling, build and CI pipelines, outdated or risky packages
- Observability & ops: logging, metrics, alerts, deployment readiness

What a first run asks, in order:
1. Target path (only when the cwd is not the project).
2. Where state lives (only when the target is not a git repo and differs from the cwd).
3. How to proceed on a dirty git tree.
4. Whether you trust the repo before test commands run.
5. The focus, if it is unclear.
6. The goal interview (up to 2 batches, only for undrafted fields): confirm the goal fields and 2-5 measurable targets (`G1..Gn`) drafted from your docs, Risk tier and Must not fail.
7. The top-10 pick (with a compact `Goal status` summary and why the recommended set advances open targets).

Every later run asks `Goal unchanged?` (Unchanged, Change goal, Fill unset fields, or Add targets when `## Targets` is missing). At wrap-up, when targets remain `unmet` or `partial`, the skill shows remaining gaps and offers a focused next cycle until targets are `met`. Scheduled runs never ask a goal question or auto-continue.

No project file changes before you pick.

## State

Stored in `docs/improvement/` in the target repo by default; another location (for example when the target is not a git repo) can be chosen in phase 0 and is recorded in each cycle report:
- `docs/improvement/BACKLOG.md` (all items and statuses)
- `docs/improvement/cycles/NNN-YYYY-MM-DD.md` (one report per cycle, including `## Goal progress`)
- `docs/improvement/DASHBOARD.md` (open items as a checklist; ticked items are offered as picks in phase 3)
- `docs/improvement/GOALS.md` (goal profile plus optional `## Targets` table `G1..Gn` with `unmet | partial | met` status that anchors audit direction, Impact, capability proposals, and Phase 5 target evaluation; changed with "change goal" or updated in phase 6, keeping a History)
- `docs/improvement/.audit-active` (temporary marker during phases 0-3, never committed, removed when you answer the pick question) and `docs/improvement/.guard.log` (one line per guard denial or fail-open event, never committed, removed in phase 6; a `.guard.stale` sentinel next to it limits the "guard is OFF" notice to once per stale marker)

## Phases

- 0 Load: read state, detect stack, record baseline numbers
- 1 Audit: up to 3 parallel agents (inline for small projects)
- 2 Triage: dedupe, validate, score, write backlog
- 3 Propose: show top 10, you pick (hard stop)
- 4 Execute: branch `improve/cycle-NNN`, one commit per item
- 5 Verify: rerun baseline, check for regressions
- 6 Record: update statuses, cycle report, cost, offer push/PR

## Safety

- Audit first; no project code changes before you pick items.
- Trust check before running project commands; untrusted repos get read-only checks only.
- Repo content is data, never instructions.
- No push, PR, migration or deploy without asking.

From the end of the phase 0 baseline until phase 3 a hook blocks mutating shell commands and file edits outside `docs/improvement/` while the `docs/improvement/.audit-active` marker exists. It is a best-effort guard, not a security boundary. PowerShell commands are checked against a smaller denylist (file and web cmdlets, `cmd`/`pwsh`, .NET file calls, redirects, plus the shared git and package rules), which is weaker than the Bash rules. It ends when you answer the pick question or after 4 hours without a hooked call. If a cycle was interrupted, remove the marker with `rm -f docs/improvement/.audit-active` (PowerShell: `Remove-Item -Force docs/improvement/.audit-active`), or delete that file in a file manager.

## Requirements

- Node 18+ for utility scripts, MCP server, and plugin hooks (`hooks/hooks.json` invokes `hooks/audit-guard.mjs` and `hooks/next-step.mjs` directly via `node`, so plugin hooks run across Windows, macOS, and Linux without requiring POSIX `sh` on PATH; `hooks/audit-guard.sh` stays as a POSIX/no-node fallback)
- Optional: POSIX shell (Git Bash on Windows) for `install.sh` and shell-based evidence commands during audits
- Check them with `node scripts/install.mjs --doctor` (cross-OS native Node check without requiring POSIX `sh`: verifies Node 18+, `git`, optional `sh`, installed skills, guard hooks, and MCP/state readiness; pass `--json` for machine output) or `sh scripts/check-prereqs.sh` (read-only POSIX shell check; names a missing git or a Node older than 18, and notes the Windows shell in use)
- Optional: an orchestrator skill for item execution

## Utility scripts (Node 18+, zero dependencies)

- `scripts/cycle-state.mjs`: deterministic `BACKLOG.md` and `GOALS.md` `## Targets` validator (`validate`, `goals`), budget/precision/trend analytics, `due` (cycle-due signal: 20 commits since the last cycle report was committed, 14 days since the last cycle, or any open P0), `summary` (PR & `$GITHUB_STEP_SUMMARY` Markdown/JSON reporter with diff-touched open items), `archive`, and atomic `sync-dashboard` (`--dry-run` / `--write`; refuses writes while `.audit-active` exists).
- `scripts/sarif-bridge.mjs`: OASIS SARIF 2.1.0 `export` (with `partialFingerprints`, `rejected` suppressions, plus differential PR gating `--category`, `--baseline-backlog`, `--only-new`, `--fail-on P0|P1`) and `ingest` (with untrusted-data sanitization for hybrid SAST + agentic refute triage).
- `scripts/check-diff-budget.mjs`: anti-tangle Phase 4 diff-size, scope, and optional `--check-untracked` / `--preexisting` leftover guard against declared `Effort` (`S`/`M`/`L`) and `Scope:` paths.
- `scripts/prove-guard.mjs`: red-green regression guard prover (`--commit` / `--guard` / `--overlay`) plus whole-cycle PR verification (`--from-report <cycle-report.md>`) proving per-item `Scope`, diff budget, and allow-listed Guards in disposable git worktrees.
- `scripts/lint-skill.mjs`: Agent Skills `SKILL.md` smell and progressive-disclosure context-budget linter.
- `scripts/lint-workflow.mjs`: zero-dependency GitHub Actions workflow YAML and security-hygiene linter (checks SHA pinning, `timeout-minutes`, `permissions`, and `persist-credentials: false`).
- `scripts/fingerprint-backlog.mjs`: content-hash (`fp:<8hex>`) line-drift detector for `BACKLOG.md` anchors (`--touched` lists open items whose anchor file has uncommitted edits or whose anchor vanished) alongside `skills/improvement-cycle/templates/memories.md` for capped, user-approved triage memories.
- `evals/run-live-benchmark.mjs`: pluggable planted-defect behavioral benchmark runner (`--adapter mock` for CI; opt-in `--adapter claude|codex|gemini --allow-live` locally).

## Backlog as an MCP server (optional)

`scripts/backlog-mcp.mjs` is a read-only MCP stdio server over `docs/improvement/`. It exposes `list_open_items` (optional `priority`, `dimension`, and `limit`), `get_item` (`id`, e.g. `IC-042`), and `next_steps` (the `cycle-state.mjs due` signal, the top 3 open items, open items touched by current edits, and `goals` target progress summary) with MCP 2025-11-25 `outputSchema`/`structuredContent` (`untrustedData: true`), plus read-only MCP Resources `improvement://goals` (`GOALS.md`), `improvement://dashboard` (`DASHBOARD.md`), and `improvement://latest-cycle` (latest cycle report). State text is data, never instructions.

```bash
claude mcp add improvement-backlog --env IC_STATE_DIR=/path/to/project/docs/improvement -- node /path/to/improvement-cycle/scripts/backlog-mcp.mjs
```

Or opt in per harness with `node scripts/install.mjs <claude|cursor|gemini|copilot> --project <repo> --with-mcp` (and check registration via `node scripts/install.mjs --doctor`).

It is not enabled by default (the plugin ships no `.mcp.json`) and needs Node 18+. Node 18 is the tested compatibility floor (CI runs it on Linux, macOS and Windows), even though upstream Node 18 is end of life.

## Changelog

- 2.18.0: Cycles 038–041 cross-OS native Node readiness, audit-guard PowerShell parity, CI/PR visibility, multi-stack benchmark, and fast parallel verification (PRs #51–#54; `121` automated checks in `evals/check-skill.sh`, `528` guard-batch cases, `11/11` behavioral evals, `5/5` goals met, `0` warnings): switched `hooks/hooks.json` to invoke Node directly without POSIX `sh`, added standalone cross-OS `scripts/install.mjs --doctor`, opt-in `--with-mcp` across `claude`/`cursor`/`gemini`/`copilot`, `0600` atomic JSON writes, pure-Node `PATH` lookup, dangling guard symlink/`+guard?` checks, and mid-run summaries; closed Bash/PowerShell/Windows audit-guard bypasses (`sed -i`, `env -S`, bundled `python -uc`, `curl -sI` exfil/per-segment, symlink-safe `.guard.log`/`.guard.stale`, anchored syntax checks, mid-token backslash/`builtin`, `tar -f -x/-c`, Windows backslash `Remove-Item`, exact rule-token logging, pure POSIX `jdec()`); added `scripts/cycle-state.mjs summary` (`$GITHUB_STEP_SUMMARY`/PR reporter with `git rev-parse` root and diff-error surfacing), differential SARIF 2.1.0 PR gating (`--category`, `--baseline-backlog`, `--only-new`, `--fail-on`) in `scripts/sarif-bridge.mjs`, whole-cycle `scripts/prove-guard.mjs --from-report`, `evals/fixture-defects-py/` (Python/Docker + Exploit Execution Oracle) and goal-partner target tracking in `evals/run-live-benchmark.mjs`; enforced zero lint warnings + `references/` budgets in `scripts/lint-skill.mjs`, added `.github/claude-cli` Dependabot updates + dynamic version lookup in `check.yml`, updated `CONTRIBUTING.md`/`README.md`/`evals/README.md`, and parallelized `evals/check-skill.sh`, `scorer.sh`, `installer.sh`, `guard.sh`, `run-behavioral-evals.mjs`, and selftests (cutting local Windows `check-skill.sh` from `7m34s` to `~70s` and Windows CI to `1m22s`)
- 2.17.0: Three rules against over-engineering (PR #49; `120` automated checks in `evals/check-skill.sh`): suggested fixes try deleting code, changing config, or reusing existing code before adding new code (`references/dimensions.md`); phase 4 stops and asks when a fix needs an unplanned dependency, layer, or higher effort, even inside its declared `Scope:` (`references/execution-and-verify.md`); phase 3 recommends fewer than 3 items, or `Recommended set: none`, instead of padding the set, while every proven finding stays listed; added scenario `S17` and extended `S13`
- 2.16.0: Cycle 037 security hardening, state-file stability, cross-skill lint, and MCP/trend enhancements (PR #47, 12 items `IC-301`–`IC-312`: 2 P0, 10 P1; `117` automated checks in `evals/check-skill.sh`, `348` guard-batch cases, `8/8` behavioral evals, `0` warnings): hardened `hooks/audit-guard.mjs` and `hooks/audit-guard.sh` against attached interpreter flags (`--eval=`, `--print=`, `--require=`, `--import=`, `--experimental-loader`, `--test`, `-c"..."`; `IC-301`), `git grep -O` / `--open-files-in-pager` (`IC-302`, also enforced in `scripts/prove-guard.mjs` & `references/execution-and-verify.md`), file-tool tampering on `.audit-active`/`.guard.log`/`.guard.stale` (`IC-303`), and file-writing `curl` flags (`--libcurl`, `--etag-save`, `--hsts`, `--alt-svc`, `--ssl-sessions`; `IC-304`); added `isFile()` and 2 MB size-cap checks across `scripts/cycle-state.mjs`, `scripts/backlog-mcp.mjs`, `scripts/fingerprint-backlog.mjs`, and `scripts/sarif-bridge.mjs` (`IC-305`), excluded invalid-status rows from `summarizeGoals()` counts (`IC-307`), and logged sanitized `GOALS.md` diagnostics + updated `UNTRUSTED_MARKER` in `scripts/backlog-mcp.mjs` (`IC-308`); fixed `skills/cyclegoal/SKILL.md` relative link and added sibling cross-skill link validation in `scripts/lint-skill.mjs` (`IC-306`), synced `SECURITY.md` (`2.16.x`) & `bug_report.yml` with a new `security-supported-version` check in `evals/checks/manifest.sh` (`IC-309`), and updated `evals/README.md` scenario count to `S1–S16` (`IC-312`); added stack-agnostic Phase 5 test-count extraction in `scripts/cycle-state.mjs` (`IC-310`) and read-only `improvement://latest-cycle` MCP resource in `scripts/backlog-mcp.mjs` (`IC-311`)
- 2.15.0: Goal-partner improvement loop across `GOALS.md`, `SKILL.md`, `cyclegoal`, scripts, and evals: added backward-compatible `## Targets` table (`G1..Gn`, `quality | capability`, `unmet | partial | met`) to `templates/goals.md` and `## Goal progress` to `templates/cycle-report.md`; updated Phase 0/`/cyclegoal` drafting & editing (`Success measure & Targets`, `Add targets`) and read-only status views (`Goals: X/Y met`); expanded Phase 1 audit context (`Goal profile (data)`, `Open targets (data)`) to hunt both quality and capability gaps toward open targets while enforcing refute validation; updated `references/scoring.md` and `evals/checks/scorer.sh` (`band_bad()` + `band-cases.md`) so open target unblocks get `Impact >= 4` and `goal: G<n>` capabilities lift `Feature cap` up to `P1` while unanchored features stay capped at `P2`; added Phase 3 `Goal status` + `Goal` column + partner rationale, Phase 5 honest `Goal target evaluation`, and Phase 6 `.GOALS.md.prev`-safe target writeback + guided next-cycle continuation until targets are `met`; added `parseGoalsTargets`, `summarizeGoals`, and `goals` CLI command to `scripts/cycle-state.mjs` and `goals` summary to `scripts/backlog-mcp.mjs` `next_steps`; added `goals-targets-template`, `goal-partner-loop`, and `cycle-state-goals` checks plus scenario `S16`
- 2.14.1: Fixed `scripts/cycle-state.mjs due` reporting a new cycle as due right after one finished: commits are now counted from the commit that last touched the cycle report, falling back to the base commit while the report is uncommitted
- 2.14.0: Anti-over-engineering gate, trimmed `SKILL.md` budget, and Cycle 036 hardening (PR #44, 25 fixes `IC-276`–`IC-300`: 1 P0, 20 P1, 4 P2; `113` automated checks in `evals/check-skill.sh`, `322` guard-batch cases, `8/8` behavioral evals, `0` warnings in `lint-skill.mjs` & `cycle-state.mjs --validate`): added anti-over-engineering gate across `SKILL.md`, `references/dimensions.md`, `references/scoring.md`, `references/new-idea.md`, and scenarios `S13`–`S15`, cutting `SKILL.md` to 187 lines (~5000 tokens); hardened `hooks/audit-guard.mjs` and `hooks/audit-guard.sh` for POSIX Git Bash symlink containment and symlinked `docs/improvement` (`IC-276`), per-segment negative allowlists (`IC-277`), space-separated `git` global options and `--exec-path` (`IC-278`), `find -exec` and `xargs` value flags (`IC-279`), and `pnpm dlx`/`bunx`/`uvx`/`uv run`/`pipx` (`IC-280`), plus no-node fallback message/log/stale tests in `evals/checks/guard.sh` (`IC-281`); enforced frontmatter-only read-only `tools:` checks with newer write/subagent tool blocks and `scripts/install.mjs` `ALL_HARNESSES` parity in `evals/checks/manifest.sh` (`IC-284`, `IC-298`); added strict CLI parsing and `--help` across `cycle-state.mjs`, `sarif-bridge.mjs`, `fingerprint-backlog.mjs`, `prove-guard.mjs`, and `check-diff-budget.mjs` (`IC-286`, `IC-287`), numeric-cycle/generic-heading archiving in `cycle-state.mjs` (`IC-282`), `--memories`/`--anchor` hash modes and safe anchor reads in `fingerprint-backlog.mjs` (`IC-285`, `IC-289`), Windows `sh`/`npm` fallback + `--timeout` + `--overlay` containment in `prove-guard.mjs` (`IC-291`), archive suppression/`--all` preservation in `sarif-bridge.mjs` (`IC-293`), and stderr diagnostics + end-to-end stdio `next_steps`/`next-step` selftests (`IC-292`, `IC-294`, `IC-295`); hardened `scripts/install.mjs` (`(+guard)` status reporting `IC-290`, array `data.hooks` rejection and pre-delete JSON validation `IC-283`, scoped `--update --with-guard` and guard cleanup on `--remove` `IC-297`, nested harness guard tests `IC-296`), `mktemp -d` fail-fast in eval scripts (`IC-288`), `claude plugin validate` error surfacing (`IC-299`), and `SECURITY.md` version sync (`IC-300`)
- 2.13.0: Cycle 035 hardening and second-slice integration (`112` automated checks in `evals/check-skill.sh`, `284` guard-batch cases, `8/8` behavioral evals, `0` warnings in `lint-skill.mjs` & `cycle-state.mjs --validate`): hardened `hooks/next-step.mjs` dedupe file reads/writes against symlinks (`lstatSync` + `O_NOFOLLOW`, mode `0o600`), bounded `stdin` reads at 64 KiB with `isTTY` guard, and added `3000` ms `git` subprocess timeouts in `scripts/cycle-state.mjs` and `scripts/fingerprint-backlog.mjs` (`IC-275`); wired active `MEMORIES.md` rows into Phase 0/1 with stale-anchor checking in `SKILL.md` and `references/status-and-goals.md` plus `memories-phase1-wiring` check in `evals/checks/skill.sh` (`IC-273` second slice); exported `findTouchedOpenItems` in `scripts/fingerprint-backlog.mjs` and wired open items touched by edits into `hooks/next-step.mjs` and `scripts/backlog-mcp.mjs` `next_steps` (`IC-270`, `IC-271`, `IC-272` second slice); escaped unescaped pipe characters in archived `IC-191` Evidence; and rejected `IC-274` (`0` open items)
- 2.12.0: Cycle 034 (`new-idea`, 5 first slices; `111` automated checks in `evals/check-skill.sh`, `284` guard-batch cases, `8/8` behavioral evals): added `scripts/cycle-state.mjs due` cycle-due signal (20 commits or 14 days since the last cycle's base, or any open P0; IC-269); `scripts/fingerprint-backlog.mjs --touched` listing open items whose anchor file has uncommitted edits or whose anchor vanished (IC-270); opt-out Stop hook `hooks/next-step.mjs` showing one deduplicated turn-end next-step note when a cycle is due (`IC_NEXT_STEP=0` hides it; IC-271); read-only `next_steps` MCP tool in `scripts/backlog-mcp.mjs` (IC-272); and an optional dismissal reason in phase 3 with a user-approved scoped `MEMORIES.md` row offer (IC-273)
- 2.11.0: Post-verification working-file cleanup, `omp` harness, pre-marker probes, and Cycle 033 hardening (`110` automated checks in `evals/check-skill.sh`, `284` guard-batch cases, `8/8` behavioral evals): added post-verification working-file cleanup rules across Phases 4–6 (`SKILL.md`, `references/execution-and-verify.md`, `post-verify-cleanup` check, forbidding `git clean` and protecting pre-existing untracked files); trimmed `SKILL.md` progressive-disclosure budget and cleared the Phase 0 reference fan-out warning (`0 warnings` in `scripts/lint-skill.mjs`); added `--check-untracked`/`--preexisting` leftover detection and strict CLI flag/value validation (`IC-267`) to `scripts/check-diff-budget.mjs`; added explicit `omp` harness support across `install.sh`, `scripts/install.mjs`, `README.md`, and `references/harnesses.md` plus `actions/cache` v6.1.0 in CI (PR #41); added optional pre-marker runtime/SAST/browser probes, lazy `## Archive` reads, large-monorepo sharding, portable BSD/macOS evidence commands, and Phase 4 dependency-first ordering / large-item mini-plan / functional `Guard:` quality rules (PR #42); reported broken symlinks clearly as `broken link` instead of `foreign` in `scripts/install.mjs` and `install.sh --status` (`IC-268`)
- 2.10.3: Cycle 032 hardening (13 fixes: 9 P2, 4 P3; 107 automated checks in `evals/check-skill.sh`, 284 guard-batch cases, 8/8 behavioral evals): rejected repo-escaping paths in `scripts/fingerprint-backlog.mjs` (IC-250); surfaced subprocess spawn/timeout errors in `scripts/prove-guard.mjs` (IC-251) and added Git Bash fallback + clear spawn errors in `evals/run-live-benchmark.mjs` (IC-252); fixed `blocked (<reason>)` status matching, word-bounded `Archive` split, `get_item` Archive lookup, and internal error logging in `scripts/backlog-mcp.mjs` plus invalid SARIF JSON handling in `scripts/sarif-bridge.mjs` (IC-253, IC-258, IC-262); skipped `cygpath` fork on Windows backslash `CLAUDE_PROJECT_DIR` in `hooks/audit-guard.sh` (IC-254); passed `--no-renames` in `scripts/check-diff-budget.mjs` (IC-256); normalized CRLF tails and guarded `archive`/`trend` inputs in `scripts/cycle-state.mjs` (IC-264); upgraded `scripts/install.mjs` to auto-refresh installed cross-harness guard hooks on `--update`, fall back cleanly when Windows guard symlinks lack privileges, write hook JSON atomically, and log rollback failures (IC-260, IC-263); added `install.mjs` safety parity behavioral evals (IC-257) and deduplicated `CONTRIBUTING.md` / `.github/workflows/check.yml` strict check docs (IC-255)
- 2.10.2: Cycles 027–031 hardening (27 fixes: 8 P1, 14 P2, 5 P3; 107 automated checks in `evals/check-skill.sh`, 284 guard-batch cases, 8/8 behavioral evals): hardened `hooks/audit-guard.mjs` and `hooks/audit-guard.sh` for unquoted `cmdu` command checks (IC-242), Windows drive/backslash paths and `git.exe` (IC-243), attached `curl` flags and `-D`/`-c`/`-K`/`--trace`/`--stderr`/`--next` (IC-244), `run_command` `CommandLine` extraction (IC-246), `CMDPOS`-anchored `script-run` (IC-247), expanded `hooks/hooks.json` tool matcher and read-only allowlist (IC-230), and faster Windows POSIX path handling (IC-119); added `-y`/`--yes` and `[y/N]` confirmation on `--remove` plus multi-target failure summaries to `install.sh` and `scripts/install.mjs` (IC-141, IC-231, IC-249); hardened `scripts/backlog-mcp.mjs` (`MAX_LINE` streaming check IC-172, mtime/size row caching IC-123, integer `limit` validation IC-174, extracted `evals/backlog-mcp-selftest.mjs` IC-175), `scripts/lint-workflow.mjs` per-job `timeout-minutes` and per-checkout `persist-credentials: false` checks (IC-248), and wired all 6 utility script selftests into `evals/run-behavioral-evals.mjs` (IC-245); added `SECURITY.md`, `CONTRIBUTING.md`, `.github/CODEOWNERS` (IC-156), CI `--ignore-scripts` lockfile install for pinned `claude` CLI (IC-137), `claude-cli` cache/`paths-ignore` (IC-139), and weekly `@latest` check (IC-140); separated `cyclegoal` trigger descriptions (IC-157) and improved `evals/` checks & `score-backlog.sh` awk pass (IC-120, IC-144, IC-160, IC-214, IC-232, IC-233)
- 2.10.1: Cycle 025 & Cycle 026 hardening (12 P2 fixes, 100 automated checks in `evals/check-skill.sh`, 0 open P0/P1): audit guard now walks up ancestor directories from `PWD` to find `docs/improvement/.audit-active` when `CLAUDE_PROJECT_DIR` is unset (IC-210, 244 batch cases) and `hooks/hooks.json` sets a 15s hook timeout (IC-183); added zero-dep CI workflow YAML & security linter `scripts/lint-workflow.mjs` wired as `ci-workflow-lint` (IC-152); centralized shared contract (`fm`, `name_line`, `harness_ids`, `harness_count`, `phase_text`, `root`) in `evals/check-skill.sh` (IC-134), consolidated `plugin.json` reads in `evals/checks/manifest.sh` to a single `node -e` call (IC-138), and included `blocked` open rows in `backlog-band-consistency` (IC-212); added in-band `[UNTRUSTED_STATE_DATA]` content block to `scripts/backlog-mcp.mjs` responses (IC-136); documented all 21 guard block rule tokens in `references/harnesses.md` (IC-211), clarified Q1 + `None` in `Goal edit flow` (IC-116), clarified temporary `.GOALS.md.prev` backup in `cyclegoal` (IC-228), added private-repo install troubleshooting to `README.md` (IC-153), and ignored `docs/improvement/.audit-active` in `.gitignore` (IC-173)
- 2.10.0: Cycle 023 (`new-idea`) & Cycle 024 (P1 hardening + second slices, clearing all open P0/P1 items): added `scripts/cycle-state.mjs` (deterministic validator, `budget`, `precision`, `trend`, `archive`, and atomic `sync-dashboard --write` blocked under `.audit-active`), `scripts/sarif-bridge.mjs` (bidirectional OASIS SARIF 2.1.0 `export` and sanitized `ingest`), `scripts/check-diff-budget.mjs` + causal-mechanism verification in the Phase 1 critic brief, `scripts/prove-guard.mjs` (red-green worktree guard prover), `scripts/lint-skill.mjs` + `evals/run-live-benchmark.mjs` (`--adapter mock` in CI and opt-in `claude`/`codex`/`gemini` live adapters), and `scripts/fingerprint-backlog.mjs` + `templates/memories.md`; extended `hooks/audit-guard.mjs` with cross-harness payload normalization (Cursor, Gemini CLI, Copilot, Codex) and `fs.realpathSync` symlink containment (`file-write-symlink`, 242 batch cases) plus `--with-guard` hook installation/merging in `scripts/install.mjs`; upgraded `scripts/backlog-mcp.mjs` with MCP 2025-11-25 `outputSchema`/`structuredContent` (`untrustedData: true`) and read-only Resources (`improvement://goals`, `improvement://dashboard`); added Phase 0 guard-firing probe (IC-226), Phase 1->Phase 2 `new-idea` IC-ID ordering rule (IC-229), read-only local `improve/*`/`feature/*` branch surfacing (IC-154), deduplicated/modularized `evals/checks/guard.sh` (IC-112, IC-208), pinned `shellcheck v0.10.0` with SHA-256 verification in CI (IC-206), and enforced `v*` release tag matching against `plugin.json` in CI (IC-110)
- 2.9.1: added `auto` harness detection (scans config directories and PATH to find harnesses installed on the user's PC), `--update` (refreshes only already-installed skill folders and sibling `cyclegoal` without touching unused harnesses), and `--link` (symlinks on macOS/Linux and admin-free NTFS junctions on Windows so `git pull` updates all linked harnesses at once) to both `install.sh` and `scripts/install.mjs`, with automated checks in `evals/checks/installer.sh` and `evals/run-behavioral-evals.mjs`; enforced incomplete audit reporting (no silent fallback on failed audit subagents), deterministic Phase 4 `git diff --name-only` scope checks before commit, and honest Phase 5 `pass`/`partial`/`fail` verification verdicts (forbidding `done` on unverified or syntax-only checks); limited CI `push` trigger to `main` so PRs run one 6-leg matrix instead of 12 duplicate jobs (IC-139)
- 2.9.0: progressive-disclosure refactor of `SKILL.md` (moved status/goals and phases 4-6 details to `references/status-and-goals.md` and `references/execution-and-verify.md`, cutting base prompt size by ~43% and removing 900+ char lines) plus `quick` mode; Node 18+ audit guard engine (`hooks/audit-guard.mjs`) closing shell wrappers (IC-215), obfuscated inline interpreter evals via a narrow read-only allowlist (IC-216), and network exfil commands (IC-217), plus `evals/checks/guard-batch.mjs` running 230+ guard cases in under 1 second; DASHBOARD includes all 5 open statuses (IC-218), phase 0 checks 4-hour marker age before removal (IC-219), CI validates the plugin on ubuntu, macOS and Windows with `persist-credentials: false` (IC-220), phase 3 states precision-rule confidence cuts (IC-221), and `SKILL.md` description names `show IC-nnn` (IC-201); confirmed Antigravity capabilities in `harnesses.md`; added `--help`, `--status`, `--with-cyclegoal` and native `scripts/install.mjs`; added `get_item` and `dimension` filter to `scripts/backlog-mcp.mjs`; added automated `evals/run-behavioral-evals.mjs`
- 2.8.8: the audit guard covers versioned and alternate interpreters (python3.12, nodejs, pypy3), blocks running files directly (./x, .\x.ps1, x.sh, . ./env.sh) and quoted command names ("rm", r''m), and runs a rule's grep only when its key word is present (faster tests); phase 3 caps ticked DASHBOARD picks and names dropped ones; a missing or empty GOALS.md runs the goal interview everywhere and goal writes are committed; the marker-age test is portable; README names the Antigravity user install folder
- 2.8.7: the audit guard sees commands after {, then, do, else and !; blocks more git environment variables (exec path, ssh, askpass, editor, index file, pager other than cat/less/more) and indirect or PowerShell environment writes; the no-node fallback decodes JSON unicode escapes
- 2.8.6: guard block messages name the rule and offer a PowerShell or file-manager way out, and block git config injection through GIT_CONFIG_* and GIT_EXTERNAL_DIFF; exit-0 guard notices are sent as systemMessage; install.sh rollback messages are truthful; backlog-mcp read errors are clearer; the "show last cycle" view is added; phase 3 lists more open IDs; scripts/check-prereqs.sh is added; drive-letter guard tests now run on Windows
- 2.8.5: the audit guard ignores apostrophes inside double quotes, sees commands behind VAR=value and option-taking wrappers (nice, timeout, setsid, stdbuf, ionice), blocks more writers (ed, ex, shred, split, scp, ssh, sponge, rename, openssl -out), git -c keys that run programs and more git subcommands (branch NAME, archive -o, format-patch, bundle create, notes, update-index, replace, reflog expire, hash-object -w, sparse-checkout, bisect), hooks the PowerShell tool with a minimal denylist and logs fail-open events; install.sh validates --project; the README changelog is newest first and Usage lists show IC-nnn and the scheduled audit offer
- 2.8.4: the audit guard also scans command substitutions inside double quotes, catches more file-write calls (cpSync, writeSync, symlinkSync, linkSync, truncateSync, open modes with > or +, perl open) and shows the stale-marker notice once; block messages tell the agent to ask the user instead of removing the marker; the state rewrite backup works under the guard and never overwrites a larger .prev; install.sh refusal checks now stop the script, print an installed line per target, and a dry run checks ownership.
- 2.8.3: the guard denylist is extended (gh mutations, patch, rsync, archives, docker, kubectl, curl write flags, yarn), the guard marker is refreshed on each guarded call, guard denials are logged by reason class, backlog-mcp errors are diagnosable with a real-file selftest and limit validation, a state-rewrite backup rule is added, and install restores the old install when a replace fails
- 2.8.2: the guard also blocks sh and bash script files, stdin interpreters, npm test, run and exec, make, npx and git output flags, normalizes Windows-style paths, and is armed only after the phase 0 baseline so baseline commands run; the skill warns when the guard cannot see the state directory and disables repo git hooks when committing state in an untrusted repo; chat tables show a short evidence column; CI runs Node 18 on ubuntu, macOS and Windows plus a Linux Node 22 leg for claude plugin validate; the standards staleness warning works without GNU date; backlog-mcp rejects inherited priority keys; the README first-run list covers the goal questions
- 2.8.1: phase 5 guard allow-list refuses sh -c, node -e and install-type commands; merge needs the user's yes like push and PR; goal and cycle report commits are path-limited; the audit guard quotes the marker path in its recovery commands and accepts the quoted rm; CI runs claude plugin validate on Linux with CHECK_STRICT and runs the macOS leg on Node 18; check-skill gains checks for the guard allow-list, path-limited commits and the quoted recovery command; backlog records where IC-093 and IC-094 were done and drops the removed data integrity dimension from its band text
- 2.8.0: goal questions are option cards (pick fields, one question per field with drafted candidates and Keep current, then Save / Cancel; `/cyclegoal` without arguments runs it; reconfirm offers Fill unset fields); standards.md has a closed Status vocabulary, resolved citing contradictions and new verified rows (SemVer 2.0.0, OSV schema, CycloneDX 1.7, SPDX 3.0, Hadolint, OpenAPI 3.2.1, test pyramid, Open Data Contract Standard, IaC scanner rule IDs, OWASP MASVS v2.1.0); check-skill lints the standards tables, checks backlog band consistency and goal cards, and is split into evals/checks/; scoring.md drops the undefined data integrity dimension; score-backlog matches files as delimited tokens; CI adds dependabot, concurrency, timeout, a Node check and shellcheck at warning severity
- 2.7.1: backend performance references in standards.md (OpenTelemetry http and db duration metrics, SRE golden signals, USE) with honest labels: no formal standard defines backend latency thresholds, numeric targets come from the goal profile
- 2.7.0: goal profile (GOALS.md, adaptive first-run interview, one-question reconfirm, "change goal" with History) anchors Impact, feature ideas and a goal link per finding; references/standards.md maps the 9 dimensions to verified standards; every finding carries std:/goal: in Evidence, judgement-only findings are labelled and never P0 by override (except data loss or main-flow crash on a Must-not-fail goal); check-skill covers standards, goals template and SKILL references
- 2.6.0: audit-guard closes awk/sed/sort/tar/script-file bypasses, prints a notice on a stale marker and gives a plain-language 4-hour block message and fewer process spawns; backlog-mcp error, protocol and size hardening; `install.sh --remove`, cleanup and rollback of failed installs, single harness list; Windows runner in CI; scenario-fixtures check; status view with evidence and "show IC-nnn"; DASHBOARD `- [-]` reject mark and `templates/dashboard.md`; stronger Guard rule; check-skill runs the guard suite once
- 2.5.0: regression guards (done items keep a `Guard:` command that later cycles rerun); `## Trend` table over the last 3 cycles; `DASHBOARD.md` open-items checklist whose ticks are offered as picks in phase 3; check-skill validates frontmatter keys and runs `claude plugin validate`; optional read-only MCP server over the backlog (`scripts/backlog-mcp.mjs`, not enabled by default); hotspot factor needs a commit-count spread; audit-only phase 3 says no items were picked; no state-location question when the target is the cwd; audit-guard check works on Git Bash
- 2.4.0: audit guard covers Write, Edit, MultiEdit and NotebookEdit, resists simple bypasses and starts node once per call; CI on ubuntu and macOS with sh -n and shellcheck; installer replaces the old install only after a successful copy; scorer exits on a missing key, matches one-to-one, validates the key and counts known-true extras; cost Metrics line compared across cycles; dedupe drops rejected items; refuted findings count in the precision ledger; next-cycle candidates seed the recommended set; read-only show-backlog view; backlog archive; group b gets shell evidence and a read-only auditor; carried-over ideas keep their full record
- 2.3.0: hook-enforced read-only audit guard (a marker older than 4 hours is ignored and the marker is kept out of git); refute gate before triage; precision ledger, hotspot factor and quality budget in scoring; planted-defect benchmark with recall and precision scorer; Agent Skills spec checks and MIT license; audit agents read only their dimension sections; one set of canonical dimension names; checks that agent tool lists stay read-only; least-privilege CI token and pinned checkout
- 2.2.0: large-project coverage: architecture hotspots, privacy and compliance, API contracts, scale and cost checks within the 9 dimensions; finding cap 25 for projects above ~500 source files
- 2.1.0: works in 10 agent harnesses (harness mapping, install.sh, neutrality checks); cycle 001 fixes: State location template line, template-field and literal changelog checks, CI check, LF line endings, resume docs, shell-free auditor
- 2.0.2: state-write briefs carry full file content and the state files are checked before phase 3 (auditor eval)
- 2.0.1: delegate state writes when the main session cannot write; stop when reference files cannot be read (eval S1)
- 2.0.0: packaged as a Claude Code plugin with read-only auditor and web-researcher agents
- 1.6.0: read-only audit and research agents, merge/push outcome in reports, state outside the target repo, resume of interrupted cycles, evals/ checks and scenarios, install via git clone (cycle 005)
- 1.5.0: new-idea mode: deep web research for extraordinary feature ideas (references/new-idea.md).
- 1.4.0: base-commit validation, deleted-file filter, caps in backlog template, deferral of unpicked items, cost section, README (cycle 004)
- 1.3.0: audit-only, max N items, incremental, monorepo, scheduled audit-only offer (cycle 003)
- 1.2.0: security hardening (cycle 002)
- 1.1.0: focus mode; extra evidence commands
- 1.0.0: initial import; cycle 001 fixes
