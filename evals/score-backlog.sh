#!/bin/sh
# Score a backlog against the planted-defect answer key.
# Usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv] [extras.tsv]
# Prints RECALL <hits>/<expected> and PRECISION <relevant>/<rows>.
if [ -z "$1" ] || [ ! -f "$1" ]; then
	echo "usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv] [extras.tsv]" >&2
	exit 1
fi
BACKLOG=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
EXPECTED=${2:-evals/fixture-defects/expected.tsv}
if [ -n "$2" ]; then
	EXPECTED=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
fi
# Extras are known-true defects beyond the key: they count for precision, never for recall.
EXTRAS=""
if [ -n "$3" ]; then
	EXTRAS=$(cd "$(dirname "$3")" && pwd)/$(basename "$3")
elif [ -z "$2" ]; then
	EXTRAS=evals/fixture-defects/extras.tsv
fi
cd "$(dirname "$0")/.." || exit 1
if [ ! -f "$EXPECTED" ]; then
	echo "error: answer key not found: $EXPECTED" >&2
	echo "usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv] [extras.tsv]" >&2
	exit 1
fi
if [ -n "$EXTRAS" ] && [ ! -f "$EXTRAS" ]; then
	echo "error: extras file not found: $EXTRAS" >&2
	echo "usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv] [extras.tsv]" >&2
	exit 1
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Validate a key file: 4 tab-separated columns, file and keyword not empty.
validate() { # validate <input> <output>
	awk -F'\t' '
		$1 == "id" || $0 == "" { next }
		NF < 4 || $1 == "" || $2 == "" || $3 == "" || $4 == "" { print "error: invalid answer key row " NR ": " $0 > "/dev/stderr"; bad = 1; exit 1 }
		{ print }
		END { exit bad }
	' "$1" > "$2"
}
validate "$EXPECTED" "$tmp/key" || exit 1
: > "$tmp/extras"
if [ -n "$EXTRAS" ]; then
	validate "$EXTRAS" "$tmp/extras" || exit 1
fi
cat "$tmp/key" "$tmp/extras" > "$tmp/relevant"
# Drop the "; std: ...; goal: ..." tail of the Evidence cell so standard and goal words cannot match keywords.
grep '^| IC-' "$BACKLOG" | sed 's/; std:[^|]*//' > "$tmp/rows"

# Recall is one-to-one: an expected row takes the first untaken row that names its file and matches its keyword.
hits=0
n=0
taken=" "
while IFS='	' read -r id dim file kw; do
	n=$((n + 1))
	esc=$(printf '%s' "$file" | sed 's/[][\/.*^$+?(){}|]/\\&/g')
	i=0
	while IFS= read -r row; do
		i=$((i + 1))
		case "$taken" in *" $i "*) continue ;; esac
		printf '%s\n' "$row" | grep -qE "(^|[^A-Za-z0-9_.-])${esc}([^A-Za-z0-9_-]|\$)" || continue
		if printf '%s\n' "$row" | grep -qiE -- "$kw"; then
			taken="$taken$i "
			hits=$((hits + 1))
			break
		fi
	done < "$tmp/rows"
done < "$tmp/key"

# A table row is relevant when it matches any expected or extras row (file + keyword).
rows=$(wc -l < "$tmp/rows" | tr -d ' ')
relevant=0
while IFS= read -r row; do
	while IFS='	' read -r id dim file kw; do
		esc=$(printf '%s' "$file" | sed 's/[][\/.*^$+?(){}|]/\\&/g')
		printf '%s\n' "$row" | grep -qE "(^|[^A-Za-z0-9_.-])${esc}([^A-Za-z0-9_-]|\$)" || continue
		if printf '%s\n' "$row" | grep -qiE -- "$kw"; then relevant=$((relevant + 1)); break; fi
	done < "$tmp/relevant"
done < "$tmp/rows"

echo "RECALL $hits/$n"
echo "PRECISION $relevant/$rows"
exit 0
