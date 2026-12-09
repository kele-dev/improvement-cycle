#!/bin/sh
# Install the improvement-cycle skill into agent harness skill folders.
# Usage: sh install.sh <harness|all> [--project DIR | --user] [--dry-run] [--remove] [--status] [--with-cyclegoal] [--help]
set -eu

here=$(cd "$(dirname "$0")" && pwd)
src="$here/skills/improvement-cycle"
cg_src="$here/skills/cyclegoal"
all_harnesses="claude codex gemini cursor copilot opencode antigravity kiro cline amp"

usage() {
  code=${1:-2}
  msg="usage: sh install.sh <$(printf '%s' "$all_harnesses" | tr ' ' '|')|all> [--project DIR | --user] [--dry-run] [--remove] [--status] [--with-cyclegoal] [--help]
  default scope: --project . (current directory)
  --status          list installed harness folders without writing
  --with-cyclegoal  also install/remove the cyclegoal helper skill"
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
  all) names=$all_harnesses ;;
  ""|*" "*) echo "error: invalid harness '$harness'" >&2; usage 2 ;;
  *) case " $all_harnesses " in *" $harness "*) names=$harness ;; *) echo "error: unknown harness '$harness'" >&2; usage 2 ;; esac ;;
esac

scope=project
project=.
dry=0
remove=0
status=0
with_cg=0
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
    --with-cyclegoal) with_cg=1; shift ;;
    *) echo "error: unknown option '${1-}'" >&2; usage 2 ;;
  esac
done
if [ "$seen_user" -eq 1 ] && [ "$seen_project" -eq 1 ]; then echo "error: --user and --project cannot be combined" >&2; usage 2; fi
if [ "$seen_project" -eq 1 ] && [ ! -d "$project" ]; then echo "error: --project folder does not exist: $project" >&2; usage 2; fi
if [ "$status" -eq 1 ] && [ "$remove" -eq 1 ]; then echo "error: --status and --remove cannot be combined" >&2; usage 2; fi

# Print the skills base folder for a harness in the chosen scope.
base_for() {
  if [ "$scope" = user ]; then
    case "$1" in
      claude) echo "$HOME/.claude/skills" ;;
      kiro) echo "$HOME/.kiro/skills" ;;
      cline) echo "$HOME/.cline/skills" ;;
      antigravity) echo "$HOME/.gemini/config/skills" ;;
      *) echo "$HOME/.agents/skills" ;;
    esac
  else
    case "$1" in
      claude) echo "$project/.claude/skills" ;;
      kiro) echo "$project/.kiro/skills" ;;
      cline) echo "$project/.cline/skills" ;;
      *) echo "$project/.agents/skills" ;;
    esac
  fi
}

# Print one line per harness; collect distinct targets (newline-separated).
targets=""
for h in $names; do
  t="$(base_for "$h")/improvement-cycle"
  if [ "$status" -eq 0 ]; then
    printf '%s -> %s\n' "$h" "$t"
    if [ "$h" = claude ]; then
      echo "note: the Claude Code plugin also installs the read-only agents; see README"
    fi
  fi
  if ! printf '%s\n' "$targets" | grep -qxF "$t"; then
    targets="$targets${targets:+
}$t"
  fi
done

nl='
'

# Read-only status view (IC-159)
if [ "$status" -eq 1 ]; then
  for h in $names; do
    base=$(base_for "$h")
    t="$base/improvement-cycle"
    cg="$base/cyclegoal"
    if [ -f "$t/SKILL.md" ] && tr -d '\r' < "$t/SKILL.md" | grep -qx 'name: improvement-cycle'; then
      st="installed"
      [ -f "$cg/SKILL.md" ] && st="installed (+cyclegoal)"
    elif [ -e "$t" ]; then
      st="foreign (not improvement-cycle)"
    else
      st="not installed"
    fi
    printf '%-12s %-28s %s\n' "$h" "$st" "$t"
  done
  exit 0
fi

# Refuse (exit 1) if an existing target is not an improvement-cycle install. $1 is the verb: remove or replace.
check_owned() {
  IFS=$nl
  for t in $targets; do
    if [ -e "$t" ]; then
      if [ ! -f "$t/SKILL.md" ] || ! tr -d '\r' < "$t/SKILL.md" | grep -qx 'name: improvement-cycle'; then
        if [ "$1" = remove ]; then
          echo "error: $t is not an improvement-cycle install; refusing to remove it (remove manually if intended)" >&2
        else
          echo "error: $t exists and is not an improvement-cycle install; refusing to replace it (move or remove it first)" >&2
        fi
        exit 1
      fi
    fi
    if [ "$with_cg" -eq 1 ]; then
      cgt="$(dirname "$t")/cyclegoal"
      if [ -e "$cgt" ]; then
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
  IFS=$nl
  for t in $targets; do
    if [ "$remove" -eq 1 ]; then
      if [ -e "$t" ]; then echo "dry run: would remove $t"; else echo "dry run: not installed: $t"; fi
      if [ "$with_cg" -eq 1 ]; then
        cgt="$(dirname "$t")/cyclegoal"
        if [ -e "$cgt" ]; then echo "dry run: would remove $cgt"; else echo "dry run: not installed: $cgt"; fi
      fi
    else
      echo "dry run: would install $t"
      if [ "$with_cg" -eq 1 ]; then echo "dry run: would install $(dirname "$t")/cyclegoal"; fi
    fi
  done
  unset IFS
  exit 0
fi

# --remove: delete only folders whose SKILL.md names improvement-cycle; refuse before deleting anything.
if [ "$remove" -eq 1 ]; then
  check_owned remove
  IFS=$nl
  for t in $targets; do
    if [ -e "$t" ]; then
      rm -rf "$t"
      echo "removed $t"
    else
      echo "not installed: $t"
    fi
    if [ "$with_cg" -eq 1 ]; then
      cgt="$(dirname "$t")/cyclegoal"
      if [ -e "$cgt" ]; then rm -rf "$cgt"; echo "removed $cgt"; else echo "not installed: $cgt"; fi
    fi
  done
  exit 0
fi

# Pass 1: refuse before copying anything if an existing folder is not ours.
check_owned replace

# Pass 2: replace each distinct target once. The trap removes temp debris on any exit.
cur=""
cleanup() {
  [ -n "$cur" ] || return 0
  rm -rf "$cur.new.$$"
  # restore the old install when the target is missing (interrupted or failed replace)
  if [ ! -e "$cur" ] && [ -e "$cur.old.$$" ]; then
    if mv "$cur.old.$$" "$cur"; then echo "previous install restored: $cur" >&2
    else echo "error: could not restore the previous install; it is kept at $cur.old.$$" >&2; fi
  fi
  # keep the old install if the new one is missing (rollback failed)
  if [ -e "$cur" ]; then rm -rf "$cur.old.$$"; fi
  return 0
}
trap cleanup EXIT
trap 'exit 130' INT TERM

install_one() {
  from=$1
  dest=$2
  cur=$dest
  mkdir -p "$(dirname "$dest")"
  cp -R "$from" "$dest.new.$$"
  if [ -e "$dest" ]; then
    mv "$dest" "$dest.old.$$"
    if ! mv "$dest.new.$$" "$dest"; then
      if mv "$dest.old.$$" "$dest"; then
        echo "error: failed to replace $dest; previous install restored" >&2
      else
        echo "error: failed to replace $dest and moving the previous install back failed" >&2
      fi
      exit 1
    fi
    rm -rf "$dest.old.$$"
  else
    mv "$dest.new.$$" "$dest"
  fi
  cur=""
  echo "installed $dest"
}

IFS=$nl
for t in $targets; do
  install_one "$src" "$t"
  if [ "$with_cg" -eq 1 ] && [ -d "$cg_src" ]; then
    install_one "$cg_src" "$(dirname "$t")/cyclegoal"
  fi
done
unset IFS
echo "next: restart your harness (if needed) and say 'improve this project' or 'show backlog'"
