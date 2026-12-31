#!/bin/sh
# Score a backlog against the planted-defect answer key.
# Usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv] [extras.tsv]
# Prints RECALL, PRECISION, PRIORITY (graded hits), DUPLICATES and assignment details.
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
# The optional fifth column lists acceptable priority bands, e.g. P0,P1.
validate() { # validate <input> <output>
	awk -F'\t' '
		{ sub(/\r$/, "") }
		$1 == "id" || $0 == "" { next }
		NF < 4 || NF > 5 || $1 == "" || $2 == "" || $3 == "" || $4 == "" || ($5 != "" && $5 !~ /^P[0-3](,P[0-3])*$/) { print "error: invalid answer key row " NR ": " $0 > "/dev/stderr"; bad = 1; exit 1 }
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
# Assign expected IDs first, then extras. Each key and finding can earn credit once.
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
	FILENAME == key_file || FILENAME == extras_file {
		if (seen_id[$1]++) { print "error: duplicate answer key ID: " $1 > "/dev/stderr"; bad = 1; exit 1 }
		if (FILENAME == key_file) n_key++
		ids[++n_rel] = $1
		bands[n_rel] = $5
		fre[n_rel] = "(^|[^A-Za-z0-9_.-])" esc_re($3) "([^A-Za-z0-9_-]|$)"
		lkw[n_rel] = tolower($4)
		next
	}
	/^[ \t]*\|[ \t]*IC-/ {
		row = $0
		# Standard and goal words cannot count as evidence.
		sub(/; std:[^|]*/, "", row)
		n_rows++
		rows[n_rows] = row
		lrows[n_rows] = tolower(row)
		split(row, cells, /[|]/)
		gsub(/^[ \t]+|[ \t]+$/, "", cells[2])
		rowid[n_rows] = (cells[2] ~ /^IC-[0-9]+$/ ? cells[2] : "row-" n_rows)
		gsub(/^[ \t]+|[ \t]+$/, "", cells[3])
		priority[n_rows] = (cells[3] ~ /^P[0-3]$/ ? cells[3] : "unknown")
		# A copy with a fresh IC number cannot claim a second overlapping key.
		finding = tolower(cells[6] "|" cells[7])
		gsub(/^[ \t]+|[ \t]+$/, "", finding)
		gsub(/[ \t]*[|][ \t]*/, "|", finding)
		gsub(/[ \t]+/, " ", finding)
		copy[n_rows] = seen[finding]++
	}
	END {
		if (bad) exit 1
		for (k = 1; k <= n_rel; k++) {
			for (i = 1; i <= n_rows; i++) {
				if (taken[i] || copy[i] || rows[i] !~ fre[k] || lrows[i] !~ lkw[k]) continue
				if (k in matched) { covered[i] = 1; continue }
				taken[i] = 1
				matched[k] = priority[i]
				relevant++
				if (k > n_key) continue
				hits++
				if (bands[k] != "") {
					graded++
					if (index("," bands[k] ",", "," priority[i] ",")) correct++
				}
			}
		}
		for (i = 1; i <= n_rows; i++) if (!taken[i] && (copy[i] || covered[i])) duplicates++
		printf "RECALL %d/%d\nPRECISION %d/%d\n", hits, n_key, relevant, n_rows - duplicates
		printf "PRIORITY %d/%d\nDUPLICATES %d/%d\n", correct, graded, duplicates, n_rows
		for (k = 1; k <= n_key; k++) {
			if (k in matched) printf "MATCH\t%s\t%s\t%s\n", ids[k], matched[k], bands[k]
			else printf "MISS\t%s\t%s\n", ids[k], bands[k]
		}
		for (k = n_key + 1; k <= n_rel; k++) if (k in matched) printf "EXTRA\t%s\n", ids[k]
		for (i = 1; i <= n_rows; i++) {
			if (!taken[i]) printf "%s\t%s\n", (copy[i] || covered[i] ? "DUPLICATE" : "UNJUDGED"), rowid[i]
		}
	}
' "$tmp/key" "$tmp/extras" "$BACKLOG"
