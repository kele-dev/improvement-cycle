# Improvement Cycle

Audits an existing project across 9 dimensions, proves findings with evidence, lets you pick items, then executes them one commit each.

Version: 2.0.2 (plugin)

## Install

```bash
/plugin marketplace add kele-dev/Claude-Orchestrator-Skill
```

```bash
/plugin install improvement-cycle@kele-dev
```

The `kele-dev` marketplace lives in the kele-dev/Claude-Orchestrator-Skill repository and lists this plugin; this repository holds the plugin source. Both repositories are private, so git on the machine needs read access to them.

## Update

```bash
/plugin marketplace update kele-dev
```

```bash
/plugin update improvement-cycle@kele-dev
```

## Without the plugin system

Copy `skills/improvement-cycle` to `~/.claude/skills`; the audit and research agents then fall back to Plan/Explore.

## Layout

- `.claude-plugin/` plugin manifest
- `skills/improvement-cycle/` the skill (SKILL.md, references, templates)
- `agents/` read-only auditor and web-researcher agents
- `evals/` static checks and manual scenarios

## Usage

- Plain run: "improve this project"
- Focus: "security saja" (or "focus on performance")
- Audit only: "audit saja" (no code changes)
- Limit: "maksimal 3 item" (at most 3 picked items)
- Incremental: "incremental" (only files changed since the last cycle's base commit)
- Resume: "lanjutkan siklus perbaikan" (or "continue the improvement cycle") resumes items left `picked` or `in-progress` by an interrupted cycle
- New ideas: "new idea" (deep web research for extraordinary feature ideas)
- Monorepo: detected automatically; each package gets a smoke check

## State

Stored in `docs/improvement/` in the target repo by default; another location (for example when the target is not a git repo) can be chosen in phase 0 and is recorded in each cycle report:
- `docs/improvement/BACKLOG.md` (all items and statuses)
- `docs/improvement/cycles/NNN-YYYY-MM-DD.md` (one report per cycle)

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

## Requirements

- Git Bash on Windows (or any POSIX shell)
- Optional: an orchestrator skill for item execution

## Changelog

- 1.0.0: initial import; cycle 001 fixes
- 1.1.0: focus mode; extra evidence commands
- 1.2.0: security hardening (cycle 002)
- 1.3.0: audit-only, max N items, incremental, monorepo, scheduled audit-only offer (cycle 003)
- 1.4.0: base-commit validation, deleted-file filter, caps in backlog template, deferral of unpicked items, cost section, README (cycle 004)
- 1.5.0: new-idea mode: deep web research for extraordinary feature ideas (references/new-idea.md).
- 1.6.0: read-only audit and research agents, merge/push outcome in reports, state outside the target repo, resume of interrupted cycles, evals/ checks and scenarios, install via git clone (cycle 005)
- 2.0.2: state-write briefs carry full file content and the state files are checked before phase 3 (auditor eval)
- 2.0.1: delegate state writes when the main session cannot write; stop when reference files cannot be read (eval S1)
- 2.0.0: packaged as a Claude Code plugin with read-only auditor and web-researcher agents
