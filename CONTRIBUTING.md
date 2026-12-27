# Contributing

Contributions to `improvement-cycle` are welcome via pull requests against `main`.

## Requirements

- Node.js 18+ (zero third-party runtime or test dependencies; hooks, `scripts/install.mjs`, and core Node evals run natively without POSIX `sh`)
- POSIX `sh` (Git Bash on Windows) — required only for `sh evals/check-skill.sh`, `sh -n`, and `install.sh`
- Optional: `shellcheck` (`-S warning` in CI) and `claude` CLI (`claude plugin validate` in strict CI)

## Local Checks

Fast native Node checks (no POSIX `sh` required):

```sh
node scripts/install.mjs --doctor
node evals/checks/guard-batch.mjs
node evals/run-behavioral-evals.mjs
```

Run the full check suite before opening a PR (`check-skill.sh` runs `guard-batch.mjs`, `run-behavioral-evals.mjs`, and all script `--selftest` checks):

```sh
sh evals/check-skill.sh
git ls-files '*.sh' | while IFS= read -r f; do sh -n "$f" || exit 1; done
```

## Conventions

- Keep skill prose harness-neutral outside `skills/improvement-cycle/references/harnesses.md`.
- Keep `skills/improvement-cycle/SKILL.md` at or below 500 lines and keep `skills/cyclegoal/SKILL.md` at or below 60 lines.
- Keep commits focused (one logical change or backlog item per commit) and add regression checks in `evals/` for bug fixes.
