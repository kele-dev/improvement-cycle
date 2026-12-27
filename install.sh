#!/bin/sh
# Install the improvement-cycle skill into agent harness skill folders.
# Usage: sh install.sh <harness|all|auto> [--project DIR | --user] [--update] [--link] [--dry-run] [--remove] [--yes] [--status] [--with-cyclegoal] [--help]
set -eu

here=$(cd "$(dirname "$0")" && pwd)
src="$here/skills/improvement-cycle"
cg_src="$here/skills/cyclegoal"
all_harnesses="claude codex gemini cursor copilot opencode antigravity kiro cline amp omp"

usage() {
  code=${1:-2}
  msg="usage: sh install.sh <$(printf '%s' "$all_harnesses" | tr ' ' '|')|all|auto> [--project DIR | --user] [--update] [--link] [--dry-run] [--remove] [--yes] [--status] [--with-cyclegoal] [--help]
  auto              detect harnesses installed on this machine (checks config dirs and PATH)
  default scope: --project . (current directory)
  --update          update only already-installed skill folders (auto-includes cyclegoal if present)
  --link            symlink skill folders directly to this repo (git pull updates all)
  --yes, -y         confirm --remove without prompting
  --status          list harness folders and install/link status without writing
  --with-cyclegoal  also install/update/link/remove the cyclegoal helper skill"
  if [ "$code" -eq 0 ]; then printf '%s\n' "$msg"; else printf '%s\n' "$msg" >&2; fi
  exit "$code"
}

[ $# -ge 1 ] || usage 2
case "${1-}" in
  -h|--help) usage 0 ;;
esac

harness=${1-}
shift

case "$harness" in
  all|auto) ;;
  ""|*" "*) echo "error: invalid harness '$harness'" >&2; usage 2 ;;
  *) case " $all_harnesses " in *" $harness "*) ;; *) echo "error: unknown harness '$harness'" >&2; usage 2 ;; esac ;;
esac

scope=project
project=.
dry=0
remove=0
status=0
update_only=0
link_mode=0
with_cg=0
yes=0
seen_project=0
seen_user=0
while [ $# -gt 0 ]; do
  case "${1-}" in
    -h|--help) usage 0 ;;
    --project)
      [ $# -ge 2 ] || { echo "error: --project needs a folder argument" >&2; usage 2; }
      if [ "$seen_project" -eq 1 ]; then echo "error: --project given more than once" >&2; usage 2; fi
      case "$2" in "") echo "error: --project needs a folder, got an empty value" >&2; usage 2 ;; esac
      case "$2" in -*) echo "error: --project needs a folder, got the flag '$2'" >&2; usage 2 ;; esac
      seen_project=1; scope=project; project=$2; shift 2 ;;
    --user) seen_user=1; scope=user; shift ;;
    --dry-run) dry=1; shift ;;
    --remove) remove=1; shift ;;
    --status) status=1; shift ;;
    --update) update_only=1; shift ;;
    --link) link_mode=1; shift ;;
    --with-cyclegoal) with_cg=1; shift ;;
    -y|--yes) yes=1; shift ;;
    *) echo "error: unknown option '${1-}'" >&2; usage 2 ;;
  esac
done
if [ "$seen_user" -eq 1 ] && [ "$seen_project" -eq 1 ]; then echo "error: --user and --project cannot be combined" >&2; usage 2; fi
if [ "$seen_project" -eq 1 ] && [ ! -d "$project" ]; then echo "error: --project folder does not exist: $project" >&2; usage 2; fi
if [ "$status" -eq 1 ] && [ "$remove" -eq 1 ]; then echo "error: --status and --remove cannot be combined" >&2; usage 2; fi
if [ "$remove" -eq 1 ] && { [ "$update_only" -eq 1 ] || [ "$link_mode" -eq 1 ]; }; then echo "error: --remove cannot be combined with --update or --link" >&2; usage 2; fi

# Detect harnesses installed on this machine via config dirs or PATH.
detect_harnesses() {
  found=""
  for h in $all_harnesses; do
    hit=0
    case "$h" in
      claude) { [ -d "$HOME/.claude" ] || command -v claude >/dev/null 2>&1; } && hit=1 ;;
      codex) { [ -d "$HOME/.codex" ] || command -v codex >/dev/null 2>&1; } && hit=1 ;;
      gemini) { [ -f "$HOME/.gemini/settings.json" ] || command -v gemini >/dev/null 2>&1; } && hit=1 ;;
      antigravity) { [ -d "$HOME/.gemini/antigravity" ] || [ -d "$HOME/.gemini/antigravity-cli" ] || [ -d "$HOME/.gemini/config/skills" ] || command -v agy >/dev/null 2>&1; } && hit=1 ;;
      cursor) { [ -d "$HOME/.cursor" ] || command -v cursor >/dev/null 2>&1; } && hit=1 ;;
      copilot) { [ -d "$HOME/.copilot" ] || command -v copilot >/dev/null 2>&1; } && hit=1 ;;
      opencode) { [ -d "$HOME/.config/opencode" ] || [ -d "$HOME/.opencode" ] || command -v opencode >/dev/null 2>&1; } && hit=1 ;;
      kiro) { [ -d "$HOME/.kiro" ] || command -v kiro >/dev/null 2>&1; } && hit=1 ;;
      cline) { [ -d "$HOME/.cline" ] || command -v cline >/dev/null 2>&1; } && hit=1 ;;
      amp) { [ -d "$HOME/.amp" ] || [ -d "$HOME/.config/amp" ] || command -v amp >/dev/null 2>&1; } && hit=1 ;;
      omp) { [ -d "$HOME/.omp" ] || command -v omp >/dev/null 2>&1; } && hit=1 ;;
    esac
    if [ "$hit" -eq 1 ]; then found="$found${found:+ }$h"; fi
  done
  printf '%s' "$found"
}

if [ "$harness" = all ]; then
  names=$all_harnesses
elif [ "$harness" = auto ]; then
  names=$(detect_harnesses)
  if [ -n "$names" ]; then
    echo "detected harnesses: $(printf '%s' "$names" | sed 's/ /, /g')"
  else
    echo "detected harnesses: (none)"
    exit 0
  fi
else
  names=$harness
fi

# Set base_dir to the skills base folder for a harness in the chosen scope (no subshell fork).
set_base_for() {
  if [ "$scope" = user ]; then
    case "$1" in
      claude) base_dir="$HOME/.claude/skills" ;;
      kiro) base_dir="$HOME/.kiro/skills" ;;
      cline) base_dir="$HOME/.cline/skills" ;;
      antigravity) base_dir="$HOME/.gemini/config/skills" ;;
      *) base_dir="$HOME/.agents/skills" ;;
    esac
  else
    case "$1" in
      claude) base_dir="$project/.claude/skills" ;;
      kiro) base_dir="$project/.kiro/skills" ;;
      cline) base_dir="$project/.cline/skills" ;;
      *) base_dir="$project/.agents/skills" ;;
    esac
  fi
}

exists_entry() { [ -e "$1" ] || [ -L "$1" ]; }

nl='
'

# Print one line per harness; collect distinct targets (newline-separated).
targets=""
for h in $names; do
  set_base_for "$h"
  t="$base_dir/improvement-cycle"
  if [ "$status" -eq 0 ]; then
    printf '%s -> %s\n' "$h" "$t"
    if [ "$h" = claude ]; then
      echo "note: the Claude Code plugin also installs the read-only agents; see README"
    fi
  fi
  case "$nl$targets$nl" in
    *"$nl$t$nl"*) ;;
    *) targets="${targets:+$targets$nl}$t" ;;
  esac
done

# Read-only status view (IC-159)
if [ "$status" -eq 1 ]; then
  for h in $names; do
    set_base_for "$h"
    base=$base_dir
    t="$base/improvement-cycle"
    cg="$base/cyclegoal"
    if exists_entry "$t"; then
      if [ -f "$t/SKILL.md" ] && tr -d '\r' < "$t/SKILL.md" | grep -qx 'name: improvement-cycle'; then
        mode="installed"
        [ -L "$t" ] && mode="linked"
        st=$mode
        [ -f "$cg/SKILL.md" ] && st="$mode (+cyclegoal)"
      elif [ -L "$t" ] && [ ! -e "$t" ]; then
        st="broken link"
      else
        st="foreign (not improvement-cycle)"
      fi
    else
      st="not installed"
    fi
    printf '%-12s %-28s %s\n' "$h" "$st" "$t"
  done
  exit 0
fi

# Filter targets in --update mode down to already-installed entries.
active_targets=""
IFS=$nl
for t in $targets; do
  if [ "$update_only" -eq 1 ] && ! exists_entry "$t"; then
    echo "skipped (not installed): $t"
    continue
  fi
  active_targets="$active_targets${active_targets:+
}$t"
done
unset IFS

touch_cg() {
  if [ "$with_cg" -eq 1 ]; then return 0; fi
  if [ "$update_only" -eq 1 ] && exists_entry "${1%/*}/cyclegoal"; then return 0; fi
  return 1
}

# Refuse (exit 1) if an existing target is not an improvement-cycle install. $1 is the verb: remove or replace.
check_owned() {
  IFS=$nl
  for t in $active_targets; do
    if exists_entry "$t"; then
      if [ ! -f "$t/SKILL.md" ] || ! tr -d '\r' < "$t/SKILL.md" | grep -qx 'name: improvement-cycle'; then
        if [ "$1" = remove ]; then
          echo "error: $t is not an improvement-cycle install; refusing to remove it (remove manually if intended)" >&2
        else
          echo "error: $t exists and is not an improvement-cycle install; refusing to replace it (move or remove it first)" >&2
        fi
        exit 1
      fi
    fi
    if touch_cg "$t"; then
      cgt="${t%/*}/cyclegoal"
      if exists_entry "$cgt"; then
        if [ ! -f "$cgt/SKILL.md" ] || ! tr -d '\r' < "$cgt/SKILL.md" | grep -qx 'name: cyclegoal'; then
          echo "error: $cgt exists and is not a cyclegoal install; refusing to $1 it" >&2
          exit 1
        fi
      fi
    fi
  done
  unset IFS
}

if [ "$dry" -eq 1 ]; then
  if [ "$remove" -eq 1 ]; then check_owned remove; else check_owned replace; fi
  verb='install'
  if [ "$update_only" -eq 1 ]; then verb='update'; fi
  if [ "$link_mode" -eq 1 ]; then verb='link'; fi
  IFS=$nl
  for t in $active_targets; do
    if [ "$remove" -eq 1 ]; then
      if exists_entry "$t"; then echo "dry run: would remove $t"; else echo "dry run: not installed: $t"; fi
      if touch_cg "$t"; then
        cgt="${t%/*}/cyclegoal"
        if exists_entry "$cgt"; then echo "dry run: would remove $cgt"; else echo "dry run: not installed: $cgt"; fi
      fi
    else
      echo "dry run: would $verb $t"
      if touch_cg "$t"; then echo "dry run: would $verb ${t%/*}/cyclegoal"; fi
    fi
  done
  unset IFS
  exit 0
fi

remove_entry() {
  # Never follow a symlink into the source repo when deleting.
  if [ -L "$1" ]; then rm -f "$1"; else rm -rf "$1"; fi
}

# --remove: delete only folders/links whose SKILL.md names improvement-cycle; refuse before deleting anything.
if [ "$remove" -eq 1 ]; then
  check_owned remove
  rm_count=0
  IFS=$nl
  for t in $active_targets; do
    if exists_entry "$t"; then rm_count=$((rm_count + 1)); fi
    if touch_cg "$t" && exists_entry "${t%/*}/cyclegoal"; then rm_count=$((rm_count + 1)); fi
  done
  unset IFS
  if [ "$rm_count" -gt 0 ] && [ "$yes" -eq 0 ]; then
    printf 'remove %s installed skill folder(s)? [y/N] ' "$rm_count" >&2
    IFS= read -r ans || ans=""
    case "$ans" in
      y|Y|yes|YES) ;;
      *) echo "aborted: pass --yes or answer y to confirm removal" >&2; exit 1 ;;
    esac
  fi
  IFS=$nl
  for t in $active_targets; do
    if exists_entry "$t"; then
      remove_entry "$t"
      echo "removed $t"
    else
      echo "not installed: $t"
    fi
    if touch_cg "$t"; then
      cgt="${t%/*}/cyclegoal"
      if exists_entry "$cgt"; then remove_entry "$cgt"; echo "removed $cgt"; else echo "not installed: $cgt"; fi
    fi
  done
  exit 0
fi

# Pass 1: refuse before copying anything if an existing folder is not ours.
check_owned replace

# Pass 2: replace each distinct target once. The trap removes temp debris on any exit.
cur=""
failed_target=""
installed_list=""
cleanup() {
  [ -n "$cur" ] || return 0
  remove_entry "$cur.new.$$"
  # restore the old install when the target is missing (interrupted or failed replace)
  if ! exists_entry "$cur" && exists_entry "$cur.old.$$"; then
    if mv "$cur.old.$$" "$cur"; then echo "previous install restored: $cur" >&2
    else echo "error: could not restore the previous install; it is kept at $cur.old.$$" >&2; fi
  fi
  # keep the old install if the new one is missing (rollback failed)
  if exists_entry "$cur"; then remove_entry "$cur.old.$$"; fi
  if [ -n "$failed_target" ]; then
    rem=""
    after=0
    IFS=$nl
    for rt in $active_targets; do
      if [ "$after" -eq 1 ]; then
        rem="${rem:+$rem, }$rt"
      elif [ "$rt" = "$failed_target" ] || [ "${rt%/*}/cyclegoal" = "$failed_target" ]; then
        after=1
      fi
    done
    unset IFS
    echo "summary: installed: ${installed_list:-none}; failed: $failed_target; remaining: ${rem:-none}" >&2
  fi
  return 0
}
trap cleanup EXIT
trap 'exit 130' INT TERM

install_one() {
  from=$1
  dest=$2
  cur=$dest
  failed_target=$dest
  mkdir -p "${dest%/*}"
  if [ "$link_mode" -eq 1 ]; then
    ln -s "$from" "$dest.new.$$"
  else
    cp -R "$from" "$dest.new.$$"
  fi
  if exists_entry "$dest"; then
    mv "$dest" "$dest.old.$$"
    if ! mv "$dest.new.$$" "$dest"; then
      if mv "$dest.old.$$" "$dest"; then
        echo "error: failed to replace $dest; previous install restored" >&2
      else
        echo "error: failed to replace $dest and moving the previous install back failed" >&2
      fi
      exit 1
    fi
    remove_entry "$dest.old.$$"
  else
    mv "$dest.new.$$" "$dest"
  fi
  cur=""
  failed_target=""
  installed_list="${installed_list:+$installed_list, }$dest"
  if [ "$link_mode" -eq 1 ]; then echo "linked $dest -> $from"; else echo "installed $dest"; fi
}

count=0
IFS=$nl
for t in $active_targets; do
  install_one "$src" "$t"
  if touch_cg "$t" && [ -d "$cg_src" ]; then
    install_one "$cg_src" "${t%/*}/cyclegoal"
  fi
  count=$((count + 1))
done
unset IFS

if [ "$scope" = user ]; then
  case "$harness" in
    all|auto|claude)
      if [ -d "$HOME/.claude/plugins" ]; then
        echo "note: Claude Code plugins folder found; update plugin via '/plugin marketplace update kele-dev' then '/plugin update improvement-cycle@kele-dev'"
      fi
      ;;
  esac
fi

if [ "$count" -eq 0 ]; then
  echo "nothing updated (no existing installs found; run without --update to install)"
else
  echo "next: restart your harness (if needed) and say 'improve this project' or 'show backlog'"
fi
