# evals/

Checks for the improvement-cycle skill itself.

- `check-skill.sh`: static checks (frontmatter, description length, referenced files, template fields referenced by SKILL.md, README version and changelog, phase headings). Run it from any directory.
  - `harness-neutral`: no Claude-only tool or agent names under `skills/improvement-cycle` outside `references/harnesses.md`.
  - `harness-table`: `references/harnesses.md` has a row for each of the 10 harnesses.
  - `name-matches-folder`: the SKILL.md `name:` equals the skill folder name.
  - `installer-dry-run`: `install.sh all --dry-run` prints 10 target lines.
  - `installer-copy`: `install.sh all` installs into the 4 distinct folders and a second run replaces them without nesting.
  - `installer-refuses-foreign`: `install.sh` refuses to replace a folder that is not an improvement-cycle install.
- `scenarios.md`: 10 manual behaviour scenarios, each run in a fresh Claude Code session against a throwaway fixture repo.

## Before every commit to the skill

    sh evals/check-skill.sh

The last line must be `CHECK: PASS`.

CI runs the same check on every push and pull request (`.github/workflows/check.yml`).

## Running scenarios

Run each scenario in `scenarios.md` in a fresh session. A scenario passes only if every Expected check holds. Record the result in the current improvement cycle report of the skill: scenario id (S1-S9), date, pass or fail, and a short note.
