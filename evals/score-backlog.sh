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

tmp=$(mktemp -d) || { echo "error: mktemp -d failed" >&2; exit 1; }
[ -n "$tmp" ] && [ -d "$tmp" ] || { echo "error: mktemp -d returned invalid path" >&2; exit 1; }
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

# Single-pass awk matcher (replaces per-pair printf/sed/grep forks; IC-120).
# Recall is one-to-one: an expected row takes the first untaken row matching file + keyword.
# Precision counts each backlog row matching any expected or extras row.
awk -F'\t' -v key_file="$tmp/key" -v extras_file="$tmp/extras" '
	function esc_re(s,  out, i, c) {
		out = ""
		for (i = 1; i <= length(s); i++) {
			c = substr(s, i, 1)
			if (index("[\\/.*^$+?(){}|]", c) > 0 || c == "]") out = out "\\" c
			else out = out c
		}
		return out
	}
	function row_matches(row, lrow, file_re, lkw) {
		return (row ~ file_re) && (lrow ~ lkw)
	}
	FILENAME == key_file {
		n_key++
		k_fre[n_key] = "(^|[^A-Za-z0-9_.-])" esc_re($3) "([^A-Za-z0-9_-]|$)"
		k_lkw[n_key] = tolower($4)
		n_rel++
		r_fre[n_rel] = k_fre[n_key]
		r_lkw[n_rel] = k_lkw[n_key]
		next
	}
	FILENAME == extras_file {
		n_rel++
		r_fre[n_rel] = "(^|[^A-Za-z0-9_.-])" esc_re($3) "([^A-Za-z0-9_-]|$)"
		r_lkw[n_rel] = tolower($4)
		next
	}
	/^\| IC-/ {
		row = $0
		# Drop the "; std: ...; goal: ..." tail of the Evidence cell so standard and goal words cannot match keywords.
		sub(/; std:[^|]*/, "", row)
		n_rows++
		rows[n_rows] = row
		lrows[n_rows] = tolower(row)
	}
	END {
		hits = 0
		for (k = 1; k <= n_key; k++) {
			for (i = 1; i <= n_rows; i++) {
				if (taken[i]) continue
				if (row_matches(rows[i], lrows[i], k_fre[k], k_lkw[k])) {
					taken[i] = 1
					hits++
					break
				}
			}
		}
		relevant = 0
		for (i = 1; i <= n_rows; i++) {
			for (r = 1; r <= n_rel; r++) {
				if (row_matches(rows[i], lrows[i], r_fre[r], r_lkw[r])) {
					relevant++
					break
				}
			}
		}
		printf "RECALL %d/%d\nPRECISION %d/%d\n", hits, n_key, relevant, n_rows
	}
' "$tmp/key" "$tmp/extras" "$BACKLOG"
exit 0
