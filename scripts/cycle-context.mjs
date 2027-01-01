// Read-only projections of cycle report tables. No filesystem paths or URLs from reports are opened.
const fields = {
	'Coverage checkpoints': ['Dimension', 'Package', 'Status', 'Commit'],
	'Project map': ['Consumer', 'Provider', 'Journey', 'Evidence'],
	'Research memory': ['Topic', 'URL', 'Claim', 'Role', 'Context', 'Checked', 'Expires'],
};

function day(value) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
	const time = Date.parse(value);
	return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
}

function freshness(checked, expires, today) {
	const start = day(checked), end = day(expires);
	if (!(start <= today && start < end && end - start <= 90 * 86400000)) return 'invalid';
	return today >= end ? 'expired' : 'review';
}

const key = (a, b) => `${a}\0${b}`;

export function reportContext(reports, today = new Date().toISOString().slice(0, 10)) {
	const now = day(today);
	const checkpoints = new Map(), edges = new Map(), sources = new Map();
	const warnings = [];
	// Oldest first. Only observations for the same pair replace each other.
	for (const { cycle, text } of reports) {
		let section, header = false;
		for (const line of text.split(/\r?\n/)) {
			if (line.startsWith('## ')) {
				section = line.slice(3).trim();
				header = false;
				continue;
			}
			if (!Object.hasOwn(fields, section) || !line.startsWith('|')) continue;
			const cells = line.split('|').slice(1, -1).map((s) => s.trim());
			if (!header) {
				header = cells.join('|') === fields[section].join('|');
				if (!header) {
					warnings.push(`${cycle}: unknown ${section} header`);
					section = undefined;
				}
				continue;
			}
			if (cells.length && cells.every((s) => /^:?-+:?$/.test(s))) continue;
			if (!line.endsWith('|') || cells.length !== fields[section].length || cells.some((s) => !s || s.includes('\0'))) {
				warnings.push(`${cycle}: malformed ${section} row`);
				continue;
			}
			if (section === 'Coverage checkpoints') {
				const [dimension, pkg, status, commit] = cells;
				const id = key(dimension, pkg);
				const ambiguous = checkpoints.get(id)?.cycle === cycle;
				const valid = !ambiguous && status === 'complete' && /^[0-9a-f]{7,40}$/.test(commit);
				checkpoints.set(id, { dimension, package: pkg, cycle, base: valid ? commit : null });
			} else if (section === 'Project map') {
				const [consumer, provider, journey, evidence] = cells;
				const id = key(consumer, provider);
				if (journey === 'removed') edges.delete(id);
				else if (/:\d+\b/.test(evidence)) edges.set(id, { consumer, provider, journey, evidence, cycle });
				else warnings.push(`${cycle}: missing project map anchor`);
			} else {
				const [topic, raw, claim, role, context, checked, expires] = cells;
				let url;
				try { url = new URL(raw); } catch { /* ignored below */ }
				if (!url || url.protocol !== 'https:' || url.username || url.password || url.search) {
					warnings.push(`${cycle}: invalid public source URL`);
					continue;
				}
				url.hash = '';
				const id = key(topic, url.href);
				const status = role === 'retired' ? 'retired' : freshness(checked, expires, now);
				sources.set(id, { topic, url: url.href, claim, role, context, checked, expires, status, cycle });
			}
		}
	}
	// A bad coverage table can hide a later failed attempt. Never skip based on an older row then.
	if (warnings.some((w) => w.includes('Coverage checkpoints'))) checkpoints.clear();
	return { untrustedData: true, checkpoints: [...checkpoints.values()], edges: [...edges.values()], sources: [...sources.values()], warnings };
}

// A shared contract can change outside a package. Diff once per distinct base, never path-filter it.
export function planImpact(context, dimensions, packages, diff) {
	const lookup = new Map(context.checkpoints.map((row) => [key(row.dimension, row.package), row]));
	const byBase = new Map(), coverage = [], paths = new Set(), deleted = new Set();
	let full = false;
	for (const dimension of dimensions) {
		for (const pkg of packages) {
			const row = lookup.get(key(dimension, pkg));
			const base = row?.base ?? null;
			if (base && !byBase.has(base)) byBase.set(base, diff(base));
			const check = byBase.get(base);
			const mode = check?.mode ?? 'full';
			const reason = check ? check.reason : row ? 'incomplete or ambiguous checkpoint' : 'no coverage checkpoint';
			coverage.push({ dimension, package: pkg, base, mode, reason });
			if (mode === 'full') full = true;
		}
	}
	for (const check of byBase.values()) {
		for (const p of check.paths || []) paths.add(p);
		for (const p of check.deleted || []) deleted.add(p);
	}
	const dependents = new Map();
	for (const edge of context.edges) {
		if (!dependents.has(edge.provider)) dependents.set(edge.provider, []);
		dependents.get(edge.provider).push(edge);
	}
	const leads = [];
	const seen = new Set(paths);
	// Set iteration visits newly added consumers, including through cycles, exactly once per path.
	for (const path of seen) {
		for (const edge of dependents.get(path) || []) {
			leads.push(edge);
			seen.add(edge.consumer);
		}
	}
	const mode = full || !coverage.length ? 'full' : paths.size ? 'incremental' : 'unchanged';
	return { untrustedData: true, mode, coverage, paths: [...paths], deleted: [...deleted], leads, warnings: context.warnings };
}
