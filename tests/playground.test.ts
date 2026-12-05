import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { auditCopy, compareCopy, renderAuditSarif } from "../src/index.js";

interface BrowserEngineApi {
  version: string;
  auditCopy: typeof auditCopy;
  compareCopy: typeof compareCopy;
  renderAuditSarif: typeof renderAuditSarif;
}

test("Browser playground bundle runs in an isolated no-Node VM with exact engine parity and zero external CDNs", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-pg-"));
  try {
    const build = spawnSync(
      process.execPath,
      [path.resolve("scripts/build-playground.mjs"), "--examples", path.resolve("examples"), "--out", tmp],
      { encoding: "utf8" }
    );
    assert.equal(build.status, 0, build.stderr || build.stdout);

    const enginePath = path.join(tmp, "playground-engine.js");
    const htmlPath = path.join(tmp, "playground.html");
    assert.ok(fs.existsSync(enginePath), "playground-engine.js must exist");
    assert.ok(fs.existsSync(htmlPath), "playground.html must exist");

    const bundleSource = fs.readFileSync(enginePath, "utf8");
    const htmlSource = fs.readFileSync(htmlPath, "utf8");

    assert.ok(!/<script[^>]+src=["']https?:\/\//i.test(htmlSource), "Must not load external script CDNs");
    assert.ok(!/<link[^>]+href=["']https?:\/\//i.test(htmlSource), "Must not load external CSS CDNs");
    assert.ok(htmlSource.includes("./playground-engine.js"));
    assert.ok(htmlSource.includes("playground-presets"));

    const sandbox: Record<string, unknown> = {};
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(bundleSource, sandbox, { filename: "playground-engine.js" });

    const browserEngine = sandbox.CopyUnslop as BrowserEngineApi | undefined;
    assert.ok(browserEngine, "window.CopyUnslop must be exported");

    const cases = [
      {
        text: "Unlock seamless synergy with 10x faster speed and 100% guaranteed results!",
        locale: "en" as const,
        channel: "landing" as const,
        facts: ["Indexes 2GB in 40ms"],
      },
      {
        text: "家人们谁懂啊！全网销量第一，7天根治痘痘，私信加VX立省50%！",
        locale: "zh" as const,
        channel: "social" as const,
        facts: [],
      },
      {
        text: "業界No.1の革新的なソリューション！100%シミが消える、今だけ限定。",
        locale: "ja" as const,
        channel: "ecommerce" as const,
        facts: [],
      },
    ];

    for (const c of cases) {
      const nodeReport = auditCopy(c);
      const browserReport = browserEngine.auditCopy(c);
      assert.deepEqual(
        JSON.parse(JSON.stringify(browserReport)),
        JSON.parse(JSON.stringify(nodeReport))
      );
      assert.equal(browserEngine.renderAuditSarif(browserReport), renderAuditSarif(nodeReport));
    }

    const nodeDiff = compareCopy(
      { text: "Seamless 10x synergy!", facts: ["2x throughput"] },
      { text: "Measured 2x throughput on local SSD." },
      "Parity Diff"
    );
    const browserDiff = browserEngine.compareCopy(
      { text: "Seamless 10x synergy!", facts: ["2x throughput"] },
      { text: "Measured 2x throughput on local SSD." },
      "Parity Diff"
    );
    assert.deepEqual(
      JSON.parse(JSON.stringify(browserDiff)),
      JSON.parse(JSON.stringify(nodeDiff))
    );

    assert.ok(
      htmlSource.includes(`parts.push("--forbidden='" + safeForbidden.replace(/'/g, "'\\\\''") + "'")`),
      "Copy CLI must single-quote --forbidden=... to prevent shell expansion and flag-prefix errors"
    );
    assert.ok(
      htmlSource.includes(".split(/\\r\\n?|\\n/)"),
      "Playground parseFacts must handle standalone CR line endings"
    );
    assert.ok(
      htmlSource.includes("tierAccepted") && htmlSource.includes("snapStart"),
      "Playground renderRedline must use O(K log K) 3-tier sweep with surrogate snapping"
    );

    // Gate: checked-in examples/rendered/playground-engine.js & playground.html must match fresh build byte-for-byte (LF-normalized)
    const repoEnginePath = path.resolve("examples/rendered/playground-engine.js");
    const repoHtmlPath = path.resolve("examples/rendered/playground.html");
    const normLf = (s: string) => s.replace(/\r\n/g, "\n");
    assert.equal(
      normLf(fs.readFileSync(repoEnginePath, "utf8")),
      normLf(bundleSource),
      'Committed examples/rendered/playground-engine.js is stale; run "npm run showcase"'
    );
    assert.equal(
      normLf(fs.readFileSync(repoHtmlPath, "utf8")),
      normLf(htmlSource),
      'Committed examples/rendered/playground.html is stale; run "npm run showcase"'
    );

    const dashForbiddenRun = spawnSync(
      process.execPath,
      [path.resolve("dist/src/cli.js"), "audit", "-", "--forbidden=--foo"],
      { input: "Clean release notes.", encoding: "utf8" }
    );
    assert.equal(dashForbiddenRun.status, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
