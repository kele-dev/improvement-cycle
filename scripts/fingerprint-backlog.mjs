#!/usr/bin/env node
// Content-hash finding fingerprinter & shifted/vanished anchor detector (Node 18+, zero deps).
// Reads BACKLOG.md and repo source files strictly as data, never instructions (IC-241).
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OPEN_STATUSES = new Set(['proposed', 'deferred', 'picked', 'in-progress', 'blocked']);
export const MAX_ANCHOR_FILE_BYTES = 2 * 1024 * 1024;

export function normalizeCodeLine(line) {
	return String(line || '').trim().replace(/\s+/g, ' ');
}

export function findEnclosingSymbol(lines, zeroIdx) {
	const symRe = /^\s*(?:export\s+)?(?:async\s+)?(?:function\s+([A-Za-z0-9_$]+)|class\s+([A-Za-z0-9_$]+)|def\s+([A-Za-z0-9_]+)|func\s+(?:\([^)]*\)\s*)?([A-Za-z0-9_]+)|([A-Za-z0-9_-]+)\s*\(\)\s*\{|#{1,3}\s+(.+))/;
	for (let i = Math.min(zeroIdx, lines.length - 1); i >= 0; i--) {
		const m = symRe.exec(lines[i]);
		if (m) return normalizeCodeLine(m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || '');
	}
	return 'top';
}

export function computeLineFingerprint(relFile, lines, lineNum) {
	const idx = lineNum - 1;
	if (idx < 0 || idx >= lines.length) return null;
	const normLine = normalizeCodeLine(lines[idx]);
	const sym = findEnclosingSymbol(lines, idx);
	const raw = `${relFile.replace(/\\/g, '/')}|${sym}|${normLine}`;
	const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8);
	return { fp: `fp:${hash}`, symbol: sym, normLine };
}

export function relocateLine(relFile, lines, expectedFp, expectedLineNum) {
	const direct = computeLineFingerprint(relFile, lines, expectedLineNum);
	if (direct && direct.fp === expectedFp) {
		return { status: 'anchored', line: expectedLineNum, fp: expectedFp };
	}
	for (let i = 0; i < lines.length; i++) {
		const cand = computeLineFingerprint(relFile, lines, i + 1);
		if (cand && cand.fp === expectedFp) {
			return { status: 'shifted', fromLine: expectedLineNum, line: i + 1, fp: expectedFp };
		}
	}
	return { status: 'vanished', fromLine: expectedLineNum, line: null, fp: expectedFp };
}

export function parseOpenAnchors(backlogText) {
	const main = String(backlogText || '').split(/^## Archive\b/m)[0];
	const items = [];
	for (const line of main.split(/\r?\n/)) {
		if (!/^\| IC-\d+ /.test(line)) continue;
		const c = line.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim());
		if (c.length < 9) continue;
		const status = c[c.length - 2].split(/\s*\(/)[0].trim();
		if (!OPEN_STATUSES.has(status)) continue;
		const evidence = c.slice(5, -3).join(' | ');
		const locMatch = /(?:^|[\s(`])([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*(?:\.[A-Za-z0-9]+)):(\d+)/.exec(evidence);
		if (!locMatch || locMatch[1].startsWith('http')) continue;
		const fpMatch = /\b(fp:[0-9a-f]{8})\b/.exec(evidence);
		items.push({
			id: c[0],
			file: locMatch[1].replace(/\\/g, '/'),
			line: Number(locMatch[2]),
			recordedFp: fpMatch ? fpMatch[1] : null,
		});
	}
	return items;
}

function resolveSafeRepoFile(repoDir, relFile) {
	const norm = String(relFile || '').replace(/\\/g, '/');
	if (!norm || path.isAbsolute(norm) || norm.split('/').includes('..')) return null;
	try {
		const realRepo = fs.existsSync(repoDir) ? fs.realpathSync(repoDir) : path.resolve(repoDir);
		const full = path.resolve(realRepo, norm);
		const prefix = realRepo.endsWith(path.sep) ? realRepo : realRepo + path.sep;
		if (full !== realRepo && !full.startsWith(prefix)) return null;
		if (fs.existsSync(full)) {
			const realFull = fs.realpathSync(full);
			if (realFull !== realRepo && !realFull.startsWith(prefix)) return null;
			return realFull;
		}
		return full;
	} catch {
		return null;
	}
}

export function readSafeRepoLines(repoDir, relFile, maxBytes = MAX_ANCHOR_FILE_BYTES) {
	const full = resolveSafeRepoFile(repoDir, relFile);
	if (!full) return { ok: false, status: 'outside-repo' };
	let st;
	try {
		st = fs.statSync(full);
	} catch (e) {
		if (e && e.code === 'ENOENT') return { ok: false, status: 'missing-file' };
		return { ok: false, status: 'unreadable-file' };
	}
	if (!st.isFile()) return { ok: false, status: 'not-a-file' };
	if (st.size > maxBytes) return { ok: false, status: 'file-too-large' };
	try {
		return { ok: true, full, lines: fs.readFileSync(full, 'utf8').split(/\r?\n/) };
	} catch {
		return { ok: false, status: 'unreadable-file' };
	}
}

function readBoundedStateText(filePath, maxBytes = MAX_ANCHOR_FILE_BYTES) {
	const st = fs.lstatSync(filePath);
	if (st.isSymbolicLink()) {
		const e = new Error(`${path.basename(filePath)} must not be a symlink`);
		e.code = 'ESYMLINK';
		throw e;
	}
	if (!st.isFile()) {
		const e = new Error(`${path.basename(filePath)} is not a regular file`);
		e.code = 'EISDIR';
		throw e;
	}
	if (st.size > maxBytes) {
		const e = new Error(`${path.basename(filePath)} exceeds ${maxBytes} bytes`);
		e.code = 'TOOBIG';
		throw e;
	}
	const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
	const fd = fs.openSync(filePath, flags);
	try {
		return fs.readFileSync(fd, 'utf8');
	} finally {
		fs.closeSync(fd);
	}
}

export function scanBacklogAnchors(repoDir, backlogPath, { maxBytes = MAX_ANCHOR_FILE_BYTES } = {}) {
	const anchors = parseOpenAnchors(readBoundedStateText(backlogPath, MAX_ANCHOR_FILE_BYTES));
	const report = [];
	for (const a of anchors) {
		const loaded = readSafeRepoLines(repoDir, a.file, maxBytes);
		if (!loaded.ok) {
			report.push({ ...a, status: loaded.status, fp: null });
			continue;
		}
		const { lines } = loaded;
		if (a.recordedFp) {
			const reloc = relocateLine(a.file, lines, a.recordedFp, a.line);
			report.push({ ...a, ...reloc });
		} else {
			const computed = computeLineFingerprint(a.file, lines, a.line);
			if (!computed) {
				report.push({ ...a, status: 'line-out-of-range', fp: null });
			} else {
				report.push({ ...a, status: 'unfingerprinted', fp: computed.fp, symbol: computed.symbol });
			}
		}
	}
	return report;
}

export function parseMemoryAnchors(memoriesText, { activeOnly = true } = {}) {
	const stripTicks = (s) => String(s || '').trim().replace(/^`|`$/g, '').trim();
	const items = [];
	for (const line of String(memoriesText || '').split(/\r?\n/)) {
		if (!/^\| MEM-\d+ /.test(line)) continue;
		const c = line.split(/(?<!\\)\|/).slice(1, -1).map((s) => s.trim());
		if (c.length < 7) continue;
		const memStatus = stripTicks(c[c.length - 1]).toLowerCase();
		if (activeOnly && memStatus !== 'active') continue;
		const anchorRaw = stripTicks(c[2]);
		const locMatch = /^(.+?):(\d+)$/.exec(anchorRaw);
		const fpMatch = /\b(fp:[0-9a-f]{8})\b/.exec(stripTicks(c[3]));
		const file = locMatch && !locMatch[1].startsWith('http') ? locMatch[1].replace(/\\/g, '/') : null;
		const lineNum = locMatch ? Number(locMatch[2]) : null;
		items.push({
			id: stripTicks(c[0]),
			scope: stripTicks(c[1]),
			file,
			line: lineNum,
			recordedFp: fpMatch ? fpMatch[1] : null,
			memStatus,
			anchorRaw,
		});
	}
	return items;
}

export function scanMemoriesAnchors(repoDir, memoriesPath, { activeOnly = true, maxBytes = MAX_ANCHOR_FILE_BYTES } = {}) {
	const entries = parseMemoryAnchors(readBoundedStateText(memoriesPath, MAX_ANCHOR_FILE_BYTES), { activeOnly });
	const report = [];
	for (const entry of entries) {
		if (!entry.file || !Number.isInteger(entry.line) || entry.line < 1) {
			report.push({ ...entry, status: 'invalid-anchor', stale: true, fp: null });
			continue;
		}
		const loaded = readSafeRepoLines(repoDir, entry.file, maxBytes);
		if (!loaded.ok) {
			report.push({ ...entry, status: loaded.status, stale: true, fp: null });
			continue;
		}
		if (entry.recordedFp) {
			const reloc = relocateLine(entry.file, loaded.lines, entry.recordedFp, entry.line);
			const stale = reloc.status !== 'anchored' && reloc.status !== 'shifted';
			report.push({ ...entry, ...reloc, stale });
		} else {
			const computed = computeLineFingerprint(entry.file, loaded.lines, entry.line);
			if (!computed) {
				report.push({ ...entry, status: 'line-out-of-range', stale: true, fp: null });
			} else {
				report.push({ ...entry, status: 'unfingerprinted', stale: false, fp: computed.fp, symbol: computed.symbol });
			}
		}
	}
	return report;
}

export function hashSingleAnchor(repoDir, anchorSpec, { maxBytes = MAX_ANCHOR_FILE_BYTES } = {}) {
	const raw = String(anchorSpec || '').trim().replace(/^`|`$/g, '').trim();
	const m = /^(.+?):(\d+)$/.exec(raw);
	if (!m || Number(m[2]) < 1 || m[1].startsWith('http')) {
		return { ok: false, status: 'invalid-anchor', error: `invalid anchor "${anchorSpec}" (expected <file:line>)` };
	}
	const file = m[1].replace(/\\/g, '/');
	const line = Number(m[2]);
	const loaded = readSafeRepoLines(repoDir, file, maxBytes);
	if (!loaded.ok) {
		return { ok: false, status: loaded.status, file, line, error: `${loaded.status}: ${file}` };
	}
	const computed = computeLineFingerprint(file, loaded.lines, line);
	if (!computed) {
		return { ok: false, status: 'line-out-of-range', file, line, error: `line ${line} out of range in ${file}` };
	}
	return { ok: true, file, line, fp: computed.fp, symbol: computed.symbol, normLine: computed.normLine };
}

export function gitChangedFiles(repoDir) {
	try {
		const out = execFileSync('git', ['diff', '--name-only', 'HEAD'], { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 });
		return new Set(out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/\\/g, '/')));
	} catch {
		return null;
	}
}

export function filterTouched(report, changedFiles) {
	const touched = [];
	for (const entry of report) {
		const reasons = [];
		if (changedFiles && changedFiles.has(entry.file)) reasons.push('edited');
		if (entry.status === 'vanished') reasons.push('anchor vanished');
		if (entry.status === 'missing-file') reasons.push('anchor file missing');
		if (reasons.length) touched.push({ id: entry.id, file: entry.file, line: entry.line, reasons });
	}
	return touched;
}

export function findTouchedOpenItems(repoDir, backlogPath, changedFiles = undefined) {
	if (!fs.existsSync(backlogPath)) return [];
	const scan = scanBacklogAnchors(repoDir, backlogPath);
	if (scan.length === 0) return [];
	const changed = changedFiles === undefined ? gitChangedFiles(repoDir) : changedFiles;
	return filterTouched(scan, changed);
}

function runSelftest() {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-fp-'));
	try {
		const orig = [
			'export function checkAuth(req) {',
			'  const token = req.headers.auth;',
			'  return token === "hardcoded";',
			'}',
		].join('\n');
		fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
		fs.writeFileSync(path.join(tmp, 'src', 'auth.js'), orig);

		const fp1 = computeLineFingerprint('src/auth.js', orig.split('\n'), 3);
		if (!fp1 || !/^fp:[0-9a-f]{8}$/.test(fp1.fp) || fp1.symbol !== 'checkAuth') {
			throw new Error(`unexpected fingerprint: ${JSON.stringify(fp1)}`);
		}

		// Shift line 3 down to line 6 by inserting 3 comment lines above
		const shifted = [
			'// added header 1',
			'// added header 2',
			'// added header 3',
			...orig.split('\n'),
		].join('\n');
		const moved = relocateLine('src/auth.js', shifted.split('\n'), fp1.fp, 3);
		if (moved.status !== 'shifted' || moved.line !== 6) {
			throw new Error(`expected shifted to line 6, got ${JSON.stringify(moved)}`);
		}

		// Replace vulnerable line -> must detect vanished anchor
		const fixed = shifted.replace('return token === "hardcoded";', 'return verifyJwt(token);');
		const gone = relocateLine('src/auth.js', fixed.split('\n'), fp1.fp, 3);
		if (gone.status !== 'vanished') {
			throw new Error(`expected vanished after fix, got ${JSON.stringify(gone)}`);
		}

		// End-to-end scanBacklogAnchors (including path traversal rejection; IC-250)
		fs.writeFileSync(path.join(tmp, 'src', 'auth.js'), shifted);
		const outside = path.join(os.tmpdir(), `ic-fp-outside-${process.pid}.js`);
		fs.writeFileSync(outside, 'export function secretFn() { return 1; }\n');
		const relOut = `../${path.basename(outside)}`;
		const backlog = [
			'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
			'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
			`| IC-001 | P0 | 12.0 | Security | Hardcoded token | src/auth.js:3; ${fp1.fp}; std: CWE-798; goal: baseline safety | S | proposed | 001 |`,
			'| IC-002 | P2 | 2.0 | Security | Missing file ref | src/gone.js:10; std: none: judgement; goal: none | S | proposed | 001 |',
			`| IC-003 | P1 | 6.0 | Security | Traversal ref | ${relOut}:1; std: CWE-22; goal: baseline safety | S | proposed | 001 |`,
		].join('\n');
		const bp = path.join(tmp, 'BACKLOG.md');
		fs.writeFileSync(bp, backlog);
		let scan;
		try {
			scan = scanBacklogAnchors(tmp, bp);
		} finally {
			fs.rmSync(outside, { force: true });
		}
		if (scan.length !== 3 || scan[0].status !== 'shifted' || scan[0].line !== 6 || scan[1].status !== 'missing-file' || scan[2].status !== 'outside-repo' || scan[2].symbol) {
			throw new Error(`unexpected scan result: ${JSON.stringify(scan)}`);
		}
		const touched = filterTouched(scan, new Set(['src/auth.js']));
		const t1 = JSON.stringify(touched.map((t) => [t.id, t.reasons]));
		if (t1 !== JSON.stringify([['IC-001', ['edited']], ['IC-002', ['anchor file missing']]])) {
			throw new Error(`unexpected touched result: ${t1}`);
		}
		const t2 = filterTouched([{ id: 'IC-009', file: 'x.js', line: 1, status: 'vanished' }], null);
		if (t2.length !== 1 || JSON.stringify(t2[0].reasons) !== JSON.stringify(['anchor vanished'])) {
			throw new Error(`unexpected vanished touched result: ${JSON.stringify(t2)}`);
		}
		const foundTouched = findTouchedOpenItems(tmp, bp, new Set(['src/auth.js']));
		if (JSON.stringify(foundTouched.map((t) => [t.id, t.reasons])) !== t1) {
			throw new Error(`unexpected findTouchedOpenItems result: ${JSON.stringify(foundTouched)}`);
		}
		if (findTouchedOpenItems(tmp, path.join(tmp, 'missing-backlog.md')).length !== 0) {
			throw new Error('expected empty list when BACKLOG.md is missing');
		}

		// Directory / size-cap anchor guards (IC-285)
		fs.mkdirSync(path.join(tmp, 'src', 'dir.js'), { recursive: true });
		fs.writeFileSync(path.join(tmp, 'src', 'huge.js'), 'x'.repeat(500));
		const bpGuard = path.join(tmp, 'BACKLOG-GUARD.md');
		fs.writeFileSync(bpGuard, [
			'| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |',
			'|----|-----|-------|-----------|-------|----------|--------|--------|-------|',
			'| IC-010 | P1 | 6.0 | Stability | Dir anchor | src/dir.js:1; std: none: judgement; goal: none | S | proposed | 001 |',
			'| IC-011 | P1 | 6.0 | Stability | Huge anchor | src/huge.js:1; std: none: judgement; goal: none | S | proposed | 001 |',
			`| IC-012 | P1 | 6.0 | Stability | Valid anchor | src/auth.js:6; ${fp1.fp}; std: none: judgement; goal: none | S | proposed | 001 |`,
		].join('\n'));
		const guardScan = scanBacklogAnchors(tmp, bpGuard, { maxBytes: 300 });
		if (guardScan.length !== 3 || guardScan[0].status !== 'not-a-file' || guardScan[1].status !== 'file-too-large' || guardScan[2].status !== 'anchored') {
			throw new Error(`unexpected directory/size guard scan: ${JSON.stringify(guardScan)}`);
		}

		// Single-anchor hashing & MEMORIES.md stale-anchor check (IC-289)
		const hValid = hashSingleAnchor(tmp, 'src/auth.js:6');
		const hOob = hashSingleAnchor(tmp, 'src/auth.js:999');
		const hTrav = hashSingleAnchor(tmp, '../secret.js:1');
		if (!hValid.ok || hValid.fp !== fp1.fp || hValid.symbol !== 'checkAuth' || hOob.ok || hOob.status !== 'line-out-of-range' || hTrav.ok || hTrav.status !== 'outside-repo') {
			throw new Error(`unexpected hashSingleAnchor results: ${JSON.stringify({ hValid, hOob, hTrav })}`);
		}
		fs.writeFileSync(path.join(tmp, 'src', 'mem.js'), 'export function stableFn() {\n  return 42;\n}\n');
		const memOkFp = computeLineFingerprint('src/mem.js', ['export function stableFn() {', '  return 42;', '}', ''], 2).fp;
		const memPath = path.join(tmp, 'MEMORIES.md');
		fs.writeFileSync(memPath, [
			'| ID | Scope (path or dimension) | Anchor | Fingerprint | Rationale | Confirmed | Status |',
			'|----|---------------------------|--------|-------------|-----------|-----------|--------|',
			`| MEM-001 | Stability | \`src/mem.js:2\` | \`${memOkFp}\` | intentional constant | 2026-12-22 | \`active\` |`,
			`| MEM-002 | Security | src/auth.js:3 | ${fp1.fp} | shifted auth line | 2026-12-22 | active |`,
			'| MEM-003 | Security | src/auth.js:7 | fp:00000000 | modified code hash | 2026-12-22 | active |',
			`| MEM-004 | Stability | src/mem.js:2 | ${memOkFp} | retired entry | 2026-12-22 | retired |`,
		].join('\n'));
		const memScan = scanMemoriesAnchors(tmp, memPath);
		if (
			memScan.length !== 3
			|| memScan[0].id !== 'MEM-001' || memScan[0].stale !== false || memScan[0].status !== 'anchored'
			|| memScan[1].id !== 'MEM-002' || memScan[1].stale !== false || memScan[1].status !== 'shifted'
			|| memScan[2].id !== 'MEM-003' || memScan[2].stale !== true || memScan[2].status !== 'vanished'
		) {
			throw new Error(`unexpected scanMemoriesAnchors result: ${JSON.stringify(memScan)}`);
		}
		const cliOk = parseCliArgs(['--backlog', 'b.md', '--touched']);
		const cliMem = parseCliArgs(['--memories']);
		if (cliOk.backlogPath !== 'b.md' || !cliOk.touched || !cliMem.memories || cliMem.memoriesPath !== null) {
			throw new Error(`unexpected parseCliArgs: ${JSON.stringify({ cliOk, cliMem })}`);
		}
		if (!parseCliArgs(['--help']).help) throw new Error('expected --help');
		for (const bad of [['--bogus'], ['--backlog'], ['--anchor'], ['--anchor', '--touched'], ['extra']]) {
			let threw = false;
			try { parseCliArgs(bad); } catch { threw = true; }
			if (!threw) throw new Error(`expected parseCliArgs to reject ${JSON.stringify(bad)}`);
		}
		const dirBacklog = path.join(tmp, 'dir-backlog');
		fs.mkdirSync(dirBacklog, { recursive: true });
		let dirErr = '';
		try { scanBacklogAnchors(tmp, dirBacklog); } catch (e) { dirErr = e?.code || e?.message || ''; }
		if (dirErr !== 'EISDIR') throw new Error(`expected EISDIR on directory backlog, got ${dirErr}`);

		// IC-332: CLI subprocess error-path checks (missing --backlog, oversized BACKLOG)
		const selfPath = fileURLToPath(import.meta.url);
		const missCli = spawnSync(process.execPath, [selfPath, '--backlog', path.join(tmp, 'missing.md')], { encoding: 'utf8' });
		if (missCli.status !== 1 || !missCli.stderr.includes('error:')) {
			throw new Error(`expected exit 1 on missing --backlog, got status=${missCli.status} stderr=${missCli.stderr}`);
		}
		const bigBacklog = path.join(tmp, 'big-backlog.md');
		fs.writeFileSync(bigBacklog, 'x'.repeat(MAX_ANCHOR_FILE_BYTES + 1));
		const bigCli = spawnSync(process.execPath, [selfPath, '--backlog', bigBacklog], { encoding: 'utf8' });
		if (bigCli.status !== 1 || !bigCli.stderr.includes('error:') || /\n\s+at /.test(bigCli.stderr)) {
			throw new Error(`expected clean exit 1 without stack trace on oversized backlog, got status=${bigCli.status} stderr=${bigCli.stderr}`);
		}
		console.log('fingerprint-backlog selftest OK: symbol+line hash, shift relocation, vanish detection, missing-file scan, traversal block, touched filter, memories/anchor');
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
}

const FP_USAGE = 'usage: node scripts/fingerprint-backlog.mjs [--backlog <path>] [--touched] [--memories [<path>]] [--anchor <file:line>] [--selftest] [--help]';

export function parseCliArgs(args) {
	const opts = { backlogPath: null, touched: false, memories: false, memoriesPath: null, anchor: null, selftest: false, help: false };
	const requireVal = (flag, idx) => {
		const v = args[idx + 1];
		if (!v || v.startsWith('-')) throw new Error(`option ${flag} requires a value`);
		return v;
	};
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--selftest') opts.selftest = true;
		else if (a === '-h' || a === '--help') opts.help = true;
		else if (a === '--touched') opts.touched = true;
		else if (a === '--backlog') { opts.backlogPath = requireVal(a, i); i++; }
		else if (a === '--anchor') { opts.anchor = requireVal(a, i); i++; }
		else if (a === '--memories') {
			opts.memories = true;
			if (args[i + 1] && !args[i + 1].startsWith('-')) opts.memoriesPath = args[++i];
		} else if (a.startsWith('-')) throw new Error(`unknown option: ${a}`);
		else throw new Error(`unexpected argument: ${a}`);
	}
	return opts;
}

function main() {
	let opts;
	try {
		opts = parseCliArgs(process.argv.slice(2));
	} catch (err) {
		process.stderr.write(`error: ${err.message}\n${FP_USAGE}\n`);
		process.exit(2);
	}
	if (opts.help) {
		console.log(FP_USAGE);
		return;
	}
	if (opts.selftest) {
		runSelftest();
		return;
	}
	const repoDir = process.cwd();
	if (opts.anchor !== null) {
		const res = hashSingleAnchor(repoDir, opts.anchor);
		if (!res.ok) {
			process.stderr.write(`error: ${res.error}\n`);
			process.exit(res.status === 'invalid-anchor' ? 2 : 1);
		}
		console.log(JSON.stringify(res, null, 2));
		return;
	}
	try {
		if (opts.memories) {
			const memPath = opts.memoriesPath
				? path.resolve(opts.memoriesPath)
				: path.resolve(process.env.IC_STATE_DIR || path.join(repoDir, 'docs', 'improvement'), 'MEMORIES.md');
			if (!fs.existsSync(memPath)) {
				process.stderr.write(`error: MEMORIES.md not found at ${memPath}\n`);
				process.exit(1);
			}
			console.log(JSON.stringify(scanMemoriesAnchors(repoDir, memPath), null, 2));
			return;
		}
		const backlogPath = opts.backlogPath
			? path.resolve(opts.backlogPath)
			: path.resolve(process.env.IC_STATE_DIR || path.join(repoDir, 'docs', 'improvement'), 'BACKLOG.md');
		if (!fs.existsSync(backlogPath)) {
			process.stderr.write(`error: BACKLOG.md not found at ${backlogPath}\n`);
			process.exit(1);
		}
		if (opts.touched) {
			const changed = gitChangedFiles(repoDir);
			if (!changed) process.stderr.write('warning: git diff unavailable; showing vanished anchors only\n');
			const touched = findTouchedOpenItems(repoDir, backlogPath, changed);
			if (!touched.length) {
				console.log('no open items touched');
			} else {
				for (const t of touched) console.log(`${t.id} ${t.file}:${t.line} (${t.reasons.join(', ')})`);
			}
			return;
		}
		const report = scanBacklogAnchors(repoDir, backlogPath);
		console.log(JSON.stringify(report, null, 2));
	} catch (err) {
		process.stderr.write(`error: ${err?.message || err}\n`);
		process.exit(1);
	}
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main();
}
