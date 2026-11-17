# PRD: audit guard hardening (cycle 005, IC-032 and IC-033)

## Goal

Make `hooks/audit-guard.sh` catch the known bypasses of its Bash deny-list (IC-032) and guard the file tools Write, Edit, MultiEdit and NotebookEdit during phases 0-3 (IC-033), with eval cases in `evals/check-skill.sh` that run in both the node and the node-hidden (sed fallback) passes.

## Non-goals

- The guard stays an accident and naive-injection guard, not a security boundary. Obfuscation (variables, base64, aliases, scripts written earlier, symlinks) stays out of scope and is documented as such.
- No change to the marker lifecycle (4-hour expiry, exact-removal allow rule).
- No guard for other harnesses.

## Current state

- `hooks/audit-guard.sh:24-35` deny-list; rm-family needs a prefix of start, `;`, `&`, `|` or space, so `/bin/rm`, `\rm` and `$(rm` pass. `git` subcommands must follow `git ` directly, so `git -C . commit` passes. No rule for `sh -c`, interpreters with inline code, `touch`, `mkdir`, `curl -o`, `wget`, `find -delete`, `perl -i`.
- `hooks/hooks.json:5` matcher is `Bash` only.
- `evals/check-skill.sh` function `guard_cases` holds guard_expect cases and runs twice (normal PATH, then node hidden).
- `skills/improvement-cycle/references/harnesses.md` bullet (g) lists the bypasses this work closes.

## Task 1 (IC-032): wider Bash deny-list

File: `hooks/audit-guard.sh`. Replace the deny `if printf ... | grep -Eq ...; then deny=1; fi` block (lines 23-35) with exactly this (tabs for indentation; keep the existing package-manager lines in the place marked):

```sh
deny=0
interp='(^|[;&|(` /])(node|python3?|perl|ruby|php|deno|bun)( +-[^ ]+)* +(-e|-c|--eval|-r|-E|-p)( |$)'
writes='(writeFile|appendFile|unlink|rmSync|rmdirSync|mkdirSync|renameSync|copyFile|createWriteStream|child_process|execSync|spawn|shutil|subprocess|write_text|write_bytes|FileUtils|File\.(write|delete|open)|\.(remove|unlink|rename|replace|rmdir|mkdir|makedirs|touch|system)\(|open\([^,)]*,[^)]*['"'"'"][wax]|system\(|exec\()'
if printf '%s\n' "$cmd" | grep -Eq \
	-e '(^|[;&|(` ])(\\|/[^ ;&|]*/)?(rm|mv|cp|chmod|chown|truncate|dd|tee) ' \
	-e '(^|[;&|(`]) *((sudo|env|command|nohup|xargs|time) +)*(\\|/[^ ;&|]*/)?(rmdir|unlink|ln|install|touch|mkdir) ' \
	-e 'sed -i' \
	-e 'perl[^;&|]* -[a-zA-Z]*i' \
	<existing npm/pip/cargo/gem lines, unchanged> \
	-e 'git( +-[Cc] +[^ ]+| +--[a-z-]+(=[^ ]+)?)* +(commit|push|reset|checkout|switch|rebase|merge|stash|clean|apply|am|cherry-pick|revert|tag|rm|mv|restore)( |$)' \
	-e '(^|[;&|(` /])(sh|bash|zsh|dash|ksh) +-[a-z]*c( |$)' \
	-e '(^|[;&|( ])eval ' \
	-e 'curl[^;&|]* (-[a-zA-Z]*[oO][a-zA-Z]*|--output|--remote-name)( |$)' \
	-e '(^|[;&|( ])wget ' \
	-e 'find[^;&|]* -(delete|fprint|fprintf|fls)( |$)' \
	-e '(^|[ :])migrate([ :]|$)'; then
	deny=1
fi
if [ "$deny" -eq 0 ] && printf '%s\n' "$cmd" | grep -Eq "$interp" && printf '%s\n' "$cmd" | grep -Eq "$writes"; then
	deny=1
fi
```

Notes:
- The old rm-family rule keeps its space prefix (so `grep -rn rm src` stays blocked, as today). The new names (`rmdir`, `unlink`, `ln`, `install`, `touch`, `mkdir`) match only in command position (start, after a separator, `(` or backtick, optionally after `sudo`/`env`/`command`/`nohup`/`xargs`/`time`), so audit greps such as `grep -rn install src` stay allowed.
- A path prefix counts only when it starts with `/` (absolute), so `ls scripts/install foo` stays allowed and `/usr/bin/install x` is blocked.
- The old git rule is replaced by the git-options rule (superset).
- The quoted-string strip and `>` check after this block stay unchanged.

Acceptance (add to `guard_cases`, JSON-escaped like the existing ones):
- exit 2: `/bin/rm -rf src`; `\rm -rf src` (JSON `\\rm`); `echo $(rm -rf src)`; `sh -c x`; `bash -lc x`; `git -C . commit -m x`; `git -c user.name=x commit -m x`; `touch a`; `ls; mkdir b`; `xargs touch`; `/usr/bin/install x y`; `curl -o f https://example.com`; `curl -sOL https://example.com/f`; `wget https://example.com`; `find . -name x -delete`; `perl -pi -e s/a/b/ f`; `node -e "require('fs').writeFileSync('f','x')"`; `python3 -c "open('f','w').write('x')"`; `python3 -c "import pathlib;pathlib.Path('f').write_text('x')"`.
- exit 0: `python3 -c "import json,sys;json.load(open(sys.argv[1]))" a.json`; `python3 -c "import yaml,sys;yaml.safe_load(open(sys.argv[1]))" a.yml`; `node --check x.js`; `curl -sI https://example.com`; `find . -name "*.md"`; `git -C . status`; `git log --oneline`; `grep -rn rmdir src`; `grep -rn install src`; `ls scripts/install foo`.
- All existing cases keep their result.

## Task 2 (IC-033): guard file tools

Files: `hooks/hooks.json`, `hooks/audit-guard.sh`.

1. `hooks/hooks.json` matcher becomes `Bash|Write|Edit|MultiEdit|NotebookEdit`.
2. In the guard, right after the marker and expiry checks (before the command extraction), extract `tool` (`tool_name`) and `path` (`tool_input.file_path`, else `tool_input.notebook_path`): with node via `JSON.parse` (empty string on any error), else with sed on the newline-flattened input: tool `s/.*"tool_name"[[:space:]]*:[[:space:]]*"([^"]*)".*/\1/p`, path `s/.*"(file_path|notebook_path)"[[:space:]]*:[[:space:]]*"(([^"\\]|[\\].)*)".*/\2/p`.
3. Then exactly:

```sh
if [ -z "$tool" ] && printf '%s' "$input" | grep -Eq '"(file_path|notebook_path)"[[:space:]]*:'; then
	tool=file-tool
fi
if [ -n "$tool" ] && [ "$tool" != Bash ]; then
	base=${CLAUDE_PROJECT_DIR:-$PWD}
	p=${path#"$base/"}
	case "/$p/" in */../*) p="" ;; esac
	case "$p" in docs/improvement/?*) exit 0 ;; esac
	printf '%s\n' "improvement-cycle audit guard: file edits outside docs/improvement/ are blocked while $marker exists (phases 0-3). Remove the marker with: rm -f $marker" >&2
	exit 2
fi
```

4. Bash handling is unchanged when `tool` is `Bash` or empty (keeps old inputs working).

Acceptance: a helper `guard_file_expect <exit> <tool_name> <key> <path>` in `evals/check-skill.sh` (JSON `{"tool_name":"<tool>","tool_input":{"<key>":"<path>"}}` piped to the hook like guard_rc, same PATH/GUARD_SH handling), called inside `guard_cases` so both passes run it:
- exit 0: Write file_path `docs/improvement/BACKLOG.md`; Write file_path `$root/guard/docs/improvement/cycles/005-x.md`; Edit file_path `docs/improvement/BACKLOG.md`.
- exit 2: Edit file_path `src/a.js`; Write file_path `docs/improvement/../src/a.js`; Write file_path `docs/improvementX/a.md`; Write file_path `/tmp/x.md`; MultiEdit file_path `README.md`; NotebookEdit notebook_path `nb.ipynb`; Write with empty file_path; and input without tool_name `{"tool_input":{"file_path":"src/a.js"}}` (fail closed).
- With the marker stale and with the marker absent (existing positions in `guard_cases`): Edit `src/a.js` exits 0.
- hooks.json: add to the existing hooks.json check that the file contains `Write` and `NotebookEdit` (grep -q).

## Task 3: docs

- `skills/improvement-cycle/references/harnesses.md` bullet (g): the hook guards Bash and the file tools (Write, Edit, MultiEdit, NotebookEdit: only paths under `docs/improvement/` allowed while the marker exists). Replace the bypass examples with what still gets through: obfuscation such as variables, `base64`, aliases, symlinks under docs/improvement/, or scripts written before the audit. Name harmless commands it may block: unquoted keyword greps such as `grep -rn rm src`, `curl -o /dev/null`, `./docs/improvement/...` paths, and subagent writes to scratch folders. Keep "not a security boundary".
- `skills/improvement-cycle/SKILL.md`: where it says file edits outside `docs/improvement/` are not allowed in phases 0-3, add that the Claude Code hook enforces it for file tools (one clause). Keep SKILL.md <= 500 lines.

## Verification

- `sh evals/check-skill.sh 2>&1 | tail -n 3` -> `CHECK: PASS`.
- `bash /Users/bagushariwijaya/.claude/orchestrator/-users-bagushariwijaya-downloads-improvement-cycle/verify.sh 2>&1 | tail -n 1` -> `VERIFY: PASS (3/3)`.
- Negative tests: remove `(\\|/[^ ;&|]*/)?` from the first rule -> FAIL audit-guard; make the file-tool branch `exit 0` always -> FAIL audit-guard. Revert both.
- `sh -n hooks/audit-guard.sh`; JSON parse of hooks/hooks.json.

## Commits

- IC-032: `improve(security): audit guard catches path, shell, git-option, download and interpreter bypasses` (hooks/audit-guard.sh, evals/check-skill.sh).
- IC-033: `improve(security): audit guard covers Write, Edit, MultiEdit and NotebookEdit` (hooks/hooks.json, hooks/audit-guard.sh, evals/check-skill.sh, harnesses.md, SKILL.md, this PRD).

## Risks

- More harmless commands blocked during the audit (see Task 3 list). Accepted: the auditor is read-only; the message tells how to remove the marker.
- Subagents in phases 0-2 that write to a scratchpad or /tmp with file tools are blocked. Accepted; state writes go to docs/improvement/.
- A symlink under docs/improvement/ that points outside is writable. Out of scope.
- The sed fallback cannot parse every JSON shape. An unparsed file-tool input fails closed via the `"file_path"` presence check.

## Assumptions

- Claude Code PreToolUse input carries `tool_name` and `tool_input.file_path` for Write, Edit and MultiEdit, and `tool_input.notebook_path` for NotebookEdit (reviewer confirmed). MultiEdit may no longer exist; keeping it in the matcher is harmless.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
