import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { auditCopy, compareCopy, renderAuditHtml, renderAuditSarif, renderDiffHtml } from "../src/index.js";

const CLI_PATH = path.resolve("dist/src/cli.js");

test("HTML renderer neutralizes XSS payloads in copy, facts, and titles", () => {
  const xss = `Seamless copy </script><script>window.__PWNED__=1</script><img src=x onerror=alert(1)> 10x faster`;
  const report = auditCopy({
    text: xss,
    sourceKind: "text",
    facts: [`Fact </script><script>alert("f")</script>`],
  });
  const html = renderAuditHtml(report, `Title <script>alert("t")</script>`);
  assert.ok(!html.includes("<script>alert("));
  assert.ok(!html.includes("<script>window.__PWNED__"));
  assert.ok(!html.includes("<img src=x onerror="));
  assert.ok(html.includes("\\u003c/script\\u003e"));

  const diffHtml = renderDiffHtml(compareCopy({ text: xss, sourceKind: "text" }, { text: "Clean text." }, "XSS Diff"));
  assert.ok(!diffHtml.includes("<script>window.__PWNED__"));
});

test("CLI audit, diff, exit codes, and HTML output work end-to-end", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-cli-"));
  try {
    const beforePath = path.join(tmp, "before.md");
    const afterPath = path.join(tmp, "after.md");
    const factsPath = path.join(tmp, "facts.txt");
    const htmlPath = path.join(tmp, "redline.html");

    fs.writeFileSync(beforePath, "Unlock seamless synergy with 10x faster speed and 100% guaranteed results!", "utf8");
    fs.writeFileSync(afterPath, "Indexes 2GB of logs locally in 40ms.", "utf8");
    fs.writeFileSync(factsPath, "Indexes 2GB of logs locally in 40ms\n", "utf8");

    // 1. Audit bad file -> exit 1 on block
    const failRun = spawnSync(process.execPath, [CLI_PATH, "audit", beforePath, "--facts", factsPath, "--json"], {
      encoding: "utf8",
    });
    assert.equal(failRun.status, 1);
    const parsedAudit = JSON.parse(failRun.stdout);
    assert.ok(parsedAudit.counts.block >= 2);

    // 2. Audit clean file -> exit 0
    const passRun = spawnSync(process.execPath, [CLI_PATH, "audit", afterPath, "--facts", factsPath, "--json"], {
      encoding: "utf8",
    });
    assert.equal(passRun.status, 0);
    const parsedClean = JSON.parse(passRun.stdout);
    assert.equal(parsedClean.scores.shippable, true);

    // 3. Diff command generates interactive HTML and exits 0
    const diffRun = spawnSync(
      process.execPath,
      [CLI_PATH, "diff", beforePath, afterPath, "--facts", factsPath, "--html", htmlPath, "--json"],
      { encoding: "utf8" }
    );
    assert.equal(diffRun.status, 0);
    assert.ok(fs.existsSync(htmlPath));
    const html = fs.readFileSync(htmlPath, "utf8");
    assert.ok(html.includes("Side-by-Side Redline"));
    assert.ok(html.includes("window.__COPY_UNSLOP_TEXT__"));

    // 4. Invalid locale -> exit 2
    const badFlag = spawnSync(process.execPath, [CLI_PATH, "audit", afterPath, "--locale", "fr"], {
      encoding: "utf8",
    });
    assert.equal(badFlag.status, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("MCP stdio server handles initialize, tools/list, and all three tools over real child process", async () => {
  const child = spawn(process.execPath, [CLI_PATH, "mcp"], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  const lines: string[] = [];
  let buf = "";
  const waiters: Array<() => void> = [];

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buf += chunk;
    let idx: number;
    while ((idx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line) {
        lines.push(line);
        while (waiters.length > 0) waiters.shift()?.();
      }
    }
  });

  async function rpc(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const startCount = lines.length;
    child.stdin.write(`${JSON.stringify(payload)}\n`);
    while (lines.length === startCount) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    return JSON.parse(lines[lines.length - 1]!) as Record<string, unknown>;
  }

  try {
    const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    assert.equal((init.result as { serverInfo: { name: string } }).serverInfo.name, "copy-unslop");

    const list = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    const tools = (list.result as { tools: Array<{ name: string }> }).tools;
    assert.deepEqual(
      tools.map((t) => t.name),
      ["copy_unslop_audit", "copy_unslop_diff", "copy_unslop_render_html"]
    );

    const auditResp = await rpc({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "copy_unslop_audit",
        arguments: {
          text: "家人们谁懂啊，全网销量第一！",
          channel: "social",
        },
      },
    });
    const auditText = (auditResp.result as { content: Array<{ text: string }> }).content[0]!.text;
    const auditObj = JSON.parse(auditText);
    assert.equal(auditObj.locale, "zh");
    assert.ok(auditObj.counts.block >= 1);

    const htmlResp = await rpc({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "copy_unslop_render_html",
        arguments: {
          before: "Unlock seamless synergy with 10x speed!",
          after: "Runs in 18ms locally.",
          facts: ["Runs in 18ms"],
          title: "MCP Diff Test",
        },
      },
    });
    const htmlText = (htmlResp.result as { content: Array<{ text: string }> }).content[0]!.text;
    assert.ok(htmlText.startsWith("<!doctype html>"));
    assert.ok(htmlText.includes("MCP Diff Test"));
  } finally {
    child.stdin.end();
    child.kill();
  }
});

test("SARIF 2.1.0 renderer emits valid spans, sanitized relative URIs, and CLI --sarif/--format support", () => {
  const copy = "Line one is clean.\nUnlock seamless synergy with 100% guaranteed results!\n";
  const report = auditCopy({
    text: copy,
    channel: "landing",
    label: "C:\\Users\\alice\\secret-repo\\drafts\\launch.md",
  });
  const sarifText = renderAuditSarif(report);
  const sarif = JSON.parse(sarifText);

  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs.length, 1);
  assert.equal(sarif.runs[0].tool.driver.name, "copy-unslop");
  assert.ok(sarif.runs[0].tool.driver.rules.length >= 2);
  assert.ok(sarif.runs[0].results.length >= 2);

  const firstLoc = sarif.runs[0].results[0].locations[0].physicalLocation;
  assert.equal(firstLoc.artifactLocation.uri, "launch.md");
  assert.ok(!sarifText.includes("Users"));
  assert.equal(firstLoc.region.startLine, 2);
  assert.ok(firstLoc.region.startColumn >= 1);
  assert.ok(firstLoc.region.endColumn > firstLoc.region.startColumn);

  const relSarif = JSON.parse(renderAuditSarif(report, { uri: "./docs/../marketing/launch.md" }));
  assert.equal(
    relSarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri,
    "marketing/launch.md"
  );

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-sarif-"));
  try {
    const draftPath = path.join(tmp, "draft.md");
    const sarifPath = path.join(tmp, "out.sarif");
    fs.writeFileSync(draftPath, copy, "utf8");

    const fileRun = spawnSync(
      process.execPath,
      [CLI_PATH, "audit", draftPath, "--sarif", sarifPath, "--format", "sarif", "--fail-on", "none"],
      { encoding: "utf8" }
    );
    assert.equal(fileRun.status, 0);
    assert.ok(fs.existsSync(sarifPath));
    const stdoutSarif = JSON.parse(fileRun.stdout);
    const writtenSarif = JSON.parse(fs.readFileSync(sarifPath, "utf8"));
    assert.equal(stdoutSarif.version, "2.1.0");
    assert.deepEqual(stdoutSarif, writtenSarif);

    const conflictRun = spawnSync(
      process.execPath,
      [CLI_PATH, "audit", draftPath, "--json", "--format", "sarif"],
      { encoding: "utf8" }
    );
    assert.equal(conflictRun.status, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
