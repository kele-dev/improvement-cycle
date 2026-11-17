# evals/

Checks for the improvement-cycle skill itself.

- `check-skill.sh`: static checks (frontmatter, description length, referenced files, template fields referenced by SKILL.md, README version and changelog, phase headings). Run it from any directory.
- `scenarios.md`: 9 manual behaviour scenarios, each run in a fresh Claude Code session against a throwaway fixture repo.

## Before every commit to the skill

    sh evals/check-skill.sh

The last line must be `CHECK: PASS`.

CI runs the same check on every push and pull request (`.github/workflows/check.yml`).

## Running scenarios

Run each scenario in `scenarios.md` in a fresh session. A scenario passes only if every Expected check holds. Record the result in the current improvement cycle report of the skill: scenario id (S1-S9), date, pass or fail, and a short note.
