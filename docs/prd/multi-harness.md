# PRD: multi-harness improvement-cycle skill

Branch: `feat/multi-harness` (from `improve/cycle-001` at c00f05d). Release: 2.1.0.

## Goal

The `skills/improvement-cycle` skill works in 10 agent harnesses: Claude Code, Codex CLI, Gemini CLI, Cursor, GitHub Copilot, OpenCode, Antigravity, Kiro, Cline, Amp. The skill body uses harness-neutral capability words; one reference file maps each capability to each harness's tools; an installer copies the skill to the right folder; the eval script enforces both.

## Non-goals

- No per-harness agent definition files (Codex TOML, `.gemini/agents`, `.cursor/agents`, ...). Only the existing Claude Code plugin agents stay.
- No change to the phase logic, scoring, templates or dimensions content beyond tool wording.
- No PowerShell installer; the installer is POSIX sh (Git Bash on Windows, as already required).
- No live test in the 9 non-Claude harnesses (manual scenario only).
- The Claude Code plugin packaging (`.claude-plugin/`, `agents/`) is kept unchanged.

## Design decisions

- Approach: neutral core + mapping table (`references/harnesses.md`). Rejected: per-harness copies of SKILL.md (drift), and runtime auto-detection scripts (cannot run before the skill is read).
- Capability words used in SKILL.md and references (defined once in harnesses.md):
  - **ask the user**: the harness's ask-user tool; if none, ask in plain chat and stop the turn until the user answers. A multi-select question becomes a numbered list when the tool has no multi-select; the user replies with numbers or IDs.
  - **read-only subagent**: a subagent whose tools are limited by configuration to read/search (no edit, no shell).
  - **subagent**: any subagent the harness can launch.
  - **shell**: the harness's command tool; evidence commands need a POSIX shell (Git Bash on Windows).
  - **web search / web fetch**: the harness's web tools.
  - **cheap model / strong model**: model choice for subagents where the harness allows it; otherwise the default model.
- Phase 1 rule (harness-neutral): group (a) Security+Stability+Observability needs a read-only subagent; if the harness has none (Codex CLI, Cline, Amp per the table), the main session audits group (a) inline and tells the user. Groups (b) and (c) may use any subagent with the read-only brief; if the harness has no subagents at all, audit all groups inline, sequentially.
- New-idea mode without web search/fetch tools: the existing rule in new-idea.md line 27 applies unchanged (tell the user, continue with code-only ideas labelled `no web research`).
- Groups (b), (c) and the new-idea Step 1 summary use "a read-only subagent if available (cheap model); else any subagent with the read-only brief, and tell the user". Only group (a) falls back to inline when no read-only subagent exists.
- Orchestrator/superpowers integration stays, worded as "an orchestration skill (for example `orchestrator:on` in Claude Code, see harnesses.md)" only inside harnesses.md; SKILL.md says "if an orchestration or TDD/debugging skill is installed (see harnesses.md)".

## Tasks

Each task lists the only files it may touch. Verification for every task ends with `sh evals/check-skill.sh` (last line must be `CHECK: PASS`) unless stated.

### T1 Create `skills/improvement-cycle/references/harnesses.md`

Files: that one file (new).
Content, in this order:
1. Title `# Harness mapping` and one paragraph: SKILL.md uses capability words; this file maps them per harness; when the harness is not listed or a cell says "unconfirmed", use the capability description and the fallback.
2. `## Capabilities` - the 6 capability definitions from "Design decisions" above, each with its fallback.
3. `## Table` - one row per harness with columns: Harness | Project skill dir | User skill dir | Ask the user | Subagent (read-only method) | Shell | Web tools. Use the research data below. Mark unconfirmed values "(unconfirmed)".
4. `## Phase 1 per harness` - one line each: which groups run in read-only subagents, which inline. Read-only subagent available: Claude Code (plugin agent `improvement-cycle:auditor`; fallback `Plan` model sonnet, then `Explore` model sonnet), Gemini CLI (agent in `.gemini/agents` with tools read_file, grep_search), Cursor (subagent with `readonly: true`), GitHub Copilot (custom agent with tools: read, search), OpenCode (built-in `explore`), Antigravity (agent in `.agents/agents` with a read-only tools allowlist), Kiro (custom agent with read-only tools). None: Codex CLI, Cline, Amp -> group (a) inline.
5. `## Claude Code notes` - move here, verbatim in meaning: (a) Claude agent types and models for groups (a) auditor/sonnet, (b) `Explore`/haiku, (c) `Explore`/haiku, new-idea Step 1 summary `Explore`/haiku, web researcher `improvement-cycle:web-researcher` with fallback `Explore` sonnet then `general-purpose` (tell the user, no-edit rule is prose only); (b) look up WebSearch and WebFetch with ToolSearch before launching research agents; use `anthropic-skills:deep-research` if installed; (c) ask-user tool `AskUserQuestion` with multiSelect; (d) state writes through `orchestrator:haiku-coder` (`TYPE: CREATE`/`TYPE: EDIT`) when a rule forbids main-session writes - keep the full text of current SKILL.md line 24 about full content in briefs and the pre-phase-3 existence check; (e) phase 4 execution via `orchestrator:on`, commit via `haiku-coder` `TYPE: COMMIT`, else `superpowers:systematic-debugging` / `superpowers:test-driven-development`; (f) without the plugin system the agents fall back to `Plan`/`Explore`.
6. `## Sources` - the source URL list from the research notes, one line.

Research data (fetched 2026-11-17):

| Harness | Project skill dir | User skill dir | Ask the user | Subagent / read-only | Shell | Web |
|---|---|---|---|---|---|---|
| Claude Code | .claude/skills | ~/.claude/skills (plugin preferred) | AskUserQuestion | Agent tool; plugin agent or tools allowlist without Bash | Bash (PowerShell on Windows) | WebSearch, WebFetch |
| Codex CLI | .agents/skills | ~/.agents/skills | request_user_input (unconfirmed) | spawn agents; no per-agent read-only | shell_command | web search (unconfirmed) |
| Gemini CLI | .agents/skills (or .gemini/skills) | ~/.agents/skills (or ~/.gemini/skills) | ask_user | .gemini/agents/*.md with tools allowlist | run_shell_command (unconfirmed) | google_web_search, web_fetch (unconfirmed) |
| Cursor | .agents/skills (or .cursor/skills) | ~/.agents/skills (or ~/.cursor/skills) | AskQuestion (unconfirmed) | Task tool; readonly: true | terminal | web search (unconfirmed) |
| GitHub Copilot | .agents/skills (or .github/skills) | ~/.agents/skills (or ~/.copilot/skills) | ask_user (CLI), askQuestions (VS Code) | task (CLI) / runSubagent (VS Code); tools: read, search | execute | fetch (unconfirmed) |
| OpenCode | .agents/skills (or .opencode/skills) | ~/.agents/skills (or ~/.config/opencode/skills) | question | subagent; built-in explore is read-only | shell | webfetch (unconfirmed) |
| Antigravity | .agents/skills | ~/.gemini/config/skills | plain chat (unconfirmed) | invoke_subagent; .agents/agents/<name>.md tools allowlist | run_command | unconfirmed |
| Kiro | .kiro/skills | ~/.kiro/skills | plain chat (unconfirmed) | use_subagent; custom agent read-only tools | shell | unconfirmed |
| Cline | .cline/skills | ~/.cline/skills | ask_question | spawn_agent (CLI/Desktop only); not read-only | run_commands | unconfirmed |
| Amp | .agents/skills | ~/.agents/skills | plain chat (unconfirmed) | Task (unconfirmed); read-only unconfirmed | Bash (unconfirmed) | unconfirmed |

Sources line: code.claude.com/docs/en/skills, code.claude.com/docs/en/sub-agents, learn.chatgpt.com/docs/build-skills, learn.chatgpt.com/docs/agent-configuration/subagents, geminicli.com/docs/cli/skills/, geminicli.com/docs/tools/ask-user/, geminicli.com/docs/core/subagents/, cursor.com/docs/context/skills, cursor.com/docs/subagents, docs.github.com/en/copilot/concepts/agents/about-agent-skills, docs.github.com/en/copilot/reference/custom-agents-configuration, code.visualstudio.com/docs/agents/run/subagents.md, opencode.ai/docs/skills/, opencode.ai/docs/agents/, antigravity.google/docs/skills, antigravity.google/docs/subagents.md, kiro.dev/docs/skills/, kiro.dev/docs/reference/built-in-tools/, docs.cline.bot/customization/skills, docs.cline.bot/features/subagents, ampcode.com/manual/agent-skills.md.

Verify: file exists; `grep -c '^| ' skills/improvement-cycle/references/harnesses.md` >= 12 (header + separator + 10 rows).

### T2 Neutralize `skills/improvement-cycle/SKILL.md`

Files: SKILL.md only. Depends on T1.
- Add `references/harnesses.md` to the "References:" sentence (line 18) and a sentence: read it in phase 0 before the first question and use its row for the current harness.
- Add after line 12 a short "Capability words" paragraph: "ask the user", "read-only subagent", "subagent", "shell", "web search/fetch", "cheap/strong model" are defined in `references/harnesses.md`.
- Line 24: replace with exactly this paragraph:
  "If a hook or rule forbids the main session from writing files, write and update state files through a subagent that can write (Claude Code specifics in `references/harnesses.md`), with absolute paths. Put the full file content (or exact old -> new edits) in the brief and require its write or edit tool; never ask the subagent to copy, move or render a file drafted elsewhere (shell copies are often denied). Never postpone state writes past the phase that owns them: before phase 3 asks the user, confirm with a file read or search that BACKLOG.md and the cycle report exist under the target's docs/improvement/; if either is missing, send the subagent a new brief with the full content once, and if it is still missing, tell the user the state files could not be written."
- Every "ask with `AskUserQuestion`" / "`AskUserQuestion` multiSelect" -> "ask the user" / "ask the user (multi-select)" (lines 28, 29, 35, 37, 90).
- Phase 1 step 1 (lines 48-51): groups stay (a)/(b)/(c); (a) "a read-only subagent (strong model); if the harness has none, audit group (a) inline and tell the user"; keep the shell-evidence pre-run sentence; (b) and (c) "a read-only subagent if available (cheap model); else any subagent with the read-only brief, and tell the user". Add: "If the harness has no subagents, audit all FOCUS groups inline, sequentially." Remove agent type names, model names and the fallback chain (now in harnesses.md).
- Line 59 (brief): "Without a Bash tool, run grep-style commands with the Grep and Glob tools" -> "Without a shell, run grep-style commands with the harness's file search tools".
- Phase 4 step 2 (lines 102-103): "If an orchestration skill is installed (see `references/harnesses.md`), load it and pass a brief: goal, evidence, acceptance criteria, verify command, files in scope (nothing else may change). The per-item commit in step 4 is an explicit instruction of this workflow and overrides the orchestration skill's default "do not commit"; commit through that skill's commit step."; "Otherwise do the work directly: use an installed debugging or test-driven-development skill if available; else write a failing check first, then fix." Keep the sentence that the per-item commit overrides an orchestrator's "do not commit" default.
- Phase 6 step 3: "schedule or cron tools" stays (already neutral).
- Frontmatter unchanged.
Verify: `grep -n -E 'AskUserQuestion|Explore|general-purpose|orchestrator:|superpowers:|improvement-cycle:|haiku|sonnet|Bash tool' skills/improvement-cycle/SKILL.md` prints nothing; phase headings unchanged; check-skill PASS.

### T3 Neutralize `references/dimensions.md` and `references/new-idea.md`

Files: those two only. Depends on T1.
- dimensions.md line 5: "Run evidence commands with the shell (a POSIX shell; Git Bash on Windows). They use POSIX syntax ... and fail in PowerShell or cmd."
- new-idea.md line 11: replace only the start "One `Explore` agent (haiku) returns" with "One read-only subagent if available (cheap model; else any subagent with a no-edit brief, and tell the user; inline when the harness has no subagents) returns"; keep the rest of the line.
- new-idea.md line 20: replace the whole line with exactly: "Launch up to 3 research subagents in parallel, limited to web search and web fetch where the harness allows it (Claude Code agent names and tool lookup steps are in `references/harnesses.md`); if the harness has web tools but no subagents, research the questions inline. 2-3 questions each, covering:" (lines 21-23 stay; line 27 stays unchanged as the no-web fallback).
- new-idea.md line 25: "Do NOT edit files or run Bash; use only WebSearch and WebFetch." -> "Do NOT edit files or run shell commands; use only web search and web fetch."
- new-idea.md line 26: replace with: "If no subagent can be limited to web tools, tell the user that the no-edit and no-shell rule is prose only."
Verify: `grep -n -E 'WebSearch|WebFetch|ToolSearch|Explore|general-purpose|Bash tool|improvement-cycle:|anthropic-skills:' skills/improvement-cycle/references/dimensions.md skills/improvement-cycle/references/new-idea.md` prints nothing.

### T4 Create `install.sh` (repo root)

Files: install.sh (new). POSIX sh, `set -eu`, no bashisms, runs from any cwd (resolve source as `$(dirname "$0")/skills/improvement-cycle`).
Usage: `sh install.sh <harness|all> [--project DIR | --user] [--dry-run]`. Default scope `--project .`.
Harness ids: claude, codex, gemini, cursor, copilot, opencode, antigravity, kiro, cline, amp.
Target folder (the skill goes to `<base>/improvement-cycle`):
- project: claude -> `DIR/.claude/skills`; kiro -> `DIR/.kiro/skills`; cline -> `DIR/.cline/skills`; all others -> `DIR/.agents/skills`.
- user (`$HOME`): claude -> `~/.claude/skills`; kiro -> `~/.kiro/skills`; cline -> `~/.cline/skills`; antigravity -> `~/.gemini/config/skills`; all others -> `~/.agents/skills`.
Behaviour:
- Print one line per harness: `<harness> -> <target>/improvement-cycle`. `all` prints 10 lines but copies each distinct target once.
- `--dry-run`: print the lines, copy nothing, exit 0.
- If the target `improvement-cycle` folder exists: replace it only if its `SKILL.md` has the line `name: improvement-cycle`; otherwise print an error naming the path and exit 1 without touching it.
- Copy with `mkdir -p` + `cp -R`. Copy only `skills/improvement-cycle` (not agents/, evals/).
- Unknown harness or option, or no arguments: print usage to stderr, exit 2. Start with `[ $# -ge 1 ] || usage` and read args as `${1-}` (set -u safe).
- Paths may contain spaces (`$HOME` here is "C:/Users/Design Boedjang"): quote every expansion. Collect distinct targets as a newline-separated string and loop with `printf '%s\n' "$targets" | while IFS= read -r t; do ...; done` (never `for t in $targets`).
- Replace step: `grep -qx 'name: improvement-cycle' "$t/SKILL.md"` then `rm -rf "$t"` then `mkdir -p "$(dirname "$t")"` then `cp -R "$src" "$t"` (removing first prevents a nested `improvement-cycle/improvement-cycle`).
- For claude, print a note line: `note: the Claude Code plugin also installs the read-only agents; see README`.
Example: `sh install.sh codex --project /tmp/p --dry-run` prints `codex -> /tmp/p/.agents/skills/improvement-cycle`.
Verify: `sh install.sh all --project "$(mktemp -d)" --dry-run | grep -c ' -> '` prints 10; `sh install.sh bogus; echo $?` prints 2.

### T5 Extend `evals/check-skill.sh`, `evals/README.md`, `evals/scenarios.md`

Files: those three only. Depends on T1-T4.
New checks in check-skill.sh (before the final PASS/FAIL), each a `check`/`pass`/`fail` line:
- `harness-neutral`: this command must print nothing; on failure the fail reason lists its output (first 5 lines):

```sh
grep -rn -E 'AskUserQuestion|TodoWrite|ToolSearch|WebSearch|WebFetch|`Explore`|`Plan`|general-purpose|subagent_type|orchestrator:|superpowers:|anthropic-skills:|improvement-cycle:[a-z]|haiku|sonnet|Bash tool' --include='*.md' skills/improvement-cycle | grep -v '^skills/improvement-cycle/references/harnesses.md:' | head -n 5
```

- Temp dirs: one `root=$(mktemp -d)` with a single `trap 'rm -rf "$root"' EXIT`; every installer test uses a subdir of `$root`. The `installer-copy` test uses `--project "$root/with space"` and also asserts `.agents/skills/improvement-cycle/improvement-cycle` does not exist after the second run.
- `harness-table`: harnesses.md contains a table row starting `| <Name> |` for each of the 10 harness names (Claude Code, Codex CLI, Gemini CLI, Cursor, GitHub Copilot, OpenCode, Antigravity, Kiro, Cline, Amp).
- `name-matches-folder`: the frontmatter name equals the basename of the skill folder.
- `installer-dry-run`: `sh install.sh all --project "$tmp" --dry-run` prints exactly 10 lines containing ` -> `.
- `installer-copy`: in a `mktemp -d` dir, `sh install.sh all --project "$tmp"` exits 0 and `SKILL.md` exists under `.agents/skills/improvement-cycle`, `.claude/skills/improvement-cycle`, `.kiro/skills/improvement-cycle`, `.cline/skills/improvement-cycle`; running it a second time also exits 0 (replace path); then remove `$tmp`.
- `installer-refuses-foreign`: create `$tmp/.agents/skills/improvement-cycle/SKILL.md` containing `name: other`; `sh install.sh codex --project "$tmp"` exits 1 and the file still says `name: other`.
- The existing `agent-files` check keeps working (improvement-cycle:<agent> refs now live only in harnesses.md).
evals/README.md: list the new checks in one line each.
evals/scenarios.md: add scenario S10 "non-Claude harness": in Codex CLI (or any harness without a read-only subagent) on a project above the small threshold, group (a) is audited inline and the user is told; questions are asked in chat and the turn stops until the user answers; no Claude tool names appear in chat.
Verify: `sh evals/check-skill.sh` ends `CHECK: PASS`; temporarily breaking is not required.

### T6 README, manifest, version 2.1.0

Files: README.md, .claude-plugin/plugin.json.
- README: replace "## Without the plugin system" with "## Other harnesses": a compatibility table (Harness | Install command | Read-only audit agents) for the 10 harnesses, using `sh install.sh <id> --project <repo>` or `--user`; note that `.agents/skills` serves Codex, Gemini, Cursor, Copilot, OpenCode, Antigravity and Amp; Claude Code without the plugin falls back to built-in agents; details in `skills/improvement-cycle/references/harnesses.md`. Read-only column: "plugin agents" for Claude Code, "yes" for Gemini/Cursor/Copilot/OpenCode/Antigravity/Kiro, "no (group a inline)" for Codex/Cline/Amp.
- README Layout: add `install.sh` line. Requirements: "POSIX shell (Git Bash on Windows) for evidence commands and install.sh".
- Version line -> `Version: 2.1.0 (plugin)`; changelog line at the top of the list's newest entries (above `- 2.0.2:`): `- 2.1.0: works in 10 agent harnesses (harness mapping, install.sh, neutrality checks); cycle 001 fixes: State location template line, template-field and literal changelog checks, CI check, LF line endings, resume docs, shell-free auditor`.
- plugin.json version -> "2.1.0".
Verify: check-skill PASS (readme-version, changelog-version, plugin-version).

## Acceptance tests

1. `sh evals/check-skill.sh` ends `CHECK: PASS` with the 6 new checks listed as PASS.
2. `sh install.sh all --project <tmp> --dry-run` prints 10 lines; real install creates the 4 distinct skill folders.
3. Grep of Claude-only names under `skills/improvement-cycle` matches only `references/harnesses.md`.
4. SKILL.md still has phase headings 0-6 and the same phase steps (only tool wording changed): `git diff improve/cycle-001 -- skills/improvement-cycle/SKILL.md` shows no removed rule other than the tool/agent names moved to harnesses.md.
5. CI workflow (unchanged) runs check-skill.sh on ubuntu; `mktemp -d` and `sh` are available there.

## Risks

- Unconfirmed tool names for some harnesses: marked "(unconfirmed)", and the capability definitions give a fallback (plain chat, inline audit).
- Moving Claude specifics out of SKILL.md could weaken Claude Code behaviour: SKILL.md explicitly says to read harnesses.md in phase 0, and the Claude notes keep every rule from the removed lines.
- check-skill.sh now writes to temp dirs: use `mktemp -d` and `trap 'rm -rf "$tmp"' EXIT`.
- Windows CRLF: `.gitattributes` already forces LF.

## Assumptions

- `.agents/skills` is read by Codex, Gemini, Cursor, Copilot, OpenCode, Antigravity and Amp (research notes); Claude Code, Kiro and Cline need their own folders.
- Uncommitted cycle 001 state in the main checkout (`docs/improvement/`) is out of scope here; the user decides on it separately.
