#!/bin/sh
# Install the improvement-cycle skill into agent harness skill folders.
# Usage: sh install.sh <harness|all> [--project DIR | --user] [--dry-run] [--remove]
set -eu

here=$(cd "$(dirname "$0")" && pwd)
src="$here/skills/improvement-cycle"
all_harnesses="claude codex gemini cursor copilot opencode antigravity kiro cline amp"

usage() {
  echo "usage: sh install.sh <$(echo $all_harnesses | tr ' ' '|')|all> [--project DIR | --user] [--dry-run] [--remove]" >&2
  exit 2
}

[ $# -ge 1 ] || usage
harness=${1-}
shift

case "$harness" in
  all) names=$all_harnesses ;;
  ""|*" "*) usage ;;
  *) case " $all_harnesses " in *" $harness "*) names=$harness ;; *) usage ;; esac ;;
esac

scope=project
project=.
dry=0
remove=0
seen_project=0
seen_user=0
while [ $# -gt 0 ]; do
  case "${1-}" in
    --project)
      [ $# -ge 2 ] || usage
      if [ "$seen_project" -eq 1 ]; then echo "error: --project given more than once" >&2; usage; fi
      case "$2" in "") echo "error: --project needs a folder, got an empty value" >&2; usage ;; esac
      case "$2" in -*) echo "error: --project needs a folder, got the flag '$2'" >&2; usage ;; esac
      seen_project=1; scope=project; project=$2; shift 2 ;;
    --user) seen_user=1; scope=user; shift ;;
    --dry-run) dry=1; shift ;;
    --remove) remove=1; shift ;;
    *) usage ;;
  esac
done
if [ "$seen_user" -eq 1 ] && [ "$seen_project" -eq 1 ]; then echo "error: --user and --project cannot be combined" >&2; usage; fi
if [ "$seen_project" -eq 1 ] && [ ! -d "$project" ]; then echo "error: --project folder does not exist: $project" >&2; usage; fi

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
  printf '%s -> %s\n' "$h" "$t"
  if [ "$h" = claude ]; then
    echo "note: the Claude Code plugin also installs the read-only agents; see README"
  fi
  if ! printf '%s\n' "$targets" | grep -qxF "$t"; then
    targets="$targets${targets:+
}$t"
  fi
done

nl='
'

# Refuse (exit 1) if an existing target is not an improvement-cycle install. $1 is the verb: remove or replace.
check_owned() {
  IFS=$nl
  for t in $targets; do
    if [ -e "$t" ] && ! tr -d '\r' < "$t/SKILL.md" 2>/dev/null | grep -qx 'name: improvement-cycle'; then
      if [ "$1" = remove ]; then
        echo "error: $t is not an improvement-cycle install; refusing to remove it" >&2
      else
        echo "error: $t exists and is not an improvement-cycle install; refusing to replace it" >&2
      fi
      exit 1
    fi
  done
  unset IFS
}

if [ "$dry" -eq 1 ]; then
  if [ "$remove" -eq 1 ]; then check_owned remove; else check_owned replace; fi
  IFS=$nl
  for t in $targets; do
    if [ "$remove" -eq 1 ]; then echo "dry run: would remove $t"; else echo "dry run: would install $t"; fi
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

IFS=$nl
for t in $targets; do
  cur=$t
  mkdir -p "$(dirname "$t")"
  cp -R "$src" "$t.new.$$"
  if [ -e "$t" ]; then mv "$t" "$t.old.$$"; fi
  if ! mv "$t.new.$$" "$t"; then
    # roll back to the old install; the exit trap retries a failed rollback
    if [ ! -e "$t.old.$$" ]; then
      echo "error: could not install into $t (there was no previous install)" >&2
    elif mv "$t.old.$$" "$t"; then
      echo "error: could not install into $t; previous install restored" >&2
    else
      echo "error: could not install into $t, and moving the previous install back failed; retrying on exit" >&2
    fi
    exit 1
  fi
  rm -rf "$t.old.$$"
  echo "installed $t"
done
