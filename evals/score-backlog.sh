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
# Validate the answer key: 4 tab-separated columns, file and keyword not empty.
awk -F'\t' '
	$1 == "id" || $0 == "" { next }
	NF < 4 || $3 == "" || $4 == "" { print "error: invalid answer key row " NR ": " $0 > "/dev/stderr"; bad = 1; exit 1 }
	{ print }
	END { exit bad }
' "$EXPECTED" > "$tmp/key" || exit 1
grep '^| IC-' "$BACKLOG" > "$tmp/rows"

# Recall is one-to-one: an expected row takes the first untaken row that names its file and matches its keyword.
hits=0
n=0
taken=" "
while IFS='	' read -r id dim file kw; do
	n=$((n + 1))
	i=0
	while IFS= read -r row; do
		i=$((i + 1))
		case "$taken" in *" $i "*) continue ;; esac
		case "$row" in *"$file"*) ;; *) continue ;; esac
		if printf '%s\n' "$row" | grep -qiE -- "$kw"; then
			taken="$taken$i "
			hits=$((hits + 1))
			break
		fi
	done < "$tmp/rows"
done < "$tmp/key"

# A table row is relevant when it matches any expected row (file + keyword).
rows=$(wc -l < "$tmp/rows" | tr -d ' ')
relevant=0
while IFS= read -r row; do
	while IFS='	' read -r id dim file kw; do
		case "$row" in *"$file"*) ;; *) continue ;; esac
		if printf '%s\n' "$row" | grep -qiE -- "$kw"; then relevant=$((relevant + 1)); break; fi
	done < "$tmp/key"
done < "$tmp/rows"

echo "RECALL $hits/$n"
echo "PRECISION $relevant/$rows"
exit 0
