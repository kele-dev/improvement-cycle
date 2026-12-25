#!/usr/bin/env node
// Selftest suite for scripts/backlog-mcp.mjs (extracted from server file; IC-175).
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SERVER_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "backlog-mcp.mjs");

export function runBacklogMcpSelftest({
  parseBacklog,
  openItems,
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
  const open = openItems(all);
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
  const p = spawnSync(process.execPath, [SERVER_PATH], { input: feed, encoding: "utf8", timeout: 20000 });
  let out = [];
  try { out = (p.stdout || "").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { /* leave empty */ }
  const errOk = bad.every((b) => b.error?.code === -32600)
    && out.length === 5 && out[0].error?.code === -32600 && out[0].id === null && out[1].error?.code === -32700
    && out[2].error?.code === -32601 && Boolean(out[3].error || out[3].result?.isError)
    && out[4].result?.tools?.[0]?.name === "list_open_items";
  const init = handle({ jsonrpc: "2.0", id: 3, method: "initialize", params: { protocolVersion: "evil-x" } });
  const badPri = handle({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_open_items", arguments: { priority: "P9" } } }, () => all);
  const protoPri = handle({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "list_open_items", arguments: { priority: "toString" } } }, () => all);
  const badArgs = handle({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "list_open_items", arguments: "P0" } }, () => all);
  const leak = handle({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "list_open_items", arguments: {} } }, () => { throw new Error("ENOENT C:\\secret\\path"); });
  const hyg = init.result.protocolVersion === PROTOCOLS[0] && badPri.error?.code === -32602
    && protoPri.error?.code === -32602 && badArgs.error?.code === -32602
    && !leak.result.content[0].text.includes("secret") && parseBacklog("| IC-009 | P1 | 1 |").length === 0
    && openItems(parseBacklog("| IC-010 | P1 | 5.0 | Stability | Blocked reason | x.js:1 | S | blocked (unverified: no runner) | 001 |\n## ArchiveNotes\n| IC-011 | P2 | 2.0 | Stability | After non-archive heading | y.js:2 | S | proposed | 001 |")).length === 2;
  const mk = (code, message) => () => { const e = new Error(message || "x"); if (code) e.code = code; throw e; };
  const msgOf = (f) => handle({ jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "list_open_items", arguments: {} } }, f).result.content[0].text;
  const hasMsg = (t, pref) => typeof t === "string" && t.startsWith(pref) && t.includes("IC_STATE_DIR") && !t.includes("secret");
  const msgs = hasMsg(msgOf(mk("ENOENT", "ENOENT C:\\secret\\p")), "BACKLOG.md not found in the state directory")
    && hasMsg(msgOf(mk("EACCES")), "permission denied reading BACKLOG.md")
    && hasMsg(msgOf(mk("EIO")), "cannot read BACKLOG.md")
    && hasMsg(msgOf(mk(null, "file too large")), "cannot read BACKLOG.md (file too large");
  const longIn = "x".repeat(MAX_LINE + 10) + "\n" + JSON.stringify({ jsonrpc: "2.0", id: 12, method: "ping" }) + "\n";
  const lp = spawnSync(process.execPath, [SERVER_PATH], { input: longIn, encoding: "utf8", timeout: 20000, maxBuffer: 1 << 26 });
  let lo = [];
  try { lo = (lp.stdout || "").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { /* leave empty */ }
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
  const longOk = lo.length === 2 && lo[0].error?.code === -32600 && lo[1].result !== undefined && streamCapOk;
  const lim = (v) => handle({ jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "list_open_items", arguments: { limit: v } } }, () => all);
  const limOk = [0, -5, 51, "x", 1.5, null].every((v) => lim(v).error?.code === -32602)
    && JSON.parse(lim(undefined).result.content[0].text).length === 2
    && JSON.parse(lim(1).result.content[0].text).length === 1 && JSON.parse(lim(10).result.content[0].text).length === 2;
  const tmp = mkdtempSync(join(tmpdir(), "bmcp-"));
  let real = false;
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
    const run = () => {
      const q = spawnSync(process.execPath, [SERVER_PATH], { input: callIn, encoding: "utf8", timeout: 20000, env: { ...process.env, IC_STATE_DIR: process.env.IC_STATE_DIR } });
      try { return JSON.parse((q.stdout || "").split("\n").filter(Boolean)[0]).result; } catch { return null; }
    };
    const okRes = run();
    const rpcOk = Boolean(okRes) && !okRes.isError && JSON.parse(okRes.content[0].text).length === 2;
    const e2eStateDir = join(tmp, "e2e", "docs", "improvement");
    mkdirSync(join(e2eStateDir, "cycles"), { recursive: true });
    writeFileSync(join(e2eStateDir, "BACKLOG.md"), sample);
    writeFileSync(join(e2eStateDir, "GOALS.md"), "# Project goals\n## Targets\n| ID | Target | Kind | Verify / Signal | Status | Evidence |\n|---|---|---|---|---|---|\n| G1 | Tests pass | quality | npm test | met | ok |\n| G2 | Search API | capability | curl /search | unmet | pending |\n");
    writeFileSync(join(e2eStateDir, "cycles", "001-2020-01-01.md"), "# Improvement Cycle 001\n");
    const e2eCall = spawnSync(
      process.execPath,
      [SERVER_PATH],
      {
        input: JSON.stringify({ jsonrpc: "2.0", id: 31, method: "tools/call", params: { name: "next_steps", arguments: {} } }) + "\n",
        encoding: "utf8",
        timeout: 20000,
        env: { ...process.env, IC_STATE_DIR: e2eStateDir },
      },
    );
    let e2eRes = null;
    try { e2eRes = JSON.parse((e2eCall.stdout || "").split("\n").filter(Boolean)[0]).result; } catch { /* leave null */ }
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
    mkdirSync(join(tmp, "cycles", "001-2026-12-01.md"), { recursive: true });
    writeFileSync(join(tmp, "GOALS.md"), "# Project goals\n- Status: confirmed\n## Targets\n| G1 | Bad | badkind | sig | bogus | ev |\n");
    const dueErrCall = spawnSync(
      process.execPath,
      [SERVER_PATH],
      {
        input: JSON.stringify({ jsonrpc: "2.0", id: 29, method: "tools/call", params: { name: "next_steps", arguments: {} } }) + "\n",
        encoding: "utf8",
        timeout: 20000,
        env: { ...process.env, IC_STATE_DIR: tmp },
      },
    );
    let dueErrRes = null;
    try { dueErrRes = JSON.parse((dueErrCall.stdout || "").split("\n").filter(Boolean)[0]).result; } catch { /* leave null */ }
    const dueDiagOk = Boolean(dueErrRes) && !dueErrRes.isError && dueErrRes.structuredContent?.due === null
      && (dueErrCall.stderr || "").includes("backlog-mcp: due signal failed")
      && (dueErrCall.stderr || "").includes("backlog-mcp: goals validation failed")
      && !(dueErrCall.stderr || "").includes("badkind")
      && dueErrRes.structuredContent?.goals?.hasTargets === false;
    writeFileSync(join(tmp, "BACKLOG.md"), "x".repeat(MAX_BYTES + 1));
    const big = run();
    const bigOk = big?.isError === true && hasMsg(big.content[0].text, "cannot read BACKLOG.md (file too large");
    const dirState = join(tmp, "dir-state");
    mkdirSync(join(dirState, "BACKLOG.md"), { recursive: true });
    process.env.IC_STATE_DIR = dirState;
    const dirErr = run();
    const dirOk = dirErr?.isError === true && hasMsg(dirErr.content[0].text, "cannot read BACKLOG.md");
    process.env.IC_STATE_DIR = join(tmp, "missing");
    const miss = run();
    const missOk = miss?.isError === true && hasMsg(miss.content[0].text, "BACKLOG.md not found in the state directory");
    // IC-311: improvement://latest-cycle real file & missing error (no path leak)
    const cycRes = handle({ jsonrpc: "2.0", id: 251, method: "resources/read", params: { uri: "improvement://latest-cycle" } });
    const cycMissOk = cycRes.error?.code === -32603
      && cycRes.error.message.includes("latest cycle report")
      && !cycRes.error.message.includes(tmp);
    const cycOkCall = spawnSync(
      process.execPath,
      [SERVER_PATH],
      {
        input: JSON.stringify({ jsonrpc: "2.0", id: 252, method: "resources/read", params: { uri: "improvement://latest-cycle" } }) + "\n",
        encoding: "utf8",
        timeout: 20000,
        env: { ...process.env, IC_STATE_DIR: e2eStateDir },
      },
    );
    let cycOkParsed = null;
    try { cycOkParsed = JSON.parse((cycOkCall.stdout || "").split("\n").filter(Boolean)[0]); } catch { /* leave null */ }
    const cycRealOk = Boolean(cycOkParsed?.result?.contents?.[0]?.text?.includes("# Improvement Cycle 001")) && cycMissOk;
    real = rowsOk && rpcOk && nextE2eOk && dueDiagOk && bigOk && dirOk && missOk && cycRealOk;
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
