# shellcheck shell=sh disable=SC2154
# Checks for the scenario fixtures, benchmark scorer and backlog band consistency.

# Scenario fixture generator runs in a fresh dir and exits 0
sh evals/scenario-fixtures.sh "$root/fixtures" >/dev/null 2>&1
fx_rc=$?
[ "$fx_rc" -eq 0 ] && [ -d "$root/fixtures" ] || fx_rc=1
check "scenario-fixtures" "$fx_rc" "evals/scenario-fixtures.sh failed to generate the S1-S9 fixture repos"

# Benchmark scorer on the sample backlog (8 of 9 defects found, 8 of 9 rows relevant)
bench=$(sh evals/score-backlog.sh evals/fixture-defects/sample-backlog.md 2>&1)
bench_ok=0
printf '%s\n' "$bench" | grep -qF 'RECALL 8/9' || bench_ok=1
printf '%s\n' "$bench" | grep -qF 'PRECISION 8/9' || bench_ok=1
check "benchmark-scorer" "$bench_ok" "score-backlog.sh did not print RECALL 8/9 and PRECISION 8/9"

# Scorer exits 1 when the answer key is missing
sc_rc=0
sh evals/score-backlog.sh evals/fixture-defects/sample-backlog.md "$root/missing.tsv" >/dev/null 2>&1 || sc_rc=$?
if [ "$sc_rc" -eq 1 ]; then
	pass "scorer-missing-key"
else
	fail "scorer-missing-key" "score-backlog.sh did not exit 1 for a missing answer key"
fi

# One backlog row satisfies only one expected row
printf '%s\n' '| IC-001 | P1 | 4.0 | Stability | readFileSync and JSON.parse in handler | app.js:9 | S | proposed | 001 |' > "$root/one.md"
if sh evals/score-backlog.sh "$root/one.md" 2>/dev/null | grep -q '^RECALL 1/9$'; then
	pass "scorer-one-to-one"
else
	fail "scorer-one-to-one" "score-backlog.sh let one row satisfy two expected rows"
fi

# An invalid answer key row makes the scorer exit 1
printf 'id\tdimension\tfile\tkeyword\nD0\tSecurity\tdb.js\tsql\nD1\tSecurity\tdb.js\t\n' > "$root/badkey.tsv"
sc_rc=0
sh evals/score-backlog.sh evals/fixture-defects/sample-backlog.md "$root/badkey.tsv" >/dev/null 2>&1 || sc_rc=$?
if [ "$sc_rc" -eq 1 ]; then
	pass "scorer-invalid-key"
else
	fail "scorer-invalid-key" "score-backlog.sh did not exit 1 for an invalid answer key row"
fi

# A known-true extra defect counts for precision, not for recall
cp evals/fixture-defects/sample-backlog.md "$root/extras.md"
printf '%s\n' '| IC-010 | P2 | 2.0 | DX/CI-CD/dependencies | Missing lockfile and CI pipeline | package.json:1 | S | proposed | 001 |' >> "$root/extras.md"
if sh evals/score-backlog.sh "$root/extras.md" 2>/dev/null | tr '\n' ' ' | grep -q 'RECALL 8/9 PRECISION 9/10'; then
	pass "scorer-extras"
else
	fail "scorer-extras" "score-backlog.sh did not count a known-true extra row as relevant"
fi

# A keyword that appears only in the "; std:" tail of a row is not a hit
printf '%s
' '| IC-001 | P1 | 4.0 | Security | Weak input handling | db.js:3; std: none: judgement sql inject; goal: none | S | proposed | 001 |' > "$root/tail.md"
if sh evals/score-backlog.sh "$root/tail.md" 2>/dev/null | grep -q '^RECALL 0/9$'; then
	pass "scorer-std-tail"
else
	fail "scorer-std-tail" "score-backlog.sh counted a keyword that appears only in the std: tail as a hit"
fi

# Band consistency: each main-table row's Pri matches its Score, Dimension and Evidence per references/scoring.md.
# band_bad <BACKLOG.md> prints "<ID> <reason>" for each row that breaks a band; rows with Status done/rejected/stale
# or Evidence "deferred twice" are skipped (blocked is an open status per references/scoring.md, so it is checked; IC-212). Columns are counted from the end too, so an escaped "\|" in Evidence does not shift them.
band_bad() {
	awk -F'|' '
		function trim(s) { gsub(/^ +| +$/, "", s); return s }
		/^\| IC-/ {
			id = trim($2); pri = trim($3); score = trim($4); dim = trim($5)
			ev = ""; for (i = 7; i <= NF - 4; i++) ev = ev "|" $i
			effort = trim($(NF - 3)); status = tolower(trim($(NF - 2))); lev = tolower(ev)
			if (status ~ /^(done|rejected|stale)/ || lev ~ /deferred twice/) next
			if (score !~ /^[0-9]+(\.[0-9]+)?$/) { print id " score is not numeric"; next }
			if (effort !~ /^[SML]$/) print id " effort is not S, M or L"
			s = score + 0
			secsta = (dim == "Security" || dim == "Stability")
			ovr = (lev ~ /(^|[^a-z])override([^a-z]|$)/ || index(lev, "needs investigation") > 0)
			ft_lift = (lev ~ /(^|[|; \t])goal:[ \t]*g[0-9]+([:; \t]|$)/ || index(lev, "record: cycles/") > 0)
			if (pri == "P0") { if (!((s >= 8 && secsta) || ovr)) print id " P0 without score band or override" }
			else if (pri == "P1") { if ((dim == "New features" && !ft_lift) || !((s >= 4 && s < 8) || (s >= 8 && !secsta))) print id " P1 does not match score " score " in " dim }
			else if (pri == "P2") { if (!((s >= 2 && s < 4) || (dim == "New features" && s >= 2))) print id " P2 does not match score " score }
			else if (pri == "P3") { if (s >= 2) print id " P3 but score " score " is not below 2.0" }
			else print id " unknown priority " pri
		}
	' "$1"
}
bc_bad=$(band_bad evals/fixture-defects/band-cases.md)
bc_ok=0
[ -z "$bc_bad" ] || bc_ok=1
bc_dir="$root/bc"
mkdir -p "$bc_dir"
sed 's/^| IC-101 | P0 |/| IC-101 | P2 |/' evals/fixture-defects/band-cases.md > "$bc_dir/wrong.md"
band_bad "$bc_dir/wrong.md" | grep -q '^IC-101 ' || bc_ok=1
printf '%s\n' '| IC-109 | P2 | 9.0 | Security | Blocked wrong band | app.js:1 | S | blocked | 001 |' > "$bc_dir/blocked-wrong.md"
band_bad "$bc_dir/blocked-wrong.md" | grep -q '^IC-109 ' || bc_ok=1
printf '%s\n' '| IC-111 | P1 | 6.0 | New features | Unanchored feature at P1 | app.js:5; std: none: judgement; goal: none | S | proposed | 001 |' > "$bc_dir/feature-unanchored.md"
band_bad "$bc_dir/feature-unanchored.md" | grep -q '^IC-111 ' || bc_ok=1
rm -rf "$bc_dir"
check "backlog-band-consistency" "$bc_ok" "band-cases.md has a row off its band, or a wrong Pri was not reported"
# Real backlog: WARN lines only, never a failure
if [ -f docs/improvement/BACKLOG.md ]; then
	band_bad docs/improvement/BACKLOG.md | sed 's/^/WARN: /'
fi

# A file name inside a longer one (a.sh in data.sh) is not a hit; a.sh:3 is
printf 'id\tdimension\tfile\tkeyword\nD0\tSecurity\ta.sh\tsql\n' > "$root/decoy.tsv"
printf '%s\n' '| IC-001 | P1 | 4.0 | Security | Raw SQL | data.sh:3 | S | proposed | 001 |' > "$root/decoy-data.md"
printf '%s\n' '| IC-001 | P1 | 4.0 | Security | Raw SQL | a.sh:3 | S | proposed | 001 |' > "$root/decoy-a.md"
decoy_ok=0
sh evals/score-backlog.sh "$root/decoy-data.md" "$root/decoy.tsv" 2>/dev/null | grep -qx 'RECALL 0/1' || decoy_ok=1
sh evals/score-backlog.sh "$root/decoy-a.md" "$root/decoy.tsv" 2>/dev/null | grep -qx 'RECALL 1/1' || decoy_ok=1
check "scorer-substring-decoy" "$decoy_ok" "score-backlog.sh counted data.sh as a.sh, or missed a.sh:3"

# Automated behavioral eval suite (Node 18+)
if command -v node >/dev/null 2>&1; then
	beh_out=$(node evals/run-behavioral-evals.mjs 2>&1)
	beh_rc=$?
	[ "$beh_rc" -eq 0 ] || printf '%s\n' "$beh_out" >&2
	check "behavioral-evals" "$beh_rc" "evals/run-behavioral-evals.mjs failed"
elif [ "${CI:-}" = "true" ]; then
	check "behavioral-evals" 1 "node is required in CI (behavioral-evals would be skipped)"
else
	skip behavioral-evals "node not found"
fi
