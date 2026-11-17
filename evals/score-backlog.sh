#!/bin/sh
# Score a backlog against the planted-defect answer key.
# Usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv]
# Prints RECALL <hits>/<expected> and PRECISION <relevant>/<rows>.
if [ -z "$1" ] || [ ! -f "$1" ]; then
	echo "usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv]" >&2
	exit 1
fi
BACKLOG=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
EXPECTED=${2:-evals/fixture-defects/expected.tsv}
if [ -n "$2" ]; then
	EXPECTED=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
fi
cd "$(dirname "$0")/.." || exit 1
if [ ! -f "$EXPECTED" ]; then
	echo "error: answer key not found: $EXPECTED" >&2
	echo "usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv]" >&2
	exit 1
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
grep '^| IC-' "$BACKLOG" > "$tmp/rows"

# An expected row is hit when a table row names its file and matches its keyword.
hits=0
n=0
while IFS='	' read -r id dim file kw; do
	[ "$id" = id ] && continue
	[ -n "$id" ] || continue
	n=$((n + 1))
	found=0
	while IFS= read -r row; do
		case "$row" in *"$file"*) ;; *) continue ;; esac
		if printf '%s\n' "$row" | grep -qiE -- "$kw"; then found=1; break; fi
	done < "$tmp/rows"
	hits=$((hits + found))
done < "$EXPECTED"

# A table row is relevant when it hits any expected row.
rows=$(wc -l < "$tmp/rows" | tr -d ' ')
relevant=0
while IFS= read -r row; do
	while IFS='	' read -r id dim file kw; do
		[ "$id" = id ] && continue
		[ -n "$id" ] || continue
		case "$row" in *"$file"*) ;; *) continue ;; esac
		if printf '%s\n' "$row" | grep -qiE -- "$kw"; then relevant=$((relevant + 1)); break; fi
	done < "$EXPECTED"
done < "$tmp/rows"

echo "RECALL $hits/$n"
echo "PRECISION $relevant/$rows"
exit 0
