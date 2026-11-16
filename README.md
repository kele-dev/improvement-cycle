# Improvement Cycle

Audits an existing project across 9 dimensions, proves findings with evidence, lets you pick items, then executes them one commit each.

Version: 1.6.0 (read-only agents, resume, evals)

## Install

```bash
git clone https://github.com/kele-dev/improvement-cycle.git ~/.claude/skills/improvement-cycle
```

The repository is private; you need read access to it.

## Update

```bash
git -C ~/.claude/skills/improvement-cycle pull --ff-only
```

If the fast-forward fails, the installed copy has local edits: commit or move them first.

## Usage

- Plain run: "improve this project"
- Focus: "security saja" (or "focus on performance")
- Audit only: "audit saja" (no code changes)
- Limit: "maksimal 3 item" (at most 3 picked items)
- Incremental: "incremental" (only files changed since the last cycle's base commit)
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
