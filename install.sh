#!/bin/sh
# Install the improvement-cycle skill into agent harness skill folders.
# Usage: sh install.sh <harness|all> [--project DIR | --user] [--dry-run]
set -eu

here=$(cd "$(dirname "$0")" && pwd)
src="$here/skills/improvement-cycle"
all_harnesses="claude codex gemini cursor copilot opencode antigravity kiro cline amp"

usage() {
  echo "usage: sh install.sh <$(echo $all_harnesses | tr ' ' '|')|all> [--project DIR | --user] [--dry-run]" >&2
  exit 2
}

[ $# -ge 1 ] || usage
harness=${1-}
shift

case "$harness" in
  all) names=$all_harnesses ;;
  claude|codex|gemini|cursor|copilot|opencode|antigravity|kiro|cline|amp) names=$harness ;;
  *) usage ;;
esac

scope=project
project=.
dry=0
while [ $# -gt 0 ]; do
  case "${1-}" in
    --project) [ $# -ge 2 ] || usage; scope=project; project=$2; shift 2 ;;
    --user) scope=user; shift ;;
    --dry-run) dry=1; shift ;;
    *) usage ;;
  esac
done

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

if [ "$dry" -eq 1 ]; then
  exit 0
fi

# Pass 1: refuse before copying anything if an existing folder is not ours.
printf '%s\n' "$targets" | while IFS= read -r t; do
  if [ -e "$t" ] && ! tr -d '\r' < "$t/SKILL.md" 2>/dev/null | grep -qx 'name: improvement-cycle'; then
    echo "error: $t exists and is not an improvement-cycle install; refusing to replace it" >&2
    exit 1
  fi
done

# Pass 2: replace each distinct target once.
printf '%s\n' "$targets" | while IFS= read -r t; do
  if [ -e "$t" ]; then
    tr -d '\r' < "$t/SKILL.md" 2>/dev/null | grep -qx 'name: improvement-cycle'
  fi
  mkdir -p "$(dirname "$t")"
  cp -R "$src" "$t.new.$$"
  if [ -e "$t" ]; then mv "$t" "$t.old.$$"; fi
  mv "$t.new.$$" "$t"
  rm -rf "$t.old.$$"
done
