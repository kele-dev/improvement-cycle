# shellcheck shell=sh disable=SC2154
# Checks for install.sh: dry-run, copies, user install, failure rollback and remove.

# Installer checks (all temp dirs live under shared $root from check-skill.sh)
mkdir -p "$root/dry"
dry_lines=$(sh install.sh all --project "$root/dry" --dry-run 2>/dev/null | grep -c ' -> ')
expected_lines=$harness_count
if [ "$expected_lines" -gt 0 ] && [ "$dry_lines" -eq "$expected_lines" ]; then
	pass "installer-dry-run"
else
	fail "installer-dry-run" "dry-run printed $dry_lines lines with ' -> ' (expected $expected_lines)"
fi

# A normal install prints one 'installed ' line per target (codex = one target)
mkdir -p "$root/inst"
inst_lines=$(sh install.sh codex --project "$root/inst" 2>/dev/null | grep -c '^installed ')
if [ "$inst_lines" -eq 1 ]; then
	pass "installer-prints-installed"
else
	fail "installer-prints-installed" "normal install printed $inst_lines 'installed ' lines (expected 1)"
fi

# --dry-run reports the would-be install, exits 0 and creates nothing
mkdir -p "$root/dryrun"
dryrun_ok=0
dry_out=$(sh install.sh codex --project "$root/dryrun" --dry-run 2>/dev/null) || dryrun_ok=1
printf '%s\n' "$dry_out" | grep -q 'dry run: would install' || dryrun_ok=1
[ ! -e "$root/dryrun/.agents/skills/improvement-cycle" ] || dryrun_ok=1
check "installer-dry-run-writes-nothing" "$dryrun_ok" "--dry-run did not print 'dry run: would install', exit 0, or created the target"

# --dry-run against a foreign folder is refused (exit 1) and leaves it intact
mkdir -p "$root/dryforeign/.agents/skills/improvement-cycle"
printf 'name: other\n' > "$root/dryforeign/.agents/skills/improvement-cycle/SKILL.md"
dryf_rc=0
sh install.sh codex --project "$root/dryforeign" --dry-run >/dev/null 2>&1 || dryf_rc=$?
dryf_ok=0
[ "$dryf_rc" -eq 1 ] || dryf_ok=1
grep -q '^name: other$' "$root/dryforeign/.agents/skills/improvement-cycle/SKILL.md" || dryf_ok=1
check "installer-dry-run-refuses-foreign" "$dryf_ok" "--dry-run over a foreign folder was not refused with exit 1 or the file changed"

copy="$root/with space"
mkdir -p "$copy"
copy_ok=0
sh install.sh all --project "$copy" >/dev/null 2>&1 || copy_ok=1
for d in .agents .claude .kiro .cline; do
	[ -f "$copy/$d/skills/improvement-cycle/SKILL.md" ] || copy_ok=1
done
sh install.sh all --project "$copy" >/dev/null 2>&1 || copy_ok=1
[ ! -e "$copy/.agents/skills/improvement-cycle/improvement-cycle" ] || copy_ok=1
check "installer-copy" "$copy_ok" "install all failed, SKILL.md missing, or nested improvement-cycle folder created"

foreign="$root/foreign"
mkdir -p "$foreign/.agents/skills/improvement-cycle"
printf 'name: other\n' > "$foreign/.agents/skills/improvement-cycle/SKILL.md"
refuse_rc=0
sh install.sh codex --project "$foreign" >/dev/null 2>&1 || refuse_rc=$?
refuse_ok=0
[ "$refuse_rc" -eq 1 ] || refuse_ok=1
grep -q '^name: other$' "$foreign/.agents/skills/improvement-cycle/SKILL.md" || refuse_ok=1
check "installer-refuses-foreign" "$refuse_ok" "install over a foreign folder was not refused or the file changed"

crlf_ok=0
mkdir -p "$root/crlf/.agents/skills/improvement-cycle"
printf 'name: improvement-cycle\r\n' > "$root/crlf/.agents/skills/improvement-cycle/SKILL.md"
sh install.sh codex --project "$root/crlf" >/dev/null 2>&1 || crlf_ok=1
cmp -s "$root/crlf/.agents/skills/improvement-cycle/SKILL.md" "$SKILL" || crlf_ok=1
check "installer-crlf" "$crlf_ok" "install over a CRLF SKILL.md failed or the installed SKILL.md differs from the source"

# --user installs under HOME (temp HOME so the real one is untouched)
user_ok=0
mkdir -p "$root/home"
HOME="$root/home" sh install.sh claude --user >/dev/null 2>&1 || user_ok=1
[ -f "$root/home/.claude/skills/improvement-cycle/SKILL.md" ] || user_ok=1
check "installer-user" "$user_ok" "install --user did not create \$HOME/.claude/skills/improvement-cycle/SKILL.md"

# An unknown harness is a usage error (exit 2) and writes nothing
bad_rc=0
sh install.sh nosuchharness --project "$root/bad" >/dev/null 2>&1 || bad_rc=$?
if [ "$bad_rc" -eq 2 ] && [ ! -e "$root/bad" ]; then
	pass "installer-unknown-harness"
else
	fail "installer-unknown-harness" "unknown harness exited $bad_rc or created files (expected exit 2, nothing written)"
fi

# A failed replace restores the old install and leaves no .new/.old debris
fail_ok=0
mkdir -p "$root/failmv/bin" "$root/failmv/proj"
sh install.sh codex --project "$root/failmv/proj" >/dev/null 2>&1 || fail_ok=1
echo marker > "$root/failmv/proj/.agents/skills/improvement-cycle/MARKER"
real_mv=$(command -v mv)
# fake mv: fails once when moving into the final install path, otherwise delegates
cat > "$root/failmv/bin/mv" <<EOF
#!/bin/sh
case "\$2" in
  *improvement-cycle) if [ ! -e "$root/failmv/flag" ]; then : > "$root/failmv/flag"; exit 1; fi ;;
esac
exec "$real_mv" "\$@"
EOF
chmod +x "$root/failmv/bin/mv"
fail_rc=0
fm_err=$(PATH="$root/failmv/bin:$PATH" sh install.sh codex --project "$root/failmv/proj" 2>&1 >/dev/null) || fail_rc=$?
case $fm_err in *"; previous install restored"*) ;; *) fail_ok=1 ;; esac
[ "$fail_rc" -ne 0 ] || fail_ok=1
[ -f "$root/failmv/proj/.agents/skills/improvement-cycle/MARKER" ] || fail_ok=1
if find "$root/failmv/proj/.agents/skills" -mindepth 1 -maxdepth 1 \( -name '*.new.*' -o -name '*.old.*' \) 2>/dev/null | grep -q .; then fail_ok=1; fi
check "installer-failed-replace" "$fail_ok" "failed replace did not exit non-zero, restore the old install, or clean .new/.old debris"

# If the in-place rollback mv also fails, the exit cleanup still restores the old install
fr_ok=0
mkdir -p "$root/failrb/bin" "$root/failrb/proj"
sh install.sh codex --project "$root/failrb/proj" >/dev/null 2>&1 || fr_ok=1
echo marker > "$root/failrb/proj/.agents/skills/improvement-cycle/MARKER"
# fake mv: the first two moves into the final install path fail (replace, then rollback); later ones delegate
cat > "$root/failrb/bin/mv" <<EOF
#!/bin/sh
case "\$2" in
  *improvement-cycle)
    if [ ! -e "$root/failrb/f1" ]; then : > "$root/failrb/f1"; exit 1; fi
    if [ ! -e "$root/failrb/f2" ]; then : > "$root/failrb/f2"; exit 1; fi ;;
esac
exec "$real_mv" "\$@"
EOF
chmod +x "$root/failrb/bin/mv"
fr_rc=0
fr_err=$(PATH="$root/failrb/bin:$PATH" sh install.sh codex --project "$root/failrb/proj" 2>&1 >/dev/null) || fr_rc=$?
case $fr_err in *"moving the previous install back failed"*"previous install restored: "*) ;; *) fr_ok=1 ;; esac
[ "$fr_rc" -ne 0 ] || fr_ok=1
[ -f "$root/failrb/proj/.agents/skills/improvement-cycle/MARKER" ] || fr_ok=1
if find "$root/failrb/proj/.agents/skills" -mindepth 1 -maxdepth 1 \( -name '*.new.*' -o -name '*.old.*' \) 2>/dev/null | grep -q .; then fr_ok=1; fi
check "installer-restore-on-exit" "$fr_ok" "old install was stranded when both the replace and the in-place rollback failed"

# Multi-target failure reports which targets succeeded, which failed, and which remain (IC-231)
mf_ok=0
mkdir -p "$root/multifail/bin" "$root/multifail/proj"
cat > "$root/multifail/bin/mv" <<EOF
#!/bin/sh
case "\$2" in
  */.agents/skills/improvement-cycle) exit 1 ;;
esac
exec "$real_mv" "\$@"
EOF
chmod +x "$root/multifail/bin/mv"
mf_rc=0
mf_err=$(PATH="$root/multifail/bin:$PATH" sh install.sh all --project "$root/multifail/proj" 2>&1 >/dev/null) || mf_rc=$?
[ "$mf_rc" -ne 0 ] || mf_ok=1
[ -f "$root/multifail/proj/.claude/skills/improvement-cycle/SKILL.md" ] || mf_ok=1
case $mf_err in *"summary: installed: "*"/.claude/skills/improvement-cycle; failed: "*"/.agents/skills/improvement-cycle; remaining: "*"/.kiro/skills/improvement-cycle"*) ;; *) mf_ok=1 ;; esac
check "installer-multi-target-summary" "$mf_ok" "multi-target failure did not summarize installed, failed, and remaining targets"

# --remove deletes only our install, requires confirmation or --yes, honours --dry-run, and refuses a foreign folder (IC-141)
rm_ok=0
mkdir -p "$root/rm"
sh install.sh codex --project "$root/rm" >/dev/null 2>&1 || rm_ok=1
sh install.sh codex --project "$root/rm" --remove --dry-run >/dev/null 2>&1 || rm_ok=1
[ -f "$root/rm/.agents/skills/improvement-cycle/SKILL.md" ] || rm_ok=1
rm_no_rc=0
printf 'n\n' | sh install.sh codex --project "$root/rm" --remove >/dev/null 2>&1 || rm_no_rc=$?
[ "$rm_no_rc" -eq 1 ] && [ -f "$root/rm/.agents/skills/improvement-cycle/SKILL.md" ] || rm_ok=1
rm_eof_rc=0
sh install.sh codex --project "$root/rm" --remove </dev/null >/dev/null 2>&1 || rm_eof_rc=$?
[ "$rm_eof_rc" -eq 1 ] && [ -f "$root/rm/.agents/skills/improvement-cycle/SKILL.md" ] || rm_ok=1
sh install.sh codex --project "$root/rm" --remove --yes >/dev/null 2>&1 || rm_ok=1
[ ! -e "$root/rm/.agents/skills/improvement-cycle" ] || rm_ok=1
[ -d "$root/rm/.agents/skills" ] || rm_ok=1
sh install.sh codex --project "$root/rm" --remove >/dev/null 2>&1 || rm_ok=1
mkdir -p "$root/rmy"
sh install.sh codex --project "$root/rmy" >/dev/null 2>&1 || rm_ok=1
printf 'y\n' | sh install.sh codex --project "$root/rmy" --remove >/dev/null 2>&1 || rm_ok=1
[ ! -e "$root/rmy/.agents/skills/improvement-cycle" ] || rm_ok=1
rmf_rc=0
sh install.sh codex --project "$foreign" --remove >/dev/null 2>&1 || rmf_rc=$?
[ "$rmf_rc" -eq 1 ] || rm_ok=1
grep -q '^name: other$' "$foreign/.agents/skills/improvement-cycle/SKILL.md" || rm_ok=1
mkdir -p "$root/homerm"
HOME="$root/homerm" sh install.sh claude --user >/dev/null 2>&1 || rm_ok=1
HOME="$root/homerm" sh install.sh claude --user --remove --yes >/dev/null 2>&1 || rm_ok=1
[ ! -e "$root/homerm/.claude/skills/improvement-cycle" ] || rm_ok=1
check "installer-remove" "$rm_ok" "--remove failed to confirm, delete our install, honour --dry-run, or refuse a foreign folder"

# --project must name an existing folder; bad or conflicting flags exit 2 with the error text and write nothing
mkdir -p "$root/pv"
pv_ok=0
pv() {
  pv_want=$1; shift
  pv_rc=0
  HOME="$root/pvhome" sh install.sh codex "$@" >"$root/pv.out" 2>&1 || pv_rc=$?
  [ "$pv_rc" -eq 2 ] || pv_ok=1
  grep -qF -- "$pv_want" "$root/pv.out" || pv_ok=1
}
pv "empty value" --project ""
pv "'--dry-run'" --project --dry-run
pv "more than once" --project "$root/pv" --project "$root/pv"
pv "cannot be combined" --project "$root/pv" --user
pv "cannot be combined" --user --project "$root/pv"
pv "does not exist" --project "$root/pv/missing"
[ ! -e "$root/pv/.agents" ] || pv_ok=1
[ ! -e "$root/pvhome/.agents" ] || pv_ok=1
[ ! -e ./--dry-run ] || pv_ok=1
check "installer-project-validation" "$pv_ok" "--project validation: wrong exit code, missing error text, or something was written"
pq_ok=0
sh scripts/check-prereqs.sh >/dev/null 2>&1 || pq_ok=1
mkdir -p "$root/prereq/bin"
printf '#!/bin/sh\necho v16.20.0\n' > "$root/prereq/bin/node"; chmod +x "$root/prereq/bin/node"
pq_out=$(PATH="$root/prereq/bin:$PATH" sh scripts/check-prereqs.sh 2>&1) && pq_ok=1
case $pq_out in *"missing: node 18+ (found v16.20.0)"*) ;; *) pq_ok=1 ;; esac
check "prereq-check" "$pq_ok" "scripts/check-prereqs.sh failed on a complete setup or did not name an old node"

# --help, --status, --with-cyclegoal, and --remove --dry-run on absent target (IC-131, IC-159, IC-205)
ext_ok=0
sh install.sh --help >/dev/null 2>&1 || ext_ok=1
mkdir -p "$root/ext"
sh install.sh codex --project "$root/ext" --status 2>/dev/null | grep -q 'not installed' || ext_ok=1
sh install.sh codex --project "$root/ext" --remove --dry-run 2>/dev/null | grep -q 'not installed' || ext_ok=1
sh install.sh codex --project "$root/ext" --with-cyclegoal >/dev/null 2>&1 || ext_ok=1
[ -f "$root/ext/.agents/skills/cyclegoal/SKILL.md" ] || ext_ok=1
sh install.sh codex --project "$root/ext" --status 2>/dev/null | grep -q 'installed (+cyclegoal)' || ext_ok=1
sh install.sh codex --project "$root/ext" --remove --yes --with-cyclegoal >/dev/null 2>&1 || ext_ok=1
[ ! -e "$root/ext/.agents/skills/cyclegoal" ] || ext_ok=1
check "installer-status-help-cyclegoal" "$ext_ok" "install.sh --help, --status, --with-cyclegoal, or absent --remove --dry-run failed"

# auto-detect and --update mode (isolated temp HOME and minimal PATH so real machine harnesses are not read)
auto_ok=0
mkdir -p "$root/autohome/.codex" "$root/autohome/.gemini/antigravity" "$root/autohome/.omp"
auto_out=$(HOME="$root/autohome" PATH="/usr/bin:/bin" sh install.sh auto --user --dry-run 2>/dev/null) || auto_ok=1
printf '%s\n' "$auto_out" | grep -q 'detected harnesses:.*codex' || auto_ok=1
printf '%s\n' "$auto_out" | grep -q 'detected harnesses:.*antigravity' || auto_ok=1
printf '%s\n' "$auto_out" | grep -q 'detected harnesses:.*omp' || auto_ok=1
printf '%s\n' "$auto_out" | grep -q 'kiro' && auto_ok=1
# --update skips uninstalled harnesses and updates only existing installs (plus sibling cyclegoal)
mkdir -p "$root/upd"
sh install.sh codex --project "$root/upd" --with-cyclegoal >/dev/null 2>&1 || auto_ok=1
upd_out=$(sh install.sh all --project "$root/upd" --update 2>/dev/null) || auto_ok=1
printf '%s\n' "$upd_out" | grep -q 'skipped (not installed):' || auto_ok=1
[ "$(printf '%s\n' "$upd_out" | grep -c '^installed ')" -eq 2 ] || auto_ok=1
[ ! -e "$root/upd/.claude/skills/improvement-cycle" ] || auto_ok=1
[ ! -e "$root/upd/.kiro/skills/improvement-cycle" ] || auto_ok=1
check "installer-auto-and-update" "$auto_ok" "install.sh auto detection or --update filtering failed"

# --link mode: dry-run writes nothing, link creates target (symlink on POSIX), --remove never deletes repo source, --remove --link exits 2
lnk_ok=0
mkdir -p "$root/lnk"
lnk_dry=$(sh install.sh codex --project "$root/lnk" --link --dry-run --with-cyclegoal 2>/dev/null) || lnk_ok=1
printf '%s\n' "$lnk_dry" | grep -q 'dry run: would link ' || lnk_ok=1
[ ! -e "$root/lnk/.agents/skills/improvement-cycle" ] || lnk_ok=1
lnk_bad_rc=0
sh install.sh codex --project "$root/lnk" --remove --link >/dev/null 2>&1 || lnk_bad_rc=$?
[ "$lnk_bad_rc" -eq 2 ] || lnk_ok=1
lnk_out=$(sh install.sh codex --project "$root/lnk" --link --with-cyclegoal 2>/dev/null) || lnk_ok=1
[ "$(printf '%s\n' "$lnk_out" | grep -c '^linked ')" -eq 2 ] || lnk_ok=1
[ -f "$root/lnk/.agents/skills/improvement-cycle/SKILL.md" ] || lnk_ok=1
[ -f "$root/lnk/.agents/skills/cyclegoal/SKILL.md" ] || lnk_ok=1
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) ;;
  *) [ -L "$root/lnk/.agents/skills/improvement-cycle" ] || lnk_ok=1 ;;
esac
if [ -L "$root/lnk/.agents/skills/improvement-cycle" ]; then
  sh install.sh codex --project "$root/lnk" --status 2>/dev/null | grep -q 'linked (+cyclegoal)' || lnk_ok=1
fi
sh install.sh codex --project "$root/lnk" --remove --yes --with-cyclegoal >/dev/null 2>&1 || lnk_ok=1
[ ! -e "$root/lnk/.agents/skills/improvement-cycle" ] && [ ! -L "$root/lnk/.agents/skills/improvement-cycle" ] || lnk_ok=1
[ ! -e "$root/lnk/.agents/skills/cyclegoal" ] && [ ! -L "$root/lnk/.agents/skills/cyclegoal" ] || lnk_ok=1
[ -f "$SKILL" ] && [ -f "skills/cyclegoal/SKILL.md" ] || lnk_ok=1
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) ;;
  *)
    ln -s "$root/missing-target" "$root/lnk/.agents/skills/improvement-cycle"
    brk_out=$(sh install.sh codex --project "$root/lnk" --status 2>/dev/null) || lnk_ok=1
    printf '%s\n' "$brk_out" | grep -q 'broken link' || lnk_ok=1
    printf '%s\n' "$brk_out" | grep -q 'foreign' && lnk_ok=1
    rm -f "$root/lnk/.agents/skills/improvement-cycle"
    ;;
esac
check "installer-link" "$lnk_ok" "install.sh --link dry-run, link, status, broken-link detection, conflict check, or safe --remove failed"
