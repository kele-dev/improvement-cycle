#!/usr/bin/env node
// Selftest suite for scripts/backlog-mcp.mjs (extracted from server file; IC-175).
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rankOpenItems } from "../scripts/cycle-state.mjs";

const SERVER_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "backlog-mcp.mjs");

function runServerAsync(input, env, extraOpts = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SERVER_PATH], { env, ...extraOpts });
    const outChunks = [];
    const errChunks = [];
    let settled = false;
    const finish = (status) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout: Buffer.concat(outChunks).toString("utf8"),
        stderr: Buffer.concat(errChunks).toString("utf8"),
        status,
      });
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(null);
    }, 20000);
    child.stdout.on("data", (d) => outChunks.push(d));
    child.stderr.on("data", (d) => errChunks.push(d));
    child.on("error", () => finish(null));
    child.on("close", (code) => finish(code));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

export async function runBacklogMcpSelftest({
  parseBacklog,
  loadRows,
  handle,
  createLineProcessor,
  PROTOCOLS,
  MAX_BYTES,
  MAX_LINE,
}) {
  const sample = [
    "| ID | Pri | Score | Dimension | Title | Evidence | Effort | Status | Cycle |",
    "|----|-----|-------|-----------|-------|----------|--------|--------|-------|",
    "| IC-001 | P1 | 6.0 | Stability | Done item | a.md:1 | S | done | 001 |",
    "| IC-002 | P1 | 6.0 | Security | Open P1 | b.md:2 | S | proposed | 001 |",
    "| IC-003 | P0 | 9.0 | Stability | Open P0 | `a \\| b` c.md:3 | S | deferred | 001 |",
    "",
    "## Archive",
    "| IC-004 | P0 | 9.0 | Security | Archived open | d.md:4 | S | proposed | 001 |",
  ].join("\n");
  const all = parseBacklog(sample);
  const allWithArch = parseBacklog(sample, { includeArchive: true });
  const open = rankOpenItems(all);
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const call = handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_open_items", arguments: { priority: "P0" } } }, () => all);
  const getOk = handle({ jsonrpc: "2.0", id: 21, method: "tools/call", params: { name: "get_item", arguments: { id: "IC-003" } } }, () => all);
  const getArch = handle({ jsonrpc: "2.0", id: 210, method: "tools/call", params: { name: "get_item", arguments: { id: "IC-004" } } }, () => all, undefined, () => allWithArch);
  const getMiss = handle({ jsonrpc: "2.0", id: 22, method: "tools/call", params: { name: "get_item", arguments: { id: "IC-999" } } }, () => all);
  const getBad = handle({ jsonrpc: "2.0", id: 23, method: "tools/call", params: { name: "get_item", arguments: { id: "bad" } } }, () => all);
  const nextCall = handle(
    { jsonrpc: "2.0", id: 30, method: "tools/call", params: { name: "next_steps", arguments: {} } },
    () => all,
    undefined,
    undefined,
    () => ({ due: true, reasons: ["r"] }),
    () => [{ id: "IC-002", file: "b.md", line: 2, reasons: ["edited"] }],
  );
  const nextWithGoals = handle(
    { jsonrpc: "2.0", id: 32, method: "tools/call", params: { name: "next_steps", arguments: {} } },
    () => all,
    undefined,
    undefined,
    () => ({ due: false, reasons: ["ok"] }),
    () => [],
    () => ({ hasTargets: true, total: 2, met: 1, partial: 1, unmet: 0, openTargets: [{ id: "G2", target: "CSV export", kind: "capability", status: "partial" }] }),
  );
  const goalsMockOk = nextWithGoals.result?.structuredContent?.goals?.total === 2
    && nextWithGoals.result.structuredContent.goals.met === 1
    && nextWithGoals.result.structuredContent.goals.openTargets?.[0]?.id === "G2"
    && Boolean(list.result.tools[2]?.outputSchema?.properties?.goals);
  const nextOk = nextCall.result?.structuredContent?.untrustedData === true && nextCall.result.structuredContent.due === true
    && JSON.stringify(nextCall.result.structuredContent.reasons) === '["r"]'
    && nextCall.result.structuredContent.items.length === Math.min(3, open.length)
    && nextCall.result.structuredContent.items[0].id === open[0].id
    && nextCall.result.structuredContent.touched?.length === 1
    && nextCall.result.structuredContent.touched[0].id === "IC-002"
    && Boolean(list.result.tools[2]?.outputSchema?.properties?.touched)
    && goalsMockOk;
  const good = all.length === 3 && allWithArch.length === 4 && open.length === 2 && open[0].id === "IC-003" && open[0].evidence.includes("c.md:3")
    && list.result.tools.length === 3 && list.result.tools[2].name === "next_steps"
    && list.result.tools[0].name === "list_open_items" && list.result.tools[1].name === "get_item"
    && nextOk
    && Boolean(list.result.tools[0].outputSchema && list.result.tools[1].outputSchema)
    && JSON.parse(call.result.content[0].text).length === 1
    && call.result.content[1]?.text?.includes("[UNTRUSTED_STATE_DATA]")
    && call.result.structuredContent?.untrustedData === true && call.result.structuredContent.items.length === 1
    && JSON.parse(getOk.result.content[0].text).id === "IC-003"
    && getOk.result.content[1]?.text?.includes("[UNTRUSTED_STATE_DATA]")
    && getOk.result.structuredContent?.untrustedData === true && getOk.result.structuredContent.item.id === "IC-003"
    && getArch.result.structuredContent?.item?.id === "IC-004"
    && getMiss.result?.isError === true && getBad.error?.code === -32602;
  const resList = handle({ jsonrpc: "2.0", id: 24, method: "resources/list" });
  const resRead = handle({ jsonrpc: "2.0", id: 25, method: "resources/read", params: { uri: "improvement://goals" } }, () => all, (f) => `# ${f}`);
  const resCycle = handle({ jsonrpc: "2.0", id: 250, method: "resources/read", params: { uri: "improvement://latest-cycle" } }, () => all, (f) => `# ${f}`);
  const resBad = handle({ jsonrpc: "2.0", id: 26, method: "resources/read", params: { uri: "improvement://nope" } }, () => all, () => "");
  const resOk = resList.result?.resources?.length === 3
    && resRead.result?.contents?.[0]?.text === "# GOALS.md"
    && resCycle.result?.contents?.[0]?.text === "# LATEST_CYCLE"
    && resBad.error?.code === -32602;
  const bad = [handle(null), handle([]), handle(5), handle("x")];
  const feed = [
    "null", "garbage{", JSON.stringify({ jsonrpc: "2.0", id: 7, method: "nope" }),
    JSON.stringify({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "nope" } }),
    JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list" }),
  ].join("\n") + "\n";
  const feedPromise = runServerAsync(feed, process.env);
  const init = handle({ jsonrpc: "2.0", id: 3, method: "initialize", params: { protocolVersion: "evil-x" } });
  const badPri = handle({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_open_items", arguments: { priority: "P9" } } }, () => all);
  const protoPri = handle({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "list_open_items", arguments: { priority: "toString" } } }, () => all);
  const badArgs = handle({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "list_open_items", arguments: "P0" } }, () => all);
  const leak = handle({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "list_open_items", arguments: {} } }, () => { throw new Error("ENOENT C:\\secret\\path"); });
  const hyg = init.result.protocolVersion === PROTOCOLS[0] && badPri.error?.code === -32602
    && protoPri.error?.code === -32602 && badArgs.error?.code === -32602
    && !leak.result.content[0].text.includes("secret") && parseBacklog("| IC-009 | P1 | 1 |").length === 0
    && rankOpenItems(parseBacklog("| IC-010 | P1 | 5.0 | Stability | Blocked reason | x.js:1 | S | blocked (unverified: no runner) | 001 |\n## ArchiveNotes\n| IC-011 | P2 | 2.0 | Stability | After non-archive heading | y.js:2 | S | proposed | 001 |")).length === 2;
  const mk = (code, message) => () => { const e = new Error(message || "x"); if (code) e.code = code; throw e; };
  const msgOf = (f) => handle({ jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "list_open_items", arguments: {} } }, f).result.content[0].text;
  const hasMsg = (t, pref) => typeof t === "string" && t.startsWith(pref) && t.includes("IC_STATE_DIR") && !t.includes("secret");
  const msgs = hasMsg(msgOf(mk("ENOENT", "ENOENT C:\\secret\\p")), "BACKLOG.md not found in the state directory")
    && hasMsg(msgOf(mk("EACCES")), "permission denied reading BACKLOG.md")
    && hasMsg(msgOf(mk("EIO")), "cannot read BACKLOG.md")
    && hasMsg(msgOf(mk(null, "file too large")), "cannot read BACKLOG.md (file too large");
  const longIn = "x".repeat(MAX_LINE + 10) + "\n" + JSON.stringify({ jsonrpc: "2.0", id: 12, method: "ping" }) + "\n";
  const longPromise = runServerAsync(longIn, process.env);
  const seenLines = [];
  let tooLongCount = 0;
  const lpStream = createLineProcessor((l) => seenLines.push(l), () => { tooLongCount++; }, 20);
  lpStream.push("a".repeat(10));
  lpStream.push("b".repeat(10));
  const beforeOverflow = tooLongCount === 0;
  lpStream.push("c");
  const onOverflowPreNewline = tooLongCount === 1;
  lpStream.push("d".repeat(30) + "\n");
  lpStream.push("{}\n");
  lpStream.end();
  const streamCapOk = beforeOverflow && onOverflowPreNewline && tooLongCount === 1
    && seenLines.length === 1 && seenLines[0] === "{}";
  const lim = (v) => handle({ jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "list_open_items", arguments: { limit: v } } }, () => all);
  const limOk = [0, -5, 51, "x", 1.5, null].every((v) => lim(v).error?.code === -32602)
    && JSON.parse(lim(undefined).result.content[0].text).length === 2
    && JSON.parse(lim(1).result.content[0].text).length === 1 && JSON.parse(lim(10).result.content[0].text).length === 2;
  const tmp = mkdtempSync(join(tmpdir(), "bmcp-"));
  let real = false;
  let errOk = false;
  let longOk = false;
  const prevDir = process.env.IC_STATE_DIR;
  try {
    process.env.IC_STATE_DIR = tmp;
    writeFileSync(join(tmp, "BACKLOG.md"), sample);
    const r1 = loadRows();
    const r2 = loadRows();
    writeFileSync(join(tmp, "BACKLOG.md"), sample.replace("## Archive", "| IC-005 | P2 | 2.0 | Security | Extra | e.md:5 | S | proposed | 001 |\n## Archive"));
    const r3 = loadRows();
    writeFileSync(join(tmp, "BACKLOG.md"), sample);
    const rowsOk = r1.length === 3 && r1 === r2 && r3 !== r1 && r3.length === 4;

    const callIn = JSON.stringify({ jsonrpc: "2.0", id: 20, method: "tools/call", params: { name: "list_open_items", arguments: {} } }) + "\n";
    const parseFirstResult = (proc) => {
      try { return JSON.parse((proc.stdout || "").split("\n").filter(Boolean)[0]).result; } catch { return null; }
    };

    const e2eStateDir = join(tmp, "e2e", "docs", "improvement");
    mkdirSync(join(e2eStateDir, "cycles"), { recursive: true });
    writeFileSync(join(e2eStateDir, "BACKLOG.md"), sample);
    writeFileSync(join(e2eStateDir, "GOALS.md"), "# Project goals\n## Targets\n| ID | Target | Kind | Verify / Signal | Status | Evidence |\n|---|---|---|---|---|---|\n| G1 | Tests pass | quality | npm test | met | ok |\n| G2 | Search API | capability | curl /search | unmet | pending |\n");
    writeFileSync(join(e2eStateDir, "cycles", "001-2020-01-01.md"), "# Improvement Cycle 001\n");
    const e2eCombinedIn = [
      JSON.stringify({ jsonrpc: "2.0", id: 31, method: "tools/call", params: { name: "next_steps", arguments: {} } }),
      JSON.stringify({ jsonrpc: "2.0", id: 252, method: "resources/read", params: { uri: "improvement://latest-cycle" } }),
    ].join("\n") + "\n";

    const dueStateDir = join(tmp, "due-state");
    mkdirSync(join(dueStateDir, "cycles", "001-2026-12-01.md"), { recursive: true });
    writeFileSync(join(dueStateDir, "BACKLOG.md"), sample);
    writeFileSync(join(dueStateDir, "GOALS.md"), "# Project goals\n- Status: confirmed\n## Targets\n| G1 | Bad | badkind | sig | bogus | ev |\n");

    const bigStateDir = join(tmp, "big-state");
    mkdirSync(bigStateDir, { recursive: true });
    writeFileSync(join(bigStateDir, "BACKLOG.md"), "x".repeat(MAX_BYTES + 1));

    const dirState = join(tmp, "dir-state");
    mkdirSync(join(dirState, "BACKLOG.md"), { recursive: true });

    const cycRes = handle({ jsonrpc: "2.0", id: 251, method: "resources/read", params: { uri: "improvement://latest-cycle" } });
    const cycMissOk = cycRes.error?.code === -32603
      && cycRes.error.message.includes("latest cycle report")
      && !cycRes.error.message.includes(tmp);

    const [p, lp, okCall, e2eCall, dueErrCall, bigCall, dirCall, missCall] = await Promise.all([
      feedPromise,
      longPromise,
      runServerAsync(callIn, { ...process.env, IC_STATE_DIR: tmp }),
      runServerAsync(e2eCombinedIn, { ...process.env, IC_STATE_DIR: e2eStateDir }),
      runServerAsync(JSON.stringify({ jsonrpc: "2.0", id: 29, method: "tools/call", params: { name: "next_steps", arguments: {} } }) + "\n", { ...process.env, IC_STATE_DIR: dueStateDir }),
      runServerAsync(callIn, { ...process.env, IC_STATE_DIR: bigStateDir }),
      runServerAsync(callIn, { ...process.env, IC_STATE_DIR: dirState }),
      runServerAsync(callIn, { ...process.env, IC_STATE_DIR: join(tmp, "missing") }),
    ]);

    let out = [];
    try { out = (p.stdout || "").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { /* leave empty */ }
    errOk = bad.every((b) => b.error?.code === -32600)
      && out.length === 5 && out[0].error?.code === -32600 && out[0].id === null && out[1].error?.code === -32700
      && out[2].error?.code === -32601 && Boolean(out[3].error || out[3].result?.isError)
      && out[4].result?.tools?.[0]?.name === "list_open_items";

    let lo = [];
    try { lo = (lp.stdout || "").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { /* leave empty */ }
    longOk = lo.length === 2 && lo[0].error?.code === -32600 && lo[1].result !== undefined && streamCapOk;

    const okRes = parseFirstResult(okCall);
    const rpcOk = Boolean(okRes) && !okRes.isError && JSON.parse(okRes.content[0].text).length === 2;

    let e2eLines = [];
    try { e2eLines = (e2eCall.stdout || "").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { /* leave empty */ }
    const e2eRes = e2eLines[0]?.result || null;
    const cycOkParsed = e2eLines[1] || null;
    const nextE2eOk = Boolean(e2eRes) && !e2eRes.isError
      && e2eRes.structuredContent?.untrustedData === true
      && e2eRes.structuredContent?.due === true
      && e2eRes.structuredContent?.items?.length === 2
      && e2eRes.structuredContent?.touched?.some((t) => t.id === "IC-002" && t.reasons.includes("anchor file missing"))
      && e2eRes.structuredContent?.goals?.hasTargets === true
      && e2eRes.structuredContent.goals.total === 2
      && e2eRes.structuredContent.goals.met === 1
      && e2eRes.structuredContent.goals.openTargets?.[0]?.id === "G2"
      && Boolean(e2eRes.content?.[1]?.text?.includes("[UNTRUSTED_STATE_DATA]"));

    const dueErrRes = parseFirstResult(dueErrCall);
    const dueDiagOk = Boolean(dueErrRes) && !dueErrRes.isError && dueErrRes.structuredContent?.due === null
      && (dueErrCall.stderr || "").includes("backlog-mcp: due signal failed")
      && (dueErrCall.stderr || "").includes("backlog-mcp: goals validation failed")
      && !(dueErrCall.stderr || "").includes("badkind")
      && dueErrRes.structuredContent?.goals?.hasTargets === false;

    const big = parseFirstResult(bigCall);
    const bigOk = big?.isError === true && hasMsg(big.content[0].text, "cannot read BACKLOG.md (file too large");
    const dirErr = parseFirstResult(dirCall);
    const dirOk = dirErr?.isError === true && hasMsg(dirErr.content[0].text, "cannot read BACKLOG.md");
    const miss = parseFirstResult(missCall);
    const missOk = miss?.isError === true && hasMsg(miss.content[0].text, "BACKLOG.md not found in the state directory");
    const cycRealOk = Boolean(cycOkParsed?.result?.contents?.[0]?.text?.includes("# Improvement Cycle 001")) && cycMissOk;
    let symlinkReaderOk = true;
    try {
      const victim = join(tmp, "symlink-secret.txt");
      writeFileSync(victim, "# SECRET\n");
      const symState = join(tmp, "sym-backlog-state");
      mkdirSync(symState, { recursive: true });
      let linked = false;
      try { symlinkSync(victim, join(symState, "BACKLOG.md"), "file"); linked = true; } catch { /* restricted Windows symlink privilege */ }
      if (linked) {
        const r = await runServerAsync(callIn, { ...process.env, IC_STATE_DIR: symState });
        const parsed = parseFirstResult(r);
        symlinkReaderOk = parsed?.isError === true && (parsed.content?.[0]?.text || "").includes("symlink")
          && !(`${r.stdout}${r.stderr}`).includes("SECRET");
      }
      if (symlinkReaderOk) {
        const symLatest = join(tmp, "sym-latest-state");
        mkdirSync(join(symLatest, "cycles"), { recursive: true });
        writeFileSync(join(symLatest, "BACKLOG.md"), sample);
        let latestLinked = false;
        try { symlinkSync(victim, join(symLatest, "cycles", "001-2020-01-01.md"), "file"); latestLinked = true; } catch { /* restricted Windows symlink privilege */ }
        if (latestLinked) {
          const rpc = JSON.stringify({ jsonrpc: "2.0", id: 260, method: "resources/read", params: { uri: "improvement://latest-cycle" } }) + "\n";
          const r = await runServerAsync(rpc, { ...process.env, IC_STATE_DIR: symLatest });
          let resp = null;
          try { resp = JSON.parse((r.stdout || "").split("\n").filter(Boolean)[0]); } catch { /* leave null */ }
          symlinkReaderOk = resp?.error?.code === -32603 && !(`${r.stdout}${r.stderr}`).includes("SECRET");
        }
      }
    } catch (e) {
      if (!["EPERM", "EACCES", "EEXIST"].includes(e.code)) throw e;
      symlinkReaderOk = true;
    }
    real = rowsOk && rpcOk && nextE2eOk && dueDiagOk && bigOk && dirOk && missOk && cycRealOk && symlinkReaderOk;
  } finally {
    if (prevDir === undefined) delete process.env.IC_STATE_DIR; else process.env.IC_STATE_DIR = prevDir;
    rmSync(tmp, { recursive: true, force: true });
  }
  const ok2 = good && resOk && errOk && hyg && msgs && longOk && limOk && real;
  console.log(ok2 ? `selftest OK: ${open.length} open of ${all.length} rows, error paths handled` : "selftest FAILED");
  process.exit(ok2 ? 0 : 1);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  import("../scripts/backlog-mcp.mjs").then((deps) => runBacklogMcpSelftest(deps));
}
