# shellcheck shell=sh disable=SC2154
# Checks for the version, changelog, plugin manifest, agents, phases, harness table and Agent Skills spec.

# Version and changelog
version=$(grep -E '^Version: [0-9]+\.[0-9]+\.[0-9]+' "$README" | head -n 1 | sed -E 's/^Version: ([0-9]+\.[0-9]+\.[0-9]+).*/\1/')
if [ -n "$version" ]; then pass "readme-version"; else fail "readme-version" "README.md has no 'Version: X.Y.Z' line"; fi

if [ -n "$version" ] && awk -v p="- $version:" 'index($0,p)==1{f=1} END{exit !f}' "$README"; then
	pass "changelog-version"
else
	fail "changelog-version" "no changelog line starting '- $version:' in README.md"
fi

cl_versions=$(awk '/^## Changelog/{f=1;next} /^## /{f=0} f&&/^- [0-9]+\.[0-9]+\.[0-9]+:/{v=$2;sub(/:$/,"",v);print v}' "$README")
cl_first=$(printf '%s\n' "$cl_versions" | head -n 1)
cl_sorted=$(printf '%s\n' "$cl_versions" | sort -t. -k1,1nr -k2,2nr -k3,3nr)
if [ -n "$cl_versions" ] && [ "$cl_first" = "$version" ] && [ "$cl_versions" = "$cl_sorted" ]; then
	pass "changelog-order"
else
	fail "changelog-order" "README changelog must start with the README version ($version, found '$cl_first') and list versions newest first"
fi

# Plugin manifest (single node invocation to validate JSON and extract name + version; IC-138)
if command -v node >/dev/null 2>&1; then
	pmeta=$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const c=v=>String(v||"").replace(/[\r\n]/g," ");process.stdout.write(c(j.name)+"\n"+c(j.version)+"\n")' "$PLUGIN" 2>/dev/null)
	pmeta_rc=$?
	check "plugin-json-parses" "$pmeta_rc" "$PLUGIN is not valid JSON"
	pname=""
	pver=""
	if [ "$pmeta_rc" -eq 0 ]; then
		{
			IFS= read -r pname
			IFS= read -r pver
		} <<EOF
$pmeta
EOF
	fi
else
	if [ -f "$PLUGIN" ] && grep -q '"name"' "$PLUGIN"; then
		pass "plugin-json-parses"
	else
		fail "plugin-json-parses" "$PLUGIN missing or has no name"
	fi
	pname=$(sed -n 's/.*"name": *"\([^"]*\)".*/\1/p' "$PLUGIN" | head -n 1)
	pver=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$PLUGIN" | head -n 1)
fi
if [ "$pname" = "improvement-cycle" ]; then pass "plugin-name"; else fail "plugin-name" "plugin name is '$pname'"; fi
if [ -n "$version" ] && [ "$pver" = "$version" ]; then pass "plugin-version"; else fail "plugin-version" "plugin version '$pver' != README '$version'"; fi

# Agent references
agents=$(grep -rh -o -E 'improvement-cycle:[a-z][a-z0-9-]*' skills --include='*.md' 2>/dev/null | sed 's/^improvement-cycle://' | grep -vx cyclegoal | sort -u)
missing=""
for a in $agents; do
	[ -f "agents/$a.md" ] || missing="$missing $a"
done
if [ -z "$missing" ]; then pass "agent-files"; else fail "agent-files" "no agents/<name>.md for:$missing"; fi

# Agent tool lists stay read-only: require a single frontmatter tools line and block write/shell/subagent tools.
agent_tools_ok() {
	afm=$(awk 'NR==1{if($0!="---")exit 1; next} $0=="---"{f=1; exit} {print} END{if(!f)exit 1}' "$1") || return 1
	acount=$(printf '%s\n' "$afm" | grep -cE '^tools:[[:space:]]*')
	[ "$acount" -eq 1 ] || return 1
	atools=$(printf '%s\n' "$afm" | grep -E '^tools:[[:space:]]*')
	[ -n "$(printf '%s' "${atools#tools:}" | tr -d ' \t')" ] || return 1
	! printf '%s\n' "$atools" | grep -iqE '(^|[^A-Za-z0-9_])(Bash|PowerShell|Shell|Edit|MultiEdit|Write|NotebookEdit|Patch|ApplyPatch|CreateFile|DeleteFile|Agent|Task|Subagent)([^A-Za-z0-9_]|$)'
}
bad=""
for f in agents/*.md; do
	agent_tools_ok "$f" || bad="$bad $f"
done
printf '%s\n' '---' 'name: decoy' '---' 'tools: Read' > "$root/agent-body-only.md"
printf '%s\n' '---' 'tools: Read, ApplyPatch' '---' > "$root/agent-applypatch.md"
printf '%s\n' '---' 'tools: Read, Agent' '---' > "$root/agent-subagent.md"
printf '%s\n' '---' 'tools: Read, Grep, Glob' '---' > "$root/agent-clean.md"
if agent_tools_ok "$root/agent-body-only.md" || agent_tools_ok "$root/agent-applypatch.md" || agent_tools_ok "$root/agent-subagent.md" || ! agent_tools_ok "$root/agent-clean.md"; then
	bad="$bad decoy"
fi
if [ -z "$bad" ]; then pass "agent-tools-read-only"; else fail "agent-tools-read-only" "agents without frontmatter tools line or with shell/write/subagent tools:$bad"; fi

# Phase headings
for n in 0 1 2 3 4 5 6; do
	if grep -q -E "^## Phase $n( |\$)" "$SKILL"; then
		pass "phase-$n-heading"
	else
		fail "phase-$n-heading" "'## Phase $n' heading missing in SKILL.md"
	fi
done

# Harness neutrality: no Claude-only names outside harnesses.md
neutral=$(grep -rn -E 'AskUserQuestion|TodoWrite|ToolSearch|WebSearch|WebFetch|`Explore`|`Plan`|general-purpose|subagent_type|orchestrator:|superpowers:|anthropic-skills:|improvement-cycle:[a-z]|haiku|sonnet|Bash tool' --include='*.md' skills | grep -v '^skills/improvement-cycle/references/harnesses.md:' | head -n 5)
if [ -z "$neutral" ]; then pass "harness-neutral"; else fail "harness-neutral" "Claude-only names found: $(printf '%s' "$neutral" | tr '\n' ' ')"; fi

# Harness table: install.sh (all_harnesses=) is the single list (harness_ids/harness_count from check-skill.sh);
# harnesses.md needs one row per id and README.md needs an install row per id.
# Match each harness id as a whole lowercase word in the first table cell (avoid substring false positives; IC-232).
harnesses_md_has_id() {
	awk -F'|' -v id="$2" '
		/^\| / {
			n = split(tolower($2), words, /[ \t]+/)
			for (i = 1; i <= n; i++) if (words[i] == id) found = 1
		}
		END { exit !found }
	' "$1"
}
table_ok=0
[ "$harness_count" -gt 0 ] || table_ok=1
for h in $harness_ids; do
	harnesses_md_has_id "$SKILLDIR/references/harnesses.md" "$h" || { table_ok=1; table_why="$table_why harnesses.md:$h"; }
	grep -q -F "sh install.sh $h --project" "$README" || { table_ok=1; table_why="$table_why README.md:$h"; }
done
printf '| Sample |\n| GitHub Copilot |\n' > "$root/harnesses-decoy.md"
if harnesses_md_has_id "$root/harnesses-decoy.md" amp || ! harnesses_md_has_id "$root/harnesses-decoy.md" copilot; then
	table_ok=1
	table_why="$table_why substring-decoy"
fi
mjs_harnesses=$(sed -n "s/^const ALL_HARNESSES = \[\(.*\)\];/\1/p" scripts/install.mjs | tr -d "',")
sh_sorted=$(printf '%s\n' "$harness_ids" | tr ' ' '\n' | grep -v '^$' | sort)
mjs_sorted=$(printf '%s\n' "$mjs_harnesses" | tr ' ' '\n' | grep -v '^$' | sort)
if [ -z "$mjs_sorted" ] || [ "$sh_sorted" != "$mjs_sorted" ]; then
	table_ok=1
	table_why="$table_why install.mjs"
fi
check "harness-table" "$table_ok" "install.sh harnesses missing from the docs tables or install.mjs or substring match leaked:${table_why:-}"

# Frontmatter name equals skill folder name
if [ "$name_line" = "name: $(basename "$SKILLDIR")" ]; then pass "name-matches-folder"; else fail "name-matches-folder" "frontmatter name is '$name_line'"; fi

# Agent Skills spec: name format, SKILL.md length, license
name_val=${name_line#name: }
if printf '%s' "$name_val" | grep -qE '^[a-z0-9]+(-[a-z0-9]+)*$' && [ "${#name_val}" -le 64 ]; then
	pass "name-format"
else
	fail "name-format" "name '$name_val' is not lowercase-hyphen or is longer than 64 chars"
fi
if [ "$(wc -l < "$SKILL" | tr -d ' ')" -le 500 ]; then pass "skill-md-lines"; else fail "skill-md-lines" "SKILL.md is more than 500 lines"; fi
if printf '%s\n' "$fm" | grep -qE '^license: .+'; then pass "license-field"; else fail "license-field" "frontmatter has no license value"; fi
if [ -f LICENSE ] && [ "$(sed -n '1p' LICENSE)" = "MIT License" ]; then pass "license-file"; else fail "license-file" "LICENSE missing or first line is not 'MIT License'"; fi
if [ -s SECURITY.md ] && [ -s CONTRIBUTING.md ] && [ -s .github/CODEOWNERS ]; then pass "community-health-files"; else fail "community-health-files" "SECURITY.md, CONTRIBUTING.md, or .github/CODEOWNERS is missing or empty"; fi
if [ -n "$pver" ] && grep -qF "${pver%.*}.x" SECURITY.md; then pass "security-supported-version"; else fail "security-supported-version" "SECURITY.md must list supported line '${pver%.*}.x' matching plugin.json '$pver'"; fi
if phase_text 0 | grep -q 'DASHBOARD.md' && phase_text 6 | grep -q 'DASHBOARD.md'; then
	pass "dashboard-documented"
else
	fail "dashboard-documented" "the Phase 0 and Phase 6 sections of SKILL.md must both mention DASHBOARD.md"
fi
