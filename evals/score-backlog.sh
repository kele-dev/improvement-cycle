#!/bin/sh
# Score a backlog against the planted-defect answer key.
# Usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv] [extras.tsv]
# Prints RECALL, PRECISION, PRIORITY (graded hits), DUPLICATES and assignment details.
if [ -z "$1" ] || [ ! -f "$1" ]; then
	echo "usage: sh evals/score-backlog.sh <BACKLOG.md> [expected.tsv] [extras.tsv]" >&2
	exit 1
fi
BACKLOG=$1
EXPECTED=$2
EXTRAS=$3
if [ -z "$EXPECTED" ]; then
	fixture=$(dirname "$0")/fixture-defects
	EXPECTED=$fixture/expected.tsv
	EXTRAS=${EXTRAS:-$fixture/extras.tsv}
fi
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

# Keep caller-relative paths, including names awk would parse as options or assignments.
set -- "$EXPECTED" ${EXTRAS:+"$EXTRAS"}
for key do
	shift
	case $key in /*|[A-Za-z]:[\\/]*) ;; *) key=./$key ;; esac
	set -- "$@" "$key"
done

# Validate and match in one process. Keys precede the backlog on stdin, even for an empty control key.
exec awk -F'\t' '
	function esc_re(s,  out, i, c) {
		out = ""
		for (i = 1; i <= length(s); i++) {
			c = substr(s, i, 1)
			if (index("[\\\\.*^$+?(){}|]", c) > 0 || c == "]") out = out "\\" c
			else out = out c
		}
		return out
	}
	FILENAME != "-" {
		sub(/\r$/, "")
		if ($1 == "id" || $0 == "") next
		if (NF < 4 || NF > 5 || $1 == "" || $2 == "" || $3 == "" || $4 == "" || ($5 != "" && $5 !~ /^P[0-3](,P[0-3])*$/)) {
			print "error: invalid answer key row " FNR ": " $0 > "/dev/stderr"; bad = 1; exit 1
		}
		if (seen_id[$1]++) { print "error: duplicate answer key ID: " $1 > "/dev/stderr"; bad = 1; exit 1 }
		if (FILENAME == ARGV[1]) n_key++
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
		# Match file and keywords against the finding, never the dimension or score columns.
		mrow[n_rows] = cells[6] "|" cells[7]
		lmatch[n_rows] = tolower(mrow[n_rows])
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
				if (taken[i] || copy[i] || mrow[i] !~ fre[k] || lmatch[i] !~ lkw[k]) continue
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
' "$@" - < "$BACKLOG"
