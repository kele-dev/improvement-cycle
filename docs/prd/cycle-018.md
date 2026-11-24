# PRD: improvement-cycle cycle 018 (10 backlog items plus the 2.8.5 release)

Source: orchestrator:opus-planner output, saved unchanged. Status: reviewed by opus-reviewer before execution (5 fixes applied); executed in cycle 018.

Repo: `C:\Users\bagus\OneDrive\Documents\Improvement Cycle Skill\improvement-cycle`, branch improve/cycle-018. The working tree has uncommitted state from cycle 018 (BACKLOG.md, DASHBOARD.md, cycles/018, docs/prd). Leave those files out of every item commit.

## Goal
Close the audit-guard bypasses IC-176, 177, 178, 179, 180 and 181. Log the guard's fail-open events (IC-135). Validate `install.sh --project` (IC-142). Fix the README changelog order and the Usage list (IC-187, IC-188). Release 2.8.5. Make one commit per item.

## Non-goals
- Turning the guard into a security boundary. Quoted or variable command names stay out of scope.
- Parsing PowerShell completely.
- Changing the marketplace repo or the sync flow.
- Rewriting or weakening any existing `guard_expect` or installer test.
- Changing SKILL.md beyond one edited line (it stays at 196 lines).
- IC-135's original asks (a deny message naming the rule, exit-0 notices as JSON systemMessage) are out of scope.

## Verify recipes (Git Bash, run from the repo root)
- **Q (quick probe, seconds).** Set P to a scratch dir outside the repo, then:
  `mkdir -p "$P/docs/improvement"; : > "$P/docs/improvement/.audit-active"; for c in 'CMD1' 'CMD2'; do printf '{"tool_name":"Bash","tool_input":{"command":"%s"}}' "$c" | CLAUDE_PROJECT_DIR="$P" sh hooks/audit-guard.sh 2>/dev/null; echo "$? $c"; done`
  Exit 2 means denied, 0 means allowed. Use `"tool_name":"PowerShell"` for T6.
- **G (guard area, about 3 min, measured 3m08s).** Set S to a fresh scratch dir, then:
  `root="$S" sh -c 'check(){ if [ "$2" -eq 0 ]; then echo "PASS $1"; else echo "FAIL $1: $3"; fi; }; . evals/checks/guard.sh' 2>&1 | tail -n 30`
  It must print `PASS audit-guard` and no `guard: expected` lines.
- **I (installer area).**
  `sh -c 'check(){ if [ "$2" -eq 0 ]; then echo "PASS $1"; else echo "FAIL $1: $3"; fi; }; harness_count=10; SKILL=skills/improvement-cycle/SKILL.md; . evals/checks/installer.sh' 2>&1 | tail -n 30`
- **M (manifest area).**
  `sh -c 'pass(){ echo "PASS $1"; }; fail(){ echo "FAIL $1: $2"; }; check(){ if [ "$2" -eq 0 ]; then pass "$1"; else fail "$1" "$3"; fi; }; README=README.md; PLUGIN=.claude-plugin/plugin.json; SKILLDIR=skills/improvement-cycle; SKILL=$SKILLDIR/SKILL.md; . evals/checks/manifest.sh' 2>&1 | grep -E 'changelog'`
- **Syntax.** Run `sh -n hooks/audit-guard.sh` after every guard edit.
- **Full.** `sh evals/check-skill.sh 2>&1 | tail -n 5` only at the end (T11). The total goes from 80 to 82 checks because T8 and T9 each add one.

## Order and dependencies
T1 -> T2 -> T3 -> T4 -> T5 -> T6 -> T7 all edit `hooks/audit-guard.sh` and `evals/checks/guard.sh`. Each one starts only after the previous task is committed. Seven tasks touch these files, not six: IC-135 edits audit-guard.sh too.

T8 is independent. T9, T10 and T11 edit README.md (so do T6 and T7), so run all tasks strictly in this order. Add new guard tests right before the line `guard_file_expect 0 Write file_path docs/improvement/BACKLOG.md` (currently guard.sh:172), unless a task says otherwise. Test arguments are JSON-escaped: `\"` stands for a double quote and `'"'"'` for an apostrophe.

---

### T1 IC-176: apostrophes inside double quotes hide `>` (Security)
**Files:** hooks/audit-guard.sh, evals/checks/guard.sh

**Logic.** Before the redirect passes (current lines 149-165), compute `cmdq` once. It is `$cmd` with every apostrophe that sits inside a double-quoted string deleted. A loop anchored at the start of the line consumes complete tokens and then deletes one apostrophe per iteration:

```sh
# Apostrophes inside double quotes do not start a single-quoted string: drop them first.
cmdq=$(printf '%s\n' "$cmd" | sed -E -e ':a' -e "s/^(([^\"']|\"[^\"]*\"|'[^']*')*)\"([^\"']*)'/\\1\"\\3/" -e 'ta')
```

Then feed `"$cmdq"` instead of `"$cmd"` into both the `rest=` sed (line 150) and the `rest2=` sed (line 159). Keep `case $cmd in *'$('*...` as it is.

**Checked by hand.** `echo "it's $(date > f) 'x'"` becomes `echo "its $(date > f) x"`, which keeps `>` and is denied. `echo '$(x > y)'` becomes `echo Q` and is allowed. Use separate `-e` arguments for the label and the `ta`, so BSD sed accepts them.

**Tests to add:**
- `guard_expect 2 'echo \"it'"'"'s $(date > f) '"'"'x'"'"'\"'`
- `guard_expect 2 'echo \"it'"'"'s\" > f '"'"'x'"'"''`
- `guard_expect 0 'echo \"it'"'"'s fine\"'`
- `guard_expect 0 'echo \"it'"'"'s $(git log 2>/dev/null)\"'`
- `guard_expect 0 'echo '"'"'$(x > y)'"'"''`

**Verify:** `sh -n`, Q, then G.
**Guard:** `grep -qF 'Apostrophes inside double quotes' hooks/audit-guard.sh`
**Commit:** `improve(Security): audit guard ignores apostrophes inside double quotes when looking for redirects`

### T2 IC-177: one shared command-position prefix (Security), depends on T1
**Files:** hooks/audit-guard.sh, evals/checks/guard.sh

**Logic.** Replace line 79 with the two lines below. `command` takes only `-p`, so `command -v make` stays allowed.

```sh
pre='(([A-Za-z_][A-Za-z0-9_]*=[^ ;&|]*|command( +-p)?|(sudo|doas|env|nohup|time|exec|xargs|nice|timeout|setsid|stdbuf|ionice|chrt|taskset)( +(-[nugskcC] +[^ ;&|-][^ ;&|]*|-[^ ;&|]+|[0-9][^ ;&|]*))*) +)*'
cmdpos='(^|[;&|(`])[[:space:]]*'"$pre"'(\\+|/[^ ;&|]*/)?'
```

Reuse it as follows:
- Line 82 becomes `-e "${cmdpos}(rmdir|unlink|ln|install|touch|mkdir)( |\$)"`.
- Line 95 becomes `-e "${cmdpos}(npm|pnpm|yarn|bun) +(run|run-script|test|t|exec|x|start)( |\$)"`.
- Line 97 becomes `-e '\|[[:space:]]*'"$pre"'(/[^ ;&|]*/)?(sh|bash|zsh|dash|ksh)( |$|;|&|\|)'`.
- Line 98 changes the same way: `((sudo|env|exec) +)*` becomes `'"$pre"'`.
- Lines 94, 109, 110, 111, 140 and 145 already use `$cmdpos` and need no change.

**Tested with grep.** Denied: `FOO=1 touch f`, `nice touch f`, `timeout 5 touch f`, `timeout -s KILL 5 touch f`, `env -i touch f`, `GH_TOKEN=x gh pr merge 1`, `nice -n 10 make all`, `sudo -u root npm run build`, `stdbuf -oL yarn`, `ionice -c 3 touch f`, `xargs -n1 touch`. Allowed: `command -v make`, `command -v touch`, `nice -n 5 grep -rn touch src`, `LANG=C grep -rn install src`, `xargs -I{} grep touch {}`, `timeout 10 git log`, `ls scripts/install foo`.

**Tests to add:** `guard_expect 2` for `FOO=1 touch f`, `nice touch f`, `timeout 5 touch f`, `env -i touch f`, `GH_TOKEN=x gh pr merge 1`, `sudo -u root npm run build`, `nice -n 10 make all`. `guard_expect 0` for `command -v make`, `LANG=C grep -rn install src`, `timeout 10 git log --oneline`, `nice -n 5 grep -rn touch src`.

**Verify:** `sh -n`, Q, then G.
**Guard:** `grep -qF 'nice|timeout|setsid|stdbuf|ionice' hooks/audit-guard.sh`
**Commit:** `improve(Security): audit guard sees commands behind VAR=value, option-taking wrappers, nice, timeout, setsid, stdbuf and ionice`

### T3 IC-181: more file writers (Security), depends on T2
**Files:** hooks/audit-guard.sh, evals/checks/guard.sh

**Logic.**
- Extend the T2 line 82 list to `(rmdir|unlink|ln|install|touch|mkdir|ed|ex|shred|split|scp|ssh|sponge|rename)( |\$)`. It stays at command position only.
- Add `-e '(^|[;&|(\` /])openssl( [^;&|]*)? -(out|keyout)( |$)'`. Checked: `openssl enc -in a -out b` is denied; `openssl x509 -in c.pem -noout -text` and `openssl version` are allowed.

**Tests to add:** `guard_expect 2` for `ed f`, `ex -s f`, `shred -u f`, `split -l 10 f`, `scp a host:b`, `ssh host touch f`, `sort a | sponge a`, `rename s/a/b/ *`, `openssl enc -in a -out b`. `guard_expect 0` for `grep -rn ssh src`, `ssh-keygen -lf k.pub`, `openssl x509 -in c.pem -noout -text`, `ls -l ed`.

**Verify:** Q, then G.
**Guard:** `grep -qF 'shred|split|scp|ssh|sponge|rename' hooks/audit-guard.sh`
**Commit:** `improve(Security): audit guard blocks ed, ex, shred, split, scp, ssh, sponge, rename and openssl -out`

### T4 IC-179: git -c with keys that run programs (Security), depends on T3
**Files:** hooks/audit-guard.sh, evals/checks/guard.sh

**Logic.** Add a new block after the `git config` read-only block. Match case-insensitively, because git config keys are case-insensitive. First strip harmless pager settings:

```sh
# git -c / --config-env with a key whose value runs a program (alias, fsmonitor, pager, editor, hooks, helpers).
gitexec="${gitopt}(-c +|--config-env[= ])['\"]?(alias\\.|core\\.(fsmonitor|pager|editor|sshcommand|hookspath|askpass|gitproxy)|pager\\.|sequence\\.editor|diff\\.external|(diff|merge)\\.[^ =]+\\.(command|textconv|driver)|filter\\.[^ =]+\\.(clean|smudge|process)|credential\\.|gpg\\.|include(if)?\\.|uploadpack\\.)"
if [ "$deny" -eq 0 ] && printf '%s\n' "$cmd" | sed -E "s/ -c +['\"]?core\\.pager=(cat|less)['\"]?( |\$)/ /g" -e 's/ -C +[^ ]+/ /g' | grep -Eiq "$gitexec"; then
	deny=1
fi
```

**Tested with grep.** Denied: `git -c core.fsmonitor='touch f' status`, `git -c alias.x='!touch f' x`, `git -c Core.FSMonitor=x status`, `git --config-env=core.pager=V log`. Allowed: `git -c color.ui=never log`, `git -c core.quotepath=off status`.

**Tests to add:** `guard_expect 2` for `git -c core.fsmonitor='"'"'touch f'"'"' status`, `git -c alias.x='"'"'!touch f'"'"' x`, `git -c core.hooksPath=h status`, `git -c diff.x.textconv=t log -p`, `git -c credential.helper=h fetch`. `guard_expect 0` for `git -c color.ui=never log --oneline`, `git -c core.pager=cat log --oneline`, `git -c core.quotepath=off status`, `git -C include log`, `git -C pager.d status`.

**Verify:** Q, then G.
**Guard:** `grep -qF 'core\\.(fsmonitor|pager' hooks/audit-guard.sh`
**Commit:** `improve(Security): audit guard blocks git -c keys that run programs`

### T5 IC-178: git subcommand gaps (Security), depends on T4
**Files:** hooks/audit-guard.sh, evals/checks/guard.sh

**Logic.**
1. Add to the grep list:
   ```
   -e "${gitopt}(update-index|bundle +create|notes( +--ref[= ][^ ]+)? +(add|append|copy|edit|merge|remove|prune)|reflog +(expire|delete)|sparse-checkout +(init|set|add|reapply|disable)|bisect +(start|bad|good|new|old|skip|reset|replay|run)|replace +([^-;&| ][^ ;&|]*|-[dgef]|--(delete|edit|graft|force|convert-graft-file)))( |\$)"
   -e "${gitopt}archive( +[^;&|]*)? +(-o[^ ;&|]*|--output)( |=|\$)"
   -e "${gitopt}hash-object( +[^;&|]*)? +-w( |\$)"
   ```
2. In the `${gitopt}branch( +[^;&|]*)? +(-[dDmMcC]` rule, add `-[fu]`, `--force`, `--unset-upstream` and `--edit-description`.
3. New block for format-patch, which writes files unless it runs with `--stdout`:
   Per command part: `printf '%s\n' "$cmd" | tr ';&|' '\n\n\n' | grep -E "${gitopt}format-patch( |\$)" | grep -Ev ' --stdout( |$)' | grep -q . && deny=1`
4. New block for creating a branch with `git branch NAME`. It denies when a bare word follows `branch` and no list-mode option is present:
   ```
   brnew="${gitopt}branch( +-[^ ;&|]+)* +[^- ;&|<>][^ ;&|<>]*( |\$)"
   brlist="${gitopt}branch( +[^;&|]*)? +(-a|-r|-l|-v|-vv|--all|--remotes|--list|--verbose|--contains|--no-contains|--merged|--no-merged|--points-at|--format|--sort)( |=|\$)"
   ```
   Then, per command part: `printf '%s\n' "$cmd" | tr ';&|' '\n\n\n' | grep -E "$brnew" | grep -Ev "$brlist" | grep -q . && deny=1`.

**Tested with grep.** Denied: `git branch feature`, `git branch -f x HEAD`, `git branch -u origin/x`, `git update-index --refresh`, `git bundle create b HEAD`, `git notes add -m x`, `git reflog expire --all`, `git sparse-checkout set a`, `git bisect start`, `git replace a b`, `git replace -d a`, `git archive -o x.zip HEAD`, `git archive --output=x.zip HEAD`, `git hash-object -w f`. Allowed: `git branch`, `-a`, `-a --contains abc1234`, `--show-current`, `-vv`, `--list 'feat*'`, `--merged main`, `2>/dev/null`, `| grep x`, `git show-branch a b`, `git bundle verify b`, `git notes list`, `git notes show HEAD`, `git reflog`, `git sparse-checkout list`, `git bisect log`, `git replace`, `git replace -l`, `git archive HEAD`, `git hash-object f`.

**Tests to add:** `guard_expect 2` for each denied example above, plus `git format-patch -1` and `git format-patch -o out -1`. `guard_expect 0` for `git branch`, `git branch -vv`, `git branch --merged main`, `git reflog`, `git notes list`, `git bisect log`, `git sparse-checkout list`, `git hash-object f`, `git archive HEAD`, `git format-patch --stdout -1`. The existing `git branch -a --contains abc1234` and `git branch --show-current` cases stay. Also add `guard_expect 2 'git branch evil; git branch -a'` and `guard_expect 2 'git format-patch -1 && echo --stdout'`.

**Verify:** Q, then G.
**Guard:** `grep -qF 'sparse-checkout +(init' hooks/audit-guard.sh`
**Commit:** `improve(Security): audit guard covers git branch NAME, archive -o, format-patch, bundle, notes, update-index, replace, reflog expire, hash-object -w, sparse-checkout and bisect`

### T6 IC-180: guard the PowerShell tool (Security), depends on T5
**Files:** hooks/hooks.json, hooks/audit-guard.sh, evals/checks/guard.sh, README.md

**Logic.**
1. Set the hooks.json matcher to `Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit`.
2. The file-branch `if` line (the one starting `if [ -n "$tool" ]`) becomes `if [ -n "$tool" ] && [ "$tool" != Bash ] && [ "$tool" != PowerShell ]; then`. Without this, every PowerShell call falls into the file branch and is blocked.
3. Next to the exact `rm -f` allows, allow `Remove-Item -Force docs/improvement/.audit-active`, plus the same command with `'$marker'`, when `$tool = PowerShell`.
4. After `deny=0`, add:
   ```
   psc='(^|[;&|({])[[:space:]]*(&[[:space:]]*)?(Set-Content|Add-Content|Out-File|Tee-Object|New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content|Clear-Item|Set-Item|Set-ItemProperty|New-ItemProperty|Remove-ItemProperty|Export-[A-Za-z]+|Expand-Archive|Compress-Archive|Invoke-WebRequest|Invoke-RestMethod|Invoke-Expression|Invoke-Item|Invoke-Command|Start-Process|Start-BitsTransfer|Install-Module|Install-Package|Install-Script|ni|ri|rni|mi|move|cpi|copy|cp|mv|rm|del|erase|rd|rmdir|ren|md|mkdir|iex|iwr|irm|icm|saps|start|sc|ac|ii|tee|cmd|powershell|pwsh)(\.exe)?([[:space:]]|$)'
   psn='\[(System\.)?IO\.[A-Za-z]+\]::|StreamWriter|FileStream|WebClient'
   ```
   `if [ "$tool" = PowerShell ] && printf '%s\n' "$cmd" | grep -Eiq -e "$psc" -e "$psn"; then deny=1; fi`
   The shared rules still run afterwards (git, npm, `>`).
5. In both redirect-strip seds (the `rest=` and `rest2=` lines), use `($nul)` with `nul='/dev/null|&[0-9-]+'`. When `[ "$tool" = PowerShell ]`, append `|\$null` to `nul` first, so `$null` is stripped only for PowerShell.
6. In the block message, for PowerShell the recovery command is `Remove-Item -Force '$marker'`. Bash keeps `rm -f '$marker'`, so the test after the line `rm -f "$root/guard/docs/improvement/.guard.stale"` that follows the stale-marker comment is unchanged.
7. README Safety paragraph: add one sentence. PowerShell commands are checked against a smaller denylist (file and web cmdlets, `cmd`/`pwsh`, .NET file calls, redirects, plus the shared git and package rules), which is weaker than the Bash rules.

**Tested with grep.** Denied: `Set-Content f x`, `Get-Content a | Out-File b`, `ni x`, `[IO.File]::WriteAllText("f","x")`, `cmd /c del x`, `& { ni f }`, `$(Set-Content f x)`. Allowed: `Get-ChildItem -Recurse | Select-String touch`, `Get-Content README.md -TotalCount 20`, `Select-String -Path *.md -Pattern rm`, `Test-Path x`, `Get-ChildItem | Where-Object { $_.Length -gt 5 }`.

**Tests.** Add a helper next to `guard_expect`:
`guard_tool_expect() { printf '%s' "{\"tool_name\":\"$2\",\"tool_input\":{\"command\":\"$3\"}}" | CLAUDE_PROJECT_DIR="$root/guard" PATH="${GUARD_PATH:-$PATH}" "${GUARD_SH:-sh}" hooks/audit-guard.sh >/dev/null 2>&1; rc=$?; [ "$rc" -eq "$1" ] || { guard_ok=1; echo "  guard: expected exit $1 for: $2 $3"; }; }`
- Exit 2 for PowerShell: `Set-Content f x`, `Get-Content a | Out-File b`, `Remove-Item -Recurse src`, `[IO.File]::WriteAllText(\"f\",\"x\")`, `iwr https://example.com -OutFile f`, `cmd /c del x`, `git push`, `git commit -m x`, `echo x > out.txt`.
- Exit 0 for PowerShell: `Get-ChildItem -Recurse`, `Get-Content README.md -TotalCount 20`, `Select-String -Path *.md -Pattern rm`, `git status`, `git log --oneline -5`, `git log 2>$null`, `Test-Path x`, `Remove-Item -Force docs/improvement/.audit-active`. That last one goes last in the block, because it is the exact marker removal; re-create the marker with `: >` afterwards.
- In `guard_cases_nonode`, add `guard_tool_expect 2 PowerShell 'Set-Content f x'` and `guard_tool_expect 0 PowerShell 'Get-ChildItem'`.
- Bash tool: `guard_expect 2 'null=f; echo hi >$null'`, because `$null` is stripped only for PowerShell. Keep the PowerShell `$null` allow test (`git log 2>$null`).
- The `grep -q 'Write' hooks/hooks.json` line becomes `grep -q 'Write' hooks/hooks.json && grep -q 'NotebookEdit' hooks/hooks.json && grep -q 'PowerShell' hooks/hooks.json || guard_ok=1`.

**Verify:** Q with a PowerShell tool_name, then G.
**Guard:** `grep -qF 'Bash|PowerShell|' hooks/hooks.json`
**Commit:** `improve(Security): audit guard hooks the PowerShell tool with a minimal mutating-cmdlet denylist`

### T7 IC-135: log fail-open events (Observability & ops), depends on T6
**Files:** hooks/audit-guard.sh, evals/checks/guard.sh, skills/improvement-cycle/SKILL.md, skills/improvement-cycle/templates/cycle-report.md, README.md

**Logic.** Log only the reason class, never the command. All classes start with `open-`.
- In the stale block, inside the once-per-marker `if` (next to the sentinel `touch`), add `guard_log open-stale`.
- In the branch that handles unparseable input, add `guard_log open-unparsed; logged_open=1`.
- The line starting `if [ -z "$cmd" ]; then cmd=$input` becomes `if [ -z "$cmd" ]; then cmd=$input; [ -n "${logged_open:-}" ] || guard_log open-raw; fi`.
- In SKILL.md, the sentence about counting `.guard.log` for `guard_blocks=`: replace "Count the lines of `<state>/.guard.log` for `guard_blocks=`" with "Count the lines of `<state>/.guard.log` whose reason does not start with `open-` for `guard_blocks=` and the `open-` lines for `guard_open=`". Edit in place, adding no lines.
- In templates/cycle-report.md, the Metrics line: append ` guard_open=<N>` to the Metrics line.
- In the README section that describes `.guard.log`: say the log has one line per guard denial or fail-open event.
- IC-135 is recorded as `partial` (or a follow-up item is created for the remainder), not `done`.

**Tests**, added to guard.sh:
- Insert `rm -f "$root/guard/docs/improvement/.guard.log"` after the line `rm -f "$root/guard/docs/improvement/.guard.stale"` that follows the stale-marker comment. After the `[ "$stale_n" = 1 ]` line, assert `[ "$(grep -c ' open-stale$' "$root/guard/docs/improvement/.guard.log")" = 1 ]`, otherwise set `guard_ok=1` with a message.
- With an active marker and `.guard.log` removed, send `printf 'not json'` to the hook and expect exit 0 and an ` open-unparsed$` line. Then send `{"tool_name":"Bash","tool_input":{}}` and expect exit 0 and an ` open-raw$` line. Then `rm -f` the log.
- The existing exactly-one-line and allowed-git-status checks (the ones that count the log lines and allow `git status`) must still pass unchanged.

**Verify:** G.
**Guard:** `grep -qF 'guard_log open-stale' hooks/audit-guard.sh`
**Commit:** `improve(Observability & ops): audit guard logs fail-open events by reason class`

### T8 IC-142: validate --project (UX & accessibility)
**Files:** install.sh, evals/checks/installer.sh

**Logic.** Initialise `seen_project=0` and `seen_user=0`. Errors go to stderr, then `usage` (exit 2).
- `--project`:
  - When fewer than 2 arguments remain, keep the existing `usage` call.
  - If `seen_project=1`: `error: --project given more than once`.
  - If `case "$2" in "")`: `error: --project needs a folder, got an empty value`.
  - If `-*)`: `error: --project needs a folder, got the flag '$2'`.
  - Otherwise set `seen_project=1`.
- `--user` sets `seen_user=1`.
- After the loop:
  - When both flags were seen: `error: --user and --project cannot be combined`.
  - When `seen_project=1` and `[ ! -d "$project" ]`: `error: --project folder does not exist: $project`.
- Update README line 31 only if it promises auto-creation (it does not today). Exit 1 stays for refusals.

**Test** (one new check, `installer-project-validation`). Run `mkdir -p "$root/pv"` first. A helper `pv` runs `HOME="$root/pvhome" sh install.sh codex "$@" >"$root/pv.out" 2>&1` and expects rc 2. Also grep `$root/pv.out` for each expected error text ("more than once", "cannot be combined", "does not exist", "empty value") instead of relying on the exit code alone. Cases:
- `--project ""`
- `--project --dry-run`, then `grep -qF -- "'--dry-run'" "$root/pv.out"`
- `--project "$root/pv" --project "$root/pv"`
- `--project "$root/pv" --user`
- `--user --project "$root/pv"`
- `--project "$root/pv/missing"`

Afterwards assert that `$root/pv/.agents`, `$root/pvhome/.agents` and `./--dry-run` do not exist.

**Verify:** I. Every `installer-*` line must PASS.
**Guard:** `grep -qF 'cannot be combined' install.sh`
**Commit:** `improve(UX & accessibility): install.sh validates --project and rejects --user with --project`

### T9 IC-187: changelog newest first (UX & accessibility)
**Files:** README.md, evals/checks/manifest.sh

**Logic.** Reorder the changelog to 2.8.4, 2.8.3, 2.8.2. Then add after the changelog-version check:

```sh
cl_versions=$(awk '/^## Changelog/{f=1;next} /^## /{f=0} f&&/^- [0-9]+\.[0-9]+\.[0-9]+:/{v=$2;sub(/:$/,"",v);print v}' "$README")
cl_first=$(printf '%s\n' "$cl_versions" | head -n 1)
cl_sorted=$(printf '%s\n' "$cl_versions" | sort -t. -k1,1nr -k2,2nr -k3,3nr)
check "changelog-order" "$([ -n "$cl_versions" ] && [ "$cl_first" = "$version" ] && [ "$cl_versions" = "$cl_sorted" ]; echo $?)" "README changelog must start with the README version ($version, found '$cl_first') and list versions newest first"
```

**Verify:** M shows `PASS changelog-order`. Run it once before the reorder too, to confirm it fails.
**Guard:** `grep -qF 'changelog-order' evals/checks/manifest.sh`
**Commit:** `improve(UX & accessibility): README changelog is newest first and check-skill enforces the order`

### T10 IC-188: README Usage completeness (UX & accessibility)
**Files:** README.md

**Logic.** Add two bullets after the Status bullet (line 72). Match the wording to SKILL.md:35 and :157, read as data.
- `- Item detail: "show IC-nnn" (for example "show IC-042") shows one backlog item and its evidence without running an audit`
- `- Scheduled audit: at the end of a cycle the skill offers to schedule a recurring audit-only cycle (for example weekly); scheduled runs never ask a goal question`

**Verify:** `grep -nF 'show IC-' README.md` and `grep -nF 'recurring audit-only' README.md`.
**Guard:** `grep -qF 'recurring audit-only' README.md`
**Commit:** `improve(UX & accessibility): README Usage lists the show IC-nnn view and the scheduled audit-only offer`

### T11 Release 2.8.5
**Files:** .claude-plugin/plugin.json, README.md

**Logic.**
- Set `"version": "2.8.5"` and `Version: 2.8.5 (plugin)`.
- Add a new first changelog line: `- 2.8.5: the audit guard ignores apostrophes inside double quotes, sees commands behind VAR=value and option-taking wrappers (nice, timeout, setsid, stdbuf, ionice), blocks more writers (ed, ex, shred, split, scp, ssh, sponge, rename, openssl -out), git -c keys that run programs and more git subcommands (branch NAME, archive -o, format-patch, bundle create, notes, update-index, replace, reflog expire, hash-object -w, sparse-checkout, bisect), hooks the PowerShell tool with a minimal denylist and logs fail-open events; install.sh validates --project; the README changelog is newest first and Usage lists show IC-nnn and the scheduled audit offer`

**Verify:** `sh evals/check-skill.sh 2>&1 | tail -n 5` prints `CHECK: PASS` with 82 checks.
**Commit:** `chore: release 2.8.5`

Earlier tasks shift line numbers, so executors locate every anchor by its text, not by a line number.

## Acceptance tests
1. Full check-skill passes with `CHECK: PASS`, and the existing guard and installer cases are unchanged.
2. `sh -n hooks/audit-guard.sh install.sh` is clean. CI shellcheck `-S warning` passes on ubuntu, macOS and Windows. SC2016 for `$` inside single quotes is info-level only.
3. Every Q example above returns the stated exit code on Git Bash. CI covers GNU sed, and BSD sed through the macOS leg for the T1 `:a`/`ta` loop.
4. `.guard.log` never contains command text, and allowed parsed calls never write to it.
5. SKILL.md stays at or under 500 lines. Today it has 196, and T7 edits one line in place.

## Risks (false positives that could break audits)
- **T2:** wrapper options with an argument are recognised only for `-n -u -g -s -k -c -C`. `xargs -t grep touch` stays allowed, but an unusual pattern such as `time -p ls touch`-style is denied. Probes like `ssh -V` and `env -i ls` change only when followed by a listed command.
- **T3:** `ssh` at command position is denied even for `ssh -V`. `ed` and `ex` are short names, mitigated by the command-position-only match.
- **T4:** `git -c core.pager=more`, or an editor set to `true`, is denied. The skill's evidence commands should use `git --no-pager`. A `-c` key starting `include` or `pager.` (for example `pager.d`) is denied too; `-C <dir>` arguments are stripped before the match, so `git -C pager.d status` stays allowed.
- **T5:** `git branch -v NAME` and `git branch --format X NAME` (with a space) are allowed (a gap, not a false positive). `git branch > /dev/null` with a space before `/dev/null` is denied. Denying all of `format-patch` without `--stdout` changes behaviour for audits that used it to preview (unlikely).
- **T6:** PowerShell aliases match case-insensitively at command position, so a cmdlet named like `start`/`sc` inside a scriptblock `{ start ... }` is denied. The real tool_name may differ from `PowerShell` (confidence 2 in the backlog); if it differs, the matcher simply never fires. The PowerShell denylist is weaker than the Bash rules, and the README says so.
- **T7:** if any consumer counts `.guard.log` lines as denials, the new open-* lines inflate it. The SKILL.md:155 change covers the skill itself.
- **T8:** `--project` now requires an existing folder. Scripts relying on auto-creation break, and `--remove` against a missing folder now exits 2.

## Assumptions
- The Claude Code tool is named `PowerShell` and its input is `tool_input.command`.
- No eval asserts the total check count, the Metrics line format or the README Usage wording. The planner grepped evals/checks for Metrics and guard_blocks and found nothing.
- The M recipe gives manifest.sh every variable it needs. If it errors on an unset variable, run the full check instead.
- `show IC-nnn` shows a single item with its evidence (based on the 2.6.0 changelog). T10 must confirm against SKILL.md:35.
- No other harness file needs a matcher change. `references/harnesses.md` is left alone.
