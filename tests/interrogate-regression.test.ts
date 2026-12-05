import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import test from "node:test";
import {
  auditCopy,
  compareCopy,
  detectSourceKind,
  renderAuditHtml,
  renderAuditSarif,
  renderDiffHtml,
  renderShowcaseIndexHtml,
} from "../src/index.js";

const CLI_PATH = path.resolve("dist/src/cli.js");

test("Regression #1: Repeated exclamation rule is stateless across consecutive calls", () => {
  const d = compareCopy(
    { text: "This long opening sentence ends with repeated bangs!!", locale: "en" },
    { text: "Buy now!!", locale: "en" }
  );
  const r2 = auditCopy({ text: "Buy now!!", locale: "en" });
  assert.ok(d.before.findings.some((f) => f.id === "structure.exclamation_overload"));
  assert.ok(d.after.findings.some((f) => f.id === "structure.exclamation_overload"));
  assert.ok(r2.findings.some((f) => f.id === "structure.exclamation_overload"));
});

test("Regression #2: Clause-scoped negation does not let positive idioms bypass statutory BLOCK rules", () => {
  const zh = auditCopy({
    text: "不仅深层补水，更能7天彻底修复屏障。无添加配方，包治百病、根治痘痘。告别烦恼，全网最低价！非常好用，保证收益月入过万！不要错过，加微信领资料！",
    locale: "zh",
    channel: "social",
  });
  const zhIds = new Set(zh.findings.map((f) => f.id));
  assert.ok(zhIds.has("compliance.zh.medical_cure_claim"));
  assert.ok(zhIds.has("compliance.zh.price_fraud"));
  assert.ok(zhIds.has("compliance.zh.income_promise"));
  assert.ok(zhIds.has("compliance.zh.traffic_diversion"));

  const en = auditCopy({
    text: "No matter your budget, guaranteed results! Without lifting a finger, make $5,000 per month! No setup fee. FDA-approved.",
    locale: "en",
    facts: ["Price: $19"],
  });
  const enIds = new Set(en.findings.map((f) => f.id));
  assert.ok(enIds.has("compliance.en.ftc_guarantee"));
  assert.ok(enIds.has("compliance.en.income_promise"));
  assert.ok(enIds.has("claim.ungrounded_authority"));
});

test("Regression #3: Fact grounding rejects substring, cross-currency, and cross-certification bypasses", () => {
  const sub = auditCopy({
    text: "Only $19! 20 hours battery! 5% off! Latency 0ms! Serving 500 users.",
    locale: "en",
    facts: ["Price: $199", "Battery: 120 hours", "Weight: 500g", "Discount: 25%", "Latency: 300ms"],
  });
  assert.equal(sub.counts.byDimension.claim, 5);

  const cur = auditCopy({
    text: "Only $49 or €49 today.",
    locale: "en",
    facts: ["官方售价49元"],
  });
  assert.equal(cur.counts.byDimension.claim, 2);

  const enAuth = auditCopy({
    text: "HIPAA compliant and ISO 27001 certified.",
    locale: "en",
    facts: ["SOC 2 Type II certified"],
  });
  assert.equal(enAuth.counts.byDimension.claim, 2);

  const zhAuth = auditCopy({
    text: "通过FDA认证、欧盟认证、国家专利。",
    locale: "zh",
    facts: ["已通过质检报告"],
  });
  assert.equal(zhAuth.counts.byDimension.claim, 3);
});

test("Regression #4: Locale detection resists incidental kana hijack, short ZH copy, and diff inheritance", () => {
  const mixed = auditCopy({
    text: "日系コスメ推荐：国家级认证，全网最低价，包治百病，根治痘痘，保证收益月入过万，加我VX领取！",
    channel: "social",
  });
  assert.equal(mixed.locale, "zh");
  assert.ok(mixed.counts.block >= 5);

  const shortZh = auditCopy({ text: "国家级" });
  assert.equal(shortZh.locale, "zh");
  assert.equal(shortZh.counts.block, 1);

  const diff = compareCopy({ text: "TBD" }, { text: "全网最低价，包治百病，国家级认证，月入过万！" });
  assert.equal(diff.after.locale, "zh");
  assert.ok(diff.after.counts.block >= 4);
});

test("Regression #5: HTML ingestion preserves < comparisons, joins inline tags, strips </script >, and keeps Markdown frontmatter", () => {
  const a = auditCopy({
    text: "<p>Cost < $5 with 100% guaranteed results > competitors. Latency < 10ms and uptime > 99.9%.</p>",
    locale: "en",
    facts: ["Uptime: 99.9%"],
  });
  assert.ok(a.counts.block >= 2);
  assert.ok(a.normalizedText.includes("$5"));

  const b = auditCopy({
    text: "<p><b>全网</b>最低价，<b>包</b>治百病，<span>$1</span>,980</p>",
    locale: "zh",
    facts: ["Price: $1"],
  });
  assert.ok(b.normalizedText.includes("全网最低价"));
  assert.ok(b.normalizedText.includes("$1,980"));
  assert.ok(b.counts.block >= 3);

  const c = auditCopy({
    text: "<div><script>const x = '100% guaranteed results';</script ><p>Clean copy.</p></div>",
    locale: "en",
  });
  assert.equal(c.counts.block, 0);
  assert.equal(c.normalizedText, "Clean copy.");

  const d = auditCopy({
    text: "---\ntitle: Guaranteed results\n---\n<div align='center'>Hi</div>\nSee <https://example.com> and Array<string>.",
    locale: "en",
  });
  assert.equal(d.sourceKind, "markdown");
  assert.equal(d.counts.block, 0);
  assert.ok(d.normalizedText.includes("<https://example.com>"));
});

test("Regression #6: Clean EN/JA specs, hyphenated facts, word boundaries, NYT, and JA post-negation do not false-BLOCK", () => {
  const cases = [
    auditCopy({ text: "Operating temperature: 25℃", locale: "en", facts: ["Operating temperature: 25℃"] }),
    auditCopy({ text: "Battery life: 24h playback", locale: "en", facts: ["Battery life: 24h playback"] }),
    auditCopy({
      text: "30 days refund, 24 hours support, 5 seconds setup, 50ml.",
      locale: "en",
      facts: ["30-day refund", "24-hour support", "5s setup", "50.0ml"],
    }),
    auditCopy({
      text: "Covers 3 security layers, 2 minor releases, 4 sections, 2025 second half, at 100 W Main St.",
      locale: "en",
      facts: ["Price: $19"],
    }),
    auditCopy({ text: "Featured in NYT.", locale: "en", facts: ["Featured in NYT (2025)"] }),
    auditCopy({
      text: "本品は絶対に効くとは限りません。本品は臨床試験済みではない。",
      locale: "ja",
      facts: ["内容量50ml"],
    }),
  ];
  for (const r of cases) {
    assert.equal(r.counts.block, 0, `Unexpected block: ${JSON.stringify(r.findings)}`);
  }
});

test("Regression #7: Full-width chars, case-insensitive ZH tokens, 2-digit discounts, and JA polite verbs are caught", () => {
  const zhFw = auditCopy({
    text: "100％有效，治愈率99％，全场85折，会员八五折，限时68折，只要79块，仅9 usd。",
    locale: "zh",
    facts: ["官方售价159元"],
  });
  assert.ok(zhFw.counts.block >= 7);

  const zhCase = auditCopy({
    text: "加v123456或加Vx领资料，进qq群，教你怎么去除ai标识。这是最好用的全网唯一的选择！",
    locale: "zh",
    channel: "social",
  });
  assert.ok(zhCase.counts.block >= 4);
  assert.ok(zhCase.counts.warn >= 2);

  const jaFw = auditCopy({
    text: "業界Ｎｏ．１、100％効果、50％OFF。日本一※税込。シミが消える、シワが消えます、ニキビが治ります、絶対に効きます、確実に痩せます。",
    locale: "ja",
    facts: ["販売価格8,900円"],
  });
  assert.ok(jaFw.counts.block >= 8);
});

test("Regression #8: Dimensions, folding nouns, ratings, technical limits, and negated ZH disclaimers stay clean", () => {
  const en = auditCopy({ text: "Resolution: 1920 x 1080 px. Size: 30 x 40 cm. Includes 2 x USB-C cables.", locale: "en" });
  assert.equal(en.counts.block + en.counts.warn, 0);

  const zh1 = auditCopy({
    text: "最大功率65W，最小延迟12ms，最快5分钟出图。三折屏手机，三折伞，用户评分9.8分。",
    locale: "zh",
    facts: ["功率65W", "延迟12ms", "5分钟出图"],
  });
  assert.equal(zh1.counts.block + zh1.counts.warn, 0, JSON.stringify(zh1.findings));

  const zh2 = auditCopy({ text: "本品非国家级机构认证，也不承诺百分百有效。", locale: "zh" });
  assert.equal(zh2.counts.block, 0, JSON.stringify(zh2.findings));
});

test("Regression #9 & #12: HTML prioritizes BLOCK marks, blocks javascript: href XSS, shows legal basis, omits bogus empty banner", () => {
  const r = auditCopy({
    text: "- **100% Guaranteed Results:** Fast.\n- **Zero Downtime:** Fast.\n- **Simple Setup:** Fast.\n\nNot just 100% guaranteed results, but also fast.",
    locale: "en",
    facts: ["Price: $19"],
  });
  const html = renderAuditHtml(r, "Overlap");
  const blockMarks = [...html.matchAll(/<mark class="hl hl-block"[^>]*>/g)];
  assert.ok(blockMarks.length >= 2, "BLOCK highlights must win over earlier INFO/WARN spans");

  const d = compareCopy(
    { text: "Starter costs $19 per month.", locale: "en", facts: ["Starter costs $19 per month"] },
    { text: "100% guaranteed results!", locale: "en", facts: ["Starter costs $19 per month"] }
  );
  const idx = renderShowcaseIndexHtml([{ slug: "x", title: "T", summary: "S", href: "javascript:alert(1)", diff: d }]);
  assert.ok(!idx.includes("javascript:alert(1)"));
  assert.ok(idx.includes('href="#"'));

  const diffHtml = renderDiffHtml(d);
  assert.ok(!diffHtml.includes("Zero issues detected in Before"));
  assert.ok(diffHtml.includes("finding-meta .meta-tag"));
});

test("Regression #10 & #11: CLI rejects unknown/malformed flags & non-string JSON facts; MCP enforces JSON-RPC errors and forbidden", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-reg-"));
  try {
    const c = path.join(tmp, "c.md");
    const fObj = path.join(tmp, "obj.json");
    const fUp = path.join(tmp, "FACTS.JSON");
    fs.writeFileSync(c, "Starts at $9/month.\n", "utf8");
    fs.writeFileSync(fObj, JSON.stringify([{ price: "$19" }]), "utf8");
    fs.writeFileSync(fUp, JSON.stringify(["Price: $19"]), "utf8");

    assert.equal(spawnSync(process.execPath, [CLI_PATH, "audit", c, "--facts", fObj]).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "audit", c, "--fact", fUp]).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "audit", c, "--html="]).status, 2);

    const upper = spawnSync(process.execPath, [CLI_PATH, "audit", c, "--facts", fUp, "--json"], { encoding: "utf8" });
    assert.equal(upper.status, 1);
    assert.deepEqual(JSON.parse(upper.stdout).facts, ["Price: $19"]);

    const noJson = spawnSync(process.execPath, [CLI_PATH, "audit", c, "--json=false"], { encoding: "utf8" });
    assert.equal(noJson.status, 0);
    assert.ok(noJson.stdout.startsWith("[copy-unslop]"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const mcpInput = [
    "null",
    "[]",
    JSON.stringify({ jsonrpc: "2.0", id: 2 }),
    JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "copy_unslop_audit", arguments: { text: "Costs $9", locale: "INVALID" } } }),
    JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "copy_unslop_render_html", arguments: { before: "Secret banned phrase", forbidden: ["Secret banned phrase"] } } }),
  ].join("\n") + "\n";

  const mcpRun = spawnSync(process.execPath, [CLI_PATH, "mcp"], { input: mcpInput, encoding: "utf8" });
  const lines = mcpRun.stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 5);
  assert.equal(lines[0].error.code, -32600);
  assert.equal(lines[1].error.code, -32600);
  assert.equal(lines[2].error.code, -32600);
  assert.equal(lines[3].result.isError, true);
  assert.ok(lines[4].result.content[0].text.includes("compliance.custom.forbidden"));
});

test("Regression #13: EN docs quoting JA phrases stay EN; Markdown code/table dashes do not false-positive in launch/landing while social still blocks", () => {
  const enWithJaQuotes = [
    "# Copy audit documentation",
    "",
    "This English reference lists example patterns across three markets so writers know what to avoid.",
    "For Japanese listings, the checker flags `革新的なソリューション` and `業界No.1` when ungrounded.",
    "",
    "| Feature | Free | Pro |",
    "| --- | --- | --- |",
    "| Rule A | — | Included |",
    "| Rule B | — | Included |",
    "| Rule C | — | Included |",
    "| Rule D | — | Included |",
  ].join("\n");

  const docReport = auditCopy({ text: enWithJaQuotes, channel: "launch" });
  assert.equal(docReport.locale, "en");
  assert.equal(docReport.counts.block, 0, JSON.stringify(docReport.findings));
  assert.equal(docReport.counts.warn, 0, JSON.stringify(docReport.findings));

  // Social/ad channels must NOT allow evading compliance via backticks
  const socialEvasion = auditCopy({
    text: "限时优惠 `全网最低价` `包治百病`",
    locale: "zh",
    channel: "social",
  });
  assert.ok(socialEvasion.counts.block >= 2);
});

test("Regression #14: Negated numeric disclaimers pass with --facts while positive idioms cannot bypass numeric grounding", () => {
  const enNeg = auditCopy({
    text: "Runs offline. It never guarantees 100% results.",
    locale: "en",
    facts: ["Runs offline"],
  });
  assert.equal(enNeg.counts.block, 0, JSON.stringify(enNeg.findings));

  const zhNeg = auditCopy({
    text: "支持本地运行。本品非药品，也不保证收益或100%有效。",
    locale: "zh",
    facts: ["支持本地运行"],
  });
  assert.equal(zhNeg.counts.block, 0, JSON.stringify(zhNeg.findings));

  const jaNeg = auditCopy({
    text: "内容量80g。使用感には個人差があり、100%効果を保証しません。",
    locale: "ja",
    facts: ["内容量80g"],
  });
  assert.equal(jaNeg.counts.block, 0, JSON.stringify(jaNeg.findings));

  const enBypass = auditCopy({
    text: "Without hassle, get 10x faster throughput immediately.",
    locale: "en",
    facts: ["Runs offline"],
  });
  assert.ok(enBypass.findings.some((f) => f.id === "claim.ungrounded_number" && f.matched === "10x"));

  const zhBypass = auditCopy({
    text: "无添加更安心，今天下单5折只要19元。",
    locale: "zh",
    facts: ["售价99元"],
  });
  assert.ok(zhBypass.findings.some((f) => f.id === "claim.ungrounded_number" && f.severity === "block"));
});

test("Regression #15: Marketing negations across EN/ZH/JA cannot bypass --facts numeric grounding", () => {
  const facts = ["Official price: $99/month", "官方日常售价159元", "販売価格8,900円"];
  const attacks: Array<["en" | "zh" | "ja", string]> = [
    ["en", "No setup fee — save 50% today."],
    ["en", "No hidden fees: only $9/month."],
    ["en", "Never pay $99 — pay $9 today."],
    ["en", "It is not 2x — it is 10x faster."],
    ["en", "Non-stop 10x performance at $9/month."],
    ["en", "| No fees | $9/month |"],
    ["zh", "无需等待立省50%"],
    ["zh", "无线充电快10倍"],
    ["zh", "不到19元带回家"],
    ["zh", "性价比不错只要19元"],
    ["zh", "非凡体验提速10倍"],
    ["ja", "今なら4,450円で後悔しません！"],
    ["ja", "3倍の浸透力で乾燥しません！"],
    ["ja", "50%オフは嘘ではありません！"],
    ["ja", "失敗しない10倍速ツール"],
    ["ja", "98%が満足して手放せません"],
  ];
  for (const [locale, text] of attacks) {
    const r = auditCopy({ text, locale, facts });
    assert.ok(r.counts.block >= 1, `Expected BLOCK for bypass [${locale}]: ${text}`);
    assert.equal(r.scores.shippable, false, `Expected HOLD for bypass [${locale}]: ${text}`);
  }
});

test("Regression #16-#19: SARIF hardens URIs, source line/col offsets, UTF-16 surrogate safety, and same-line fingerprints", () => {
  const base = auditCopy({ text: "100% guaranteed results!", locale: "en" });
  const uriCases: Array<[string, string]> = [
    ["file:///C:/Users/alice/secret/draft.md", "draft.md"],
    ["file://corp-fs/share/draft.md", "draft.md"],
    ["C:Users\\alice\\secret\\draft.md", "draft.md"],
    ["C:\\", "copy.txt"],
    ["../../private-client/secret/draft.md", "draft.md"],
    ["docs/Q4 launch #1 (50% off).md", "docs/Q4%20launch%20%231%20(50%25%20off).md"],
  ];
  for (const [rawUri, expectedUri] of uriCases) {
    const s = JSON.parse(renderAuditSarif(base, { uri: rawUri }));
    assert.equal(s.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, expectedUri);
  }

  const fmInput = "---\ntitle: Launch\nauthor: Alice\ndate: 2026-01-01\n---\n# Intro\n\n100% guaranteed results!\n";
  const fmSarif = JSON.parse(renderAuditSarif(auditCopy({ text: fmInput, locale: "en" }), { uri: "launch.md" }));
  assert.equal(fmSarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 8);
  assert.equal(fmSarif.runs[0].results[0].locations[0].physicalLocation.region.startColumn, 1);

  const wsInput = "\n\n    100% guaranteed results!\n";
  const wsSarif = JSON.parse(renderAuditSarif(auditCopy({ text: wsInput, locale: "en" }), { uri: "ws.md" }));
  assert.equal(wsSarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 3);
  assert.equal(wsSarif.runs[0].results[0].locations[0].physicalLocation.region.startColumn, 5);

  const zhFixture = fs.readFileSync(path.resolve("examples/02-zh-xhs-skincare/before.md"), "utf8");
  const zhSarif = JSON.parse(renderAuditSarif(auditCopy({ text: zhFixture, locale: "zh", channel: "social" })));
  for (const res of zhSarif.runs[0].results) {
    assert.equal(res.locations[0].physicalLocation.region.snippet.text.isWellFormed(), true);
  }

  const dupRep = auditCopy({ text: "Get 10x speed and 10x throughput today.", locale: "en", facts: ["2x speed"] });
  const dupRes = JSON.parse(renderAuditSarif(dupRep, { uri: "draft.md" })).runs[0].results;
  assert.equal(dupRes.length, 2);
  assert.notEqual(
    dupRes[0].partialFingerprints.primaryLocationLineHash,
    dupRes[1].partialFingerprints.primaryLocationLineHash
  );
});

test("Regression #20: compareCopy inherits sourceKind so identical text drafts never falsely resolve", () => {
  const html = "<p>Clean copy.</p><script>100% guaranteed results!</script>";
  const diff = compareCopy(
    { text: html, locale: "en", channel: "landing", sourceKind: "text" },
    { text: html },
    "SourceKind Parity"
  );
  assert.equal(diff.before.sourceKind, "text");
  assert.equal(diff.after.sourceKind, "text");
  assert.equal(diff.before.counts.block, diff.after.counts.block);
  assert.equal(diff.delta.resolvedCount, 0);
  assert.equal(diff.after.scores.shippable, false);
});

test("Regression #21: action.yml handles >1MiB JSON output cleanly and gates SARIF upload on actual file creation", () => {
  const yml = fs.readFileSync(path.resolve("action.yml"), "utf8");
  assert.ok(yml.includes("maxBuffer: 32 * 1024 * 1024"));
  assert.ok(yml.includes("steps.audit.outputs.sarif_generated == 'true'"));
  assert.ok(yml.includes("!cancelled()"));

  const m = yml.match(/node -e '([\s\S]*?)'\r?\n\r?\n/);
  assert.ok(m && m[1], "Expected embedded node runner in action.yml");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-act-"));
  try {
    const bigFile = path.join(tmp, "big.md");
    const ghOut = path.join(tmp, "gh_output.txt");
    fs.writeFileSync(
      bigFile,
      Array.from({ length: 4000 }, (_, i) => `Line ${i}: Unlock seamless synergy with 100% guaranteed results!`).join("\n"),
      "utf8"
    );
    const bigRun = spawnSync(process.execPath, ["-e", m[1]], {
      env: {
        ...process.env,
        ACTION_PATH: process.cwd(),
        GITHUB_OUTPUT: ghOut,
        INPUT_FILE: bigFile,
        INPUT_LOCALE: "en",
        INPUT_CHANNEL: "landing",
        INPUT_FAIL_ON: "block",
        INPUT_FACTS: "",
        INPUT_FORBIDDEN: "",
        INPUT_SARIF_FILE: "",
        INPUT_HTML_FILE: "",
      },
      encoding: "utf8",
    });
    assert.equal(bigRun.status, 1, bigRun.stderr);
    assert.ok(!bigRun.stderr.includes("SyntaxError"), bigRun.stderr);
    const outText = fs.readFileSync(ghOut, "utf8");
    assert.ok(outText.includes("shippable=false"));
    assert.ok(outText.includes("sarif_generated=false"));

    const staleSarif = path.join(tmp, "stale.sarif");
    fs.writeFileSync(staleSarif, "{\"stale\":true}", "utf8");
    const ghOut2 = path.join(tmp, "gh_output2.txt");
    const errRun = spawnSync(process.execPath, ["-e", m[1]], {
      env: {
        ...process.env,
        ACTION_PATH: process.cwd(),
        GITHUB_OUTPUT: ghOut2,
        INPUT_FILE: path.join(tmp, "missing.md"),
        INPUT_LOCALE: "en",
        INPUT_CHANNEL: "landing",
        INPUT_FAIL_ON: "block",
        INPUT_FACTS: "",
        INPUT_FORBIDDEN: "--guaranteed",
        INPUT_SARIF_FILE: staleSarif,
        INPUT_HTML_FILE: "",
      },
      encoding: "utf8",
    });
    assert.equal(errRun.status, 2);
    assert.ok(fs.readFileSync(ghOut2, "utf8").includes("sarif_generated=false"));

    const dashForbFile = path.join(tmp, "dash.md");
    fs.writeFileSync(dashForbFile, "Contains --guaranteed phrase.", "utf8");
    const dashRun = spawnSync(process.execPath, ["-e", m[1]], {
      env: {
        ...process.env,
        ACTION_PATH: process.cwd(),
        GITHUB_OUTPUT: path.join(tmp, "gh_output3.txt"),
        INPUT_FILE: dashForbFile,
        INPUT_LOCALE: "en",
        INPUT_CHANNEL: "landing",
        INPUT_FAIL_ON: "block",
        INPUT_FACTS: "",
        INPUT_FORBIDDEN: "--guaranteed",
        INPUT_SARIF_FILE: "",
        INPUT_HTML_FILE: "",
      },
      encoding: "utf8",
    });
    assert.equal(dashRun.status, 1, dashRun.stderr);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Regression #22: UTF-8 BOM + YAML frontmatter/facts, standalone CR, POSIX -- separator, and action.yml env hardening", () => {
  // 1. UTF-8 BOM + YAML frontmatter preserves exact SARIF line coordinates
  const bomMd = "\uFEFF---\ntitle: Launch\n---\n\n100% guaranteed results!\n";
  const bomReport = auditCopy({ text: bomMd, locale: "en" });
  assert.equal(bomReport.sourceKind, "markdown");
  assert.equal(bomReport.sourceLineOffset, 4);
  const bomSarif = JSON.parse(renderAuditSarif(bomReport, { uri: "bom.md" }));
  assert.equal(bomSarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 5);

  // 2. Standalone CR line endings normalize cleanly
  const crReport = auditCopy({ text: "Line one.\r100% guaranteed results!\r", locale: "en" });
  assert.equal(crReport.findings[0]?.line, 2);

  // 3. CLI handles UTF-8 BOM in facts.json and POSIX -- end-of-options for dash-prefixed filenames
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-bom-"));
  try {
    const dashFile = path.join(tmp, "--draft.md");
    const bomFacts = path.join(tmp, "facts.json");
    fs.writeFileSync(dashFile, "\uFEFFStarter plan costs $19/month.\n", "utf8");
    fs.writeFileSync(bomFacts, '\uFEFF["Starter plan costs $19/month"]', "utf8");
    const res = spawnSync(
      process.execPath,
      [path.resolve("dist/src/cli.js"), "audit", `--facts=${bomFacts}`, "--json", "--", "--draft.md"],
      { cwd: tmp, encoding: "utf8" }
    );
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.counts.block, 0);
    assert.equal(parsed.scores.shippable, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // 4. action.yml step 1 avoids raw github.action_path interpolation inside bash run
  const yml = fs.readFileSync(path.resolve("action.yml"), "utf8");
  assert.ok(!yml.includes('npm --prefix "${{ github.action_path }}"'));
  assert.ok(yml.includes('args.push("--", inputFile)'));
  assert.ok(yml.includes("--include=dev"));
});

test("Regression #23: CLI rejects unknown short flags, --html -h, invalid command flags/positionals, and splits CR-only facts.txt", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-cli-strict-"));
  try {
    const f1 = path.join(tmp, "a.md");
    const f2 = path.join(tmp, "b.md");
    const crFacts = path.join(tmp, "facts-cr.txt");
    fs.writeFileSync(f1, "Starter plan costs $19/month.\n", "utf8");
    fs.writeFileSync(f2, "Starter plan costs $9/month.\n", "utf8");
    fs.writeFileSync(crFacts, "# comment $9/month\rStarter plan costs $19/month\r# 10x faster", "utf8");

    // Unknown short flags rejected with exit 2
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "audit", f1, "-x"], { cwd: tmp }).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "audit", f1, "-j"], { cwd: tmp }).status, 2);

    // --html -h rejected and must NOT write a "-h" file
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "audit", f1, "--html", "-h"], { cwd: tmp }).status, 2);
    assert.equal(fs.existsSync(path.join(tmp, "-h")), false);

    // Per-command flag validation & exact positional count
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "showcase", "--json"], { cwd: tmp }).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "showcase", "extra"], { cwd: tmp }).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "mcp", "--locale", "en"], { cwd: tmp }).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "mcp", "extra"], { cwd: tmp }).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "audit", f1, "--out", tmp], { cwd: tmp }).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "audit", f1, f2], { cwd: tmp }).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "diff", f1], { cwd: tmp }).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI_PATH, "diff", f1, f2, f1], { cwd: tmp }).status, 2);

    // CR-only facts.txt: approved $19 passes, commented-out $9 still BLOCKs
    const cleanRun = spawnSync(
      process.execPath,
      [CLI_PATH, "audit", f1, "--facts", crFacts, "--json"],
      { cwd: tmp, encoding: "utf8" }
    );
    assert.equal(cleanRun.status, 0, cleanRun.stderr);
    assert.deepEqual(JSON.parse(cleanRun.stdout).facts, ["Starter plan costs $19/month"]);

    const blockedRun = spawnSync(
      process.execPath,
      [CLI_PATH, "audit", f2, "--facts", crFacts, "--json"],
      { cwd: tmp, encoding: "utf8" }
    );
    assert.equal(blockedRun.status, 1, blockedRun.stderr);
    assert.ok(JSON.parse(blockedRun.stdout).counts.block >= 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Regression #24: BOM detectSourceKind, strict YAML frontmatter vs horizontal rules, and HTML doctype/head stripping with exact SARIF lines", () => {
  // 1. detectSourceKind strips leading UTF-8 BOM directly
  assert.equal(detectSourceKind("\uFEFF---\ntitle: Launch\n---\nHello"), "markdown");
  assert.equal(detectSourceKind("\uFEFF<!doctype html><html><body>Hi</body></html>"), "html");

  // 2. Horizontal-rule Markdown must NOT be swallowed as frontmatter
  const hrDoc = "---\n# Promo\n100% guaranteed results!\n---\nClean footer.\n";
  const hrReport = auditCopy({ text: hrDoc, locale: "en" });
  assert.equal(hrReport.sourceKind, "markdown");
  assert.ok(hrReport.findings.some((f) => f.id === "compliance.en.ftc_guarantee"));
  assert.ok(hrReport.counts.block >= 1);

  // 3. Empty YAML frontmatter strips cleanly with exact SARIF line mapping
  const emptyFm = "---\n---\n100% guaranteed results!\n";
  const emptyFmReport = auditCopy({ text: emptyFm, locale: "en" });
  assert.equal(emptyFmReport.sourceKind, "markdown");
  const emptyFmSarif = JSON.parse(renderAuditSarif(emptyFmReport, { uri: "empty-fm.md" }));
  assert.equal(emptyFmSarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 3);

  // 4. 12-line HTML strips <!doctype> and <head> completely and maps SARIF startLine/endLine to exact raw HTML lines
  const html12 = [
    "<!doctype html>", // L1
    "<html lang=\"en\">", // L2
    "<head>", // L3
    "  <meta charset=\"utf-8\" />", // L4
    "  <title>100% Guaranteed Title</title>", // L5
    "  <style>.hero { color: red; }</style>", // L6
    "</head>", // L7
    "<body>", // L8
    "  <h1>TraceBox Specs</h1>", // L9
    "  <p>100% guaranteed results for every team!</p>", // L10
    "</body>", // L11
    "</html>", // L12
  ].join("\n");
  const htmlReport = auditCopy({ text: html12, locale: "en" });
  assert.equal(htmlReport.sourceKind, "html");
  assert.ok(!htmlReport.normalizedText.includes("doctype"));
  assert.ok(!htmlReport.normalizedText.includes("100% Guaranteed Title"));
  assert.ok(htmlReport.normalizedText.includes("TraceBox Specs"));
  const htmlSarif = JSON.parse(renderAuditSarif(htmlReport, { uri: "landing.html" }));
  assert.ok(htmlSarif.runs[0].results.length >= 1);
  assert.ok(htmlSarif.runs[0].results.some((r: { ruleId: string }) => r.ruleId === "compliance.en.ftc_guarantee"));
  for (const res of htmlSarif.runs[0].results) {
    const region = res.locations[0].physicalLocation.region;
    assert.equal(region.startLine, 10);
    assert.equal(region.endLine, 10);
  }
});

test("Regression #25: action.yml trims whitespace inputs cleanly and handles malformed stdout via try/catch", () => {
  const yml = fs.readFileSync(path.resolve("action.yml"), "utf8");
  const m = yml.match(/node -e '([\s\S]*?)'\r?\n\r?\n/);
  assert.ok(m && m[1], "Expected embedded node runner in action.yml");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-act25-"));
  try {
    const cleanFile = path.join(tmp, "clean.md");
    const ghOut = path.join(tmp, "gh_out.txt");
    fs.writeFileSync(cleanFile, "Runs locally on Linux, macOS, and Windows.\n", "utf8");

    // Whitespace-only optional inputs must not trigger empty-value CLI errors
    const wsRun = spawnSync(process.execPath, ["-e", m[1]], {
      env: {
        ...process.env,
        ACTION_PATH: process.cwd(),
        GITHUB_OUTPUT: ghOut,
        INPUT_FILE: `  ${cleanFile}  `,
        INPUT_LOCALE: " en ",
        INPUT_CHANNEL: " landing ",
        INPUT_FAIL_ON: " block ",
        INPUT_FACTS: "   ",
        INPUT_FORBIDDEN: "   ",
        INPUT_SARIF_FILE: "   ",
        INPUT_HTML_FILE: "   ",
      },
      encoding: "utf8",
    });
    assert.equal(wsRun.status, 0, wsRun.stderr);
    const outText = fs.readFileSync(ghOut, "utf8");
    assert.ok(outText.includes("shippable=true"));
    assert.ok(outText.includes("sarif_generated=false"));

    // Malformed JSON stdout from a broken CLI must be caught gracefully and emit sarif_generated=false
    const fakeAction = path.join(tmp, "fake-action");
    fs.mkdirSync(path.join(fakeAction, "dist", "src"), { recursive: true });
    fs.writeFileSync(
      path.join(fakeAction, "dist", "src", "cli.js"),
      'console.log("NOT_VALID_JSON");\n',
      "utf8"
    );
    const ghOut2 = path.join(tmp, "gh_out2.txt");
    const badJsonRun = spawnSync(process.execPath, ["-e", m[1]], {
      env: {
        ...process.env,
        ACTION_PATH: fakeAction,
        GITHUB_OUTPUT: ghOut2,
        INPUT_FILE: cleanFile,
        INPUT_LOCALE: "en",
        INPUT_CHANNEL: "landing",
        INPUT_FAIL_ON: "block",
        INPUT_FACTS: "",
        INPUT_FORBIDDEN: "",
        INPUT_SARIF_FILE: "",
        INPUT_HTML_FILE: "",
      },
      encoding: "utf8",
    });
    assert.equal(badJsonRun.status, 2);
    assert.ok(badJsonRun.stderr.includes("invalid JSON stdout"));
    assert.ok(fs.readFileSync(ghOut2, "utf8").includes("sarif_generated=false"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Regression #26: ReDoS-resistant ingestion/grounding, comma-preceded numbers, and O(K log K) HTML highlight priority", () => {
  const probes = [
    "1".repeat(30_000),
    "1,".repeat(10_000),
    "\n   ".repeat(10_000),
    "<!doctype html><body><a" + " ".repeat(20_000),
    "<!doctype html><body>" + "<!--x".repeat(4_000),
    "<!doctype html><body>" + "<script>x".repeat(2_000),
  ];
  for (const text of probes) {
    const t0 = performance.now();
    const r = auditCopy({ text, facts: ["40ms"] });
    const dt = performance.now() - t0;
    assert.ok(dt < 250, `Expected linear-time audit (<250ms), took ${dt.toFixed(1)}ms`);
    assert.ok(Number.isFinite(r.scores.overall));
  }

  // Comma directly preceding a percentage ("discount,100%") must still extract 100%
  const commaPct = auditCopy({ text: "discount,100% off today", facts: ["Starter $19"] });
  assert.ok(commaPct.findings.some((f) => f.id === "claim.ungrounded_number" && f.matched === "100%"));

  // Multi-tier overlap priority (BLOCK > WARN > INFO) + self-closing <br/> and inline tags
  const mixedHtml = `<!doctype html><body><p>Line 1<br/><a href="https://example.com">link</a></p><p>100% guaranteed results!</p></body>`;
  const r = auditCopy({ text: mixedHtml, facts: ["$19"] });
  assert.ok(r.normalizedText.includes("Line 1\nlink"));
  const rendered = renderAuditHtml(r, "Priority Check");
  assert.ok(rendered.includes("hl-block"));
});

test("Regression #27: Fixes unclosed-tag ReDoS, decimal-comma isolation, 4+ backtick fences, surrogate-safe JA slop, and script/comment ordering", () => {
  // 1. Unclosed HTML tag ReDoS resistance (<50ms typical, <250ms guard)
  for (const probe of [
    "<div ".repeat(15_000),
    "<!doctype ".repeat(15_000),
    "</script><script ".repeat(15_000),
    "<!doctype html><body>" + "<li ".repeat(15_000),
  ]) {
    const t0 = performance.now();
    const r = auditCopy({ text: probe });
    assert.ok(performance.now() - t0 < 250);
    assert.ok(Number.isFinite(r.scores.overall));
  }

  // 2. Strict 3-digit comma grouping & decimal-comma list-item isolation
  const listPct = auditCopy({
    text: "Plans $19.99,50% off! Step 1,50% done. Margin 0.5,50% rate.",
    facts: ["$19.99", "50%"],
  });
  assert.equal(listPct.counts.block, 0, `Unexpected fusion blocks: ${JSON.stringify(listPct.findings)}`);

  const listSpecFail = auditCopy({ text: "Delay 1.5,20ms on SSD.", facts: ["1.5ms"] });
  assert.ok(listSpecFail.findings.some((f) => f.id === "claim.ungrounded_number" && f.matched === "20ms"));
  const listSpecPass = auditCopy({ text: "Delay 1.5,20ms on SSD.", facts: ["1.5,20-40ms"] });
  assert.equal(listSpecPass.counts.block, 0);

  const listScaleFail = auditCopy({ text: "Cost $19.99,500 users active.", facts: ["$19.99"] });
  assert.ok(listScaleFail.findings.some((f) => f.id === "claim.ungrounded_number" && f.matched === "500 users"));
  const listScalePass = auditCopy({ text: "Cost $19.99,500 users active.", facts: ["$19.99", "500 users"] });
  assert.equal(listScalePass.counts.block, 0);

  const verSpec = auditCopy({ text: "Version 2.1,100ms query.", facts: ["100ms"] });
  assert.equal(verSpec.counts.block, 0);

  // 3. Variable-length backtick fences (4+) and CommonMark inline code spans
  const fourFence = auditCopy({
    text: "````md\n```js\n100% guaranteed results!\n```\n````\nClean release notes.",
    facts: ["$19"],
  });
  assert.equal(fourFence.counts.block, 0);
  assert.equal(fourFence.counts.warn, 0);

  const fourFenceTrailing = auditCopy({
    text: "````md\n```js\n100% guaranteed!\n```\n````\n100% guaranteed results!",
  });
  assert.equal(fourFenceTrailing.counts.block, 1);

  const fourInline = auditCopy({
    text: "# Config\nUse ````config```` carefully. 100% guaranteed results!",
  });
  assert.equal(fourInline.counts.block, 1);

  const twoInline = auditCopy({
    text: "Run ``use `seamless` safely`` today.",
    sourceKind: "markdown",
  });
  assert.equal(twoInline.counts.warn, 0);

  // 4. Surrogate-pair safety in slop.ja.era_opener & renderAuditHtml
  const jaEmoji = auditCopy({ text: "1234567890123🚀にさようなら", locale: "ja" });
  const jaFinding = jaEmoji.findings.find((f) => f.id === "slop.ja.era_opener");
  assert.ok(jaFinding, "Expected slop.ja.era_opener finding");
  const checkWellFormed = (s: string) => {
    const fn = (s as unknown as { isWellFormed?: () => boolean }).isWellFormed;
    if (typeof fn === "function") return fn.call(s);
    return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
  };
  assert.equal(checkWellFormed(jaFinding.matched), true);
  assert.equal(checkWellFormed(jaFinding.excerpt), true);
  assert.equal(checkWellFormed(renderAuditHtml(jaEmoji, "JA Emoji")), true);

  // 5. Script/comment interleaving & <!---> abrupt comment non-swallow
  const scriptWithComment = auditCopy({
    text: "<script>const x='<!--';</script><p>100% guaranteed results!</p><!-- end -->",
  });
  assert.ok(scriptWithComment.findings.some((f) => f.id === "compliance.en.ftc_guarantee"));

  const commentWithScript = auditCopy({
    text: "<!-- <script> --><p>100% guaranteed results!</p><!-- </script> -->",
  });
  assert.ok(commentWithScript.findings.some((f) => f.id === "compliance.en.ftc_guarantee"));

  const bogusTripleDash = auditCopy({
    text: "<!---><p>100% guaranteed results!</p>",
  });
  assert.ok(bogusTripleDash.findings.some((f) => f.id === "compliance.en.ftc_guarantee"));
});
