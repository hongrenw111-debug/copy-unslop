import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  auditCopy,
  compareCopy,
  renderAuditHtml,
  renderAuditSarif,
  renderDiffHtml,
  VALID_CHANNELS,
  VALID_LOCALES,
} from "../dist/src/index.js";

const SEED = 20261205;
const ITERATIONS = 10_000;

function createRng(seed) {
  let s = seed >>> 0;
  return {
    next() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(max) {
      return Math.floor(this.next() * max);
    },
    pick(arr) {
      return arr[this.int(arr.length)];
    },
    bool(p = 0.5) {
      return this.next() < p;
    },
  };
}

function assertWellFormed(str, label) {
  if (typeof str.isWellFormed === "function") {
    assert.equal(str.isWellFormed(), true, `${label}: ill-formed UTF-16 lone surrogate`);
  } else {
    assert.equal(hasLoneSurrogate(str), false, `${label}: lone surrogate`);
  }
}

const FRAGMENTS = [
  "Unlock seamless synergy with 10x faster queries and 100% guaranteed results!",
  "Not just fast, but also a game-changer — revolutionary — frictionless — world-class.",
  "Pricing starts at $19/month, never €19 or £19, with a 30-day refund window.",
  "Typical latency is 40ms to 120ms on a 2GB archive with 99.99% uptime.",
  "Trusted by 50,000+ teams, SOC 2 Type II certified, featured in TechCrunch.",
  "We never guarantee 100% results or cure acne overnight.",
  "家人们谁懂啊！！全网销量第一，7天彻底修复屏障，根治敏感肌痘痘！",
  "三甲医院皮肤科医生强推，FDA认证，限时5折只要79元，加我VX领取！",
  "2026年新款蓝牙5.4支持双设备，头梁一折放包里，第1步最多花3分钟，评分9.8分。",
  "官方日常售价159元，50ml装，不保证100%见效，建议收藏免得下次找不到。",
  "現代の忙しいあなたに革新的なソリューション！業界No.1でシミを完治、100%効果を保証！",
  "肌ケアだけでなく、毎日もシームレスな体験へ。皮膚科医監修・臨床試験済みで半額4,450円！",
  "本体重量は98g、販売価格は8,900円（税込）、自社調べ（2026年10月）。効果は保証しません。",
  "１００％　業界Ｎｏ．１　８５折　八五折　２４ｈ　２５℃　ＳＰＦ５０＋　ＰＡ＋＋＋",
  "🚀✨🔥💡🎉🧪\uD83D\uDE80中文测试日本語テスト",
  "```js\n// fenced seamless 100% guaranteed results\nconst x = `$19`;\n```",
  "````md\n```js\n100% guaranteed\n```\n````",
  "````config```` seamless 100%",
  "`inline seamless 100%` and | col1 | — | col2 |",
  "1.5,20ms $19.99,50% Step 1,50% $19.99,500 users",
  "<script>const s='<!--';</script><p>100% guaranteed!</p><!-- end -->",
  "<!-- <script> --><p>100% guaranteed!</p><!-- </script> -->",
  "1234567890123🚀にさようなら",
  "</script><script>window.__PWNED__=1</script><img src=x onerror=alert(1)>",
  "<svg onload=alert(1)><a href=\"javascript:alert(2)\">click</a></svg>",
  "<div><span>100%</span><p>98g</p><b>测试</b></div><style>body{color:red}</style>",
  "<!-- unclosed comment <script>alert(1)",
  "<div data-x='unclosed",
  "1920 x 1080 display & 2 x USB-C at 100 W Main St, 2025 second half.",
  "&#60;script&#62; &amp; &mdash; &#99999999; &#x110000; &#0;",
  "...",
  "",
  "---",
  "\n\n",
];

const FACTS_POOL = [
  "Starter plan costs $19 per month",
  "Typical query latency is 40ms to 120ms on a 2GB archive",
  "30-day refund window",
  "官方日常售价159元",
  "净含量50ml",
  "本体重量98g",
  "販売価格8,900円",
  "2026年10月 自社調べ",
  "Fact </script><script>alert('fact')</script>",
  "   ",
];

const FORBIDDEN_POOL = [
  "magic",
  "guaranteed",
  "C++",
  "[unclosed(",
  "(a+)+$",
  "\\",
  "100%",
  "全网第一",
  "",
  "   ",
];

const LABELS_POOL = [
  undefined,
  "-",
  "",
  "draft.md",
  ["C:", "Users", "alice", "secret-repo", "launch.md"].join("\\"),
  ["file:///C:", "Users", "bob", "private", "copy.html"].join("/"),
  "../../etc/passwd",
  "C:drive-rel\\file.md",
  "docs/../public/page 1.md",
  "///evil//share/file.txt",
  "</script><script>alert('lbl')</script>",
];

const TITLES_POOL = [
  "Normal Title",
  "Title </script><script>alert('title')</script><img src=x onerror=alert(2)>",
  "\" onmouseover=\"alert(1)",
  "Emoji 🚀 测试 日本語",
];

function buildFuzzInput(rng) {
  const count = 1 + rng.int(6);
  const parts = [];
  for (let i = 0; i < count; i += 1) {
    parts.push(rng.pick(FRAGMENTS));
  }
  let text = parts.join(rng.pick(["\n", "\r\n", "\r", " ", "\n\n", ""]));

  if (rng.bool(0.25)) {
    const fm = rng.pick([
      "---\ntitle: Demo\nlocale: en\n---\n",
      "---\n---\n",
      "---\n# Not frontmatter\n---\n",
      "---\nkey: val\n",
    ]);
    text = fm + text;
  }
  if (rng.bool(0.25)) {
    text = `<!doctype html><html><head><title>x</title><style>p{}</style></head><body>${text}</body></html>`;
  }
  if (rng.bool(0.25)) {
    text = `\uFEFF${text}`;
  }
  if (rng.bool(0.15)) {
    text = `   \n\t  ${text}   \n`;
  }

  const factsCount = rng.int(5);
  const facts = [];
  for (let i = 0; i < factsCount; i += 1) {
    facts.push(rng.pick(FACTS_POOL));
  }

  const forbiddenCount = rng.int(3);
  const forbidden = [];
  for (let i = 0; i < forbiddenCount; i += 1) {
    forbidden.push(rng.pick(FORBIDDEN_POOL));
  }

  const locale = rng.pick(VALID_LOCALES);
  const channel = rng.pick(VALID_CHANNELS);
  const sourceKind = rng.pick([undefined, "auto", "markdown", "html", "text"]);
  const label = rng.pick(LABELS_POOL);
  const title = rng.pick(TITLES_POOL);

  return { text, locale, channel, sourceKind, facts, forbidden, label, title };
}

function assertReportInvariants(report, label) {
  assert.ok(["en", "zh", "ja"].includes(report.locale), `${label}: invalid locale ${report.locale}`);
  assert.ok(VALID_CHANNELS.includes(report.channel), `${label}: invalid channel`);
  assert.ok(["markdown", "html", "text"].includes(report.sourceKind), `${label}: invalid sourceKind`);

  const { slop, trust, overall, grade, shippable } = report.scores;
  for (const [k, v] of [
    ["slop", slop],
    ["trust", trust],
    ["overall", overall],
  ]) {
    assert.ok(Number.isFinite(v) && v >= 0 && v <= 100, `${label}: score ${k}=${v} out of bounds`);
  }
  assert.ok(["A", "B", "C", "D", "F"].includes(grade), `${label}: invalid grade ${grade}`);
  assert.equal(
    shippable,
    report.counts.block === 0 && overall >= 70,
    `${label}: shippable flag inconsistent`
  );
  if (report.counts.block > 0) {
    assert.ok(overall <= 59, `${label}: overall ${overall} must be <= 59 when block > 0`);
  }

  let dimSum = 0;
  for (const d of ["slop", "claim", "compliance", "structure"]) {
    dimSum += report.counts.byDimension[d];
  }
  const sevSum = report.counts.block + report.counts.warn + report.counts.info;
  assert.equal(dimSum, report.findings.length, `${label}: dimension sum mismatch`);
  assert.equal(sevSum, report.findings.length, `${label}: severity sum mismatch`);

  for (const f of report.findings) {
    assert.ok(
      Number.isInteger(f.start) &&
        Number.isInteger(f.end) &&
        f.start >= 0 &&
        f.end >= f.start &&
        f.end <= report.normalizedText.length,
      `${label}: invalid span [${f.start}, ${f.end}) for textLen=${report.normalizedText.length}`
    );
    assert.ok(Number.isInteger(f.line) && f.line >= 1, `${label}: invalid line ${f.line}`);
    assert.equal(typeof f.excerpt, "string");
    assertWellFormed(f.matched, `${label}:matched`);
    assertWellFormed(f.excerpt, `${label}:excerpt`);
  }
}

function assertHtmlSafe(html, label) {
  assert.ok(html.startsWith("<!doctype html>"), `${label}: invalid doctype`);
  assertWellFormed(html, `${label}:html`);
  const scriptMatches = html.match(/<script\b/gi) ?? [];
  assert.equal(
    scriptMatches.length,
    2,
    `${label}: expected exactly 2 trusted <script> tags, got ${scriptMatches.length}`
  );
  assert.equal(/<img\b/i.test(html), false, `${label}: raw <img> tag leaked into HTML`);
  assert.equal(/<svg\b/i.test(html), false, `${label}: raw <svg> tag leaked into HTML`);
  assert.equal(/href=["']\s*javascript:/i.test(html), false, `${label}: javascript: href leaked`);
  assert.equal(/<\/script><script>/i.test(html), false, `${label}: unescaped </script><script> leaked`);
}

function assertSarifSafe(sarifText, rawLabel, label) {
  const sarif = JSON.parse(sarifText);
  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs.length, 1);
  for (const res of sarif.runs[0].results) {
    const loc = res.locations[0].physicalLocation;
    const uri = loc.artifactLocation.uri;
    assert.equal(typeof uri, "string");
    assert.ok(uri.length > 0, `${label}: empty SARIF uri`);
    assert.ok(!uri.includes("\\"), `${label}: backslash in SARIF uri ${uri}`);
    assert.ok(!uri.includes(":"), `${label}: colon in SARIF uri ${uri}`);
    assert.ok(!uri.startsWith("/"), `${label}: leading slash in SARIF uri ${uri}`);
    assert.ok(!uri.includes(".."), `${label}: parent escape in SARIF uri ${uri}`);
    if (rawLabel && /Users|alice|bob|secret|etc\/passwd/i.test(rawLabel)) {
      assert.equal(/Users|alice|bob|secret/i.test(uri), false, `${label}: path leaked into SARIF uri ${uri}`);
    }
    const r = loc.region;
    assert.ok(r.startLine >= 1 && r.startColumn >= 1, `${label}: invalid SARIF start`);
    assert.ok(r.endLine >= r.startLine, `${label}: SARIF endLine < startLine`);
    if (r.endLine === r.startLine) {
      assert.ok(r.endColumn >= r.startColumn, `${label}: SARIF endColumn < startColumn`);
    }
    assertWellFormed(r.snippet.text, `${label}:sarif-snippet`);
  }
}

function runRedosProbes() {
  const probes = [
    { name: "spaces-50k", text: "Hello " + " ".repeat(50_000) + "world" },
    { name: "newlines-spaces-30k", text: "\n   ".repeat(10_000) + "end" },
    { name: "hashes-50k", text: "#".repeat(50_000) },
    { name: "quotes-backticks-30k", text: "`".repeat(30_000) + " test" },
    { name: "fences-15k", text: "```".repeat(5_000) + " test" },
    { name: "four-backticks-20k", text: "````\n".repeat(4_000) + "end" },
    { name: "var-backticks-line-20k", text: "`` a ` b ".repeat(2_000) + "``" },
    { name: "em-dashes-30k", text: "word " + "—".repeat(30_000) + " word" },
    { name: "table-pipes-30k", text: "| — ".repeat(10_000) + "|" },
    { name: "unclosed-script-10k", text: "<script>".repeat(5_000) + "alert(1)" },
    { name: "unclosed-head-10k", text: "<head>".repeat(5_000) + "hello" },
    { name: "unclosed-comment-10k", text: "<!--".repeat(5_000) + "hello" },
    { name: "unclosed-div-spaces-20k", text: "<div" + " ".repeat(20_000) + "text" },
    { name: "unclosed-a-spaces-20k", text: "<a" + " ".repeat(20_000) + "text" },
    { name: "div-open-15k", text: "<div ".repeat(15_000) },
    { name: "doctype-open-15k", text: "<!doctype ".repeat(15_000) },
    { name: "script-open-close-15k", text: "</script><script ".repeat(15_000) },
    { name: "li-open-15k", text: "<!doctype html><body>" + "<li ".repeat(15_000) },
    { name: "html-div-spaces-20k", text: "<!doctype html><body><div" + " ".repeat(20_000) },
    { name: "html-a-spaces-20k", text: "<!doctype html><body><a" + " ".repeat(20_000) },
    { name: "digits-30k", text: "1".repeat(30_000) },
    { name: "comma-digits-20k", text: "1,".repeat(10_000) },
    { name: "facts-comma-digits-20k", text: "20ms", facts: ["1,".repeat(10_000)] },
    { name: "unclosed-script-html-20k", text: "<!doctype html><body>" + "<script>x".repeat(2_000) },
    { name: "unclosed-comment-html-20k", text: "<!doctype html><body>" + "<!--x".repeat(4_000) },
    { name: "nested-html-tags-20k", text: "<div><span><b>x</b></span></div>".repeat(1_000) },
    { name: "cn-clauses-30k", text: "测试，".repeat(10_000) + "非常安全。" },
    { name: "many-findings-html-15k", text: "seamless ".repeat(2_000) },
  ];

  const results = [];
  for (const p of probes) {
    const t0 = performance.now();
    const report = auditCopy({ text: p.text, facts: p.facts ?? ["40ms"] });
    const html = renderAuditHtml(report, "ReDoS Probe");
    const sarif = renderAuditSarif(report);
    const ms = performance.now() - t0;
    assertReportInvariants(report, `redos:${p.name}`);
    assertHtmlSafe(html, `redos:${p.name}`);
    assertSarifSafe(sarif, undefined, `redos:${p.name}`);
    results.push({ name: p.name, chars: p.text.length, ms: Number(ms.toFixed(2)), findings: report.findings.length });
  }
  return results;
}

const tStart = performance.now();
const rng = createRng(SEED);

let htmlChecked = 0;
let sarifChecked = 0;
let diffChecked = 0;
let determinismChecked = 0;

for (let i = 0; i < ITERATIONS; i += 1) {
  const sample = buildFuzzInput(rng);
  const report = auditCopy({
    text: sample.text,
    locale: sample.locale,
    channel: sample.channel,
    sourceKind: sample.sourceKind,
    facts: sample.facts,
    forbidden: sample.forbidden,
    label: sample.label,
  });
  assertReportInvariants(report, `fuzz#${i}`);

  if (i % 10 === 0) {
    const html = renderAuditHtml(report, sample.title);
    assertHtmlSafe(html, `fuzz#${i}`);
    htmlChecked += 1;

    const sarif = renderAuditSarif(report, { uri: sample.label });
    assertSarifSafe(sarif, sample.label, `fuzz#${i}`);
    sarifChecked += 1;
  }

  if (i % 20 === 0) {
    const afterSample = buildFuzzInput(rng);
    const diff = compareCopy(
      {
        text: sample.text,
        locale: sample.locale,
        channel: sample.channel,
        sourceKind: sample.sourceKind,
        facts: sample.facts,
        forbidden: sample.forbidden,
        label: sample.label,
      },
      { text: afterSample.text },
      sample.title
    );
    assertReportInvariants(diff.before, `fuzz#${i}:before`);
    assertReportInvariants(diff.after, `fuzz#${i}:after`);
    const diffHtml = renderDiffHtml(diff);
    assertHtmlSafe(diffHtml, `fuzz#${i}:diff`);
    diffChecked += 1;
  }

  if (i % 25 === 0) {
    const replay = auditCopy({
      text: sample.text,
      locale: sample.locale,
      channel: sample.channel,
      sourceKind: sample.sourceKind,
      facts: sample.facts,
      forbidden: sample.forbidden,
      label: sample.label,
    });
    assert.deepEqual(replay, report, `fuzz#${i}: non-deterministic output`);
    determinismChecked += 1;
  }
}

const fuzzMs = performance.now() - tStart;
const redosResults = runRedosProbes();
const maxRedosMs = Math.max(...redosResults.map((r) => r.ms));

console.log(
  `[copy-unslop fuzz] seed=${SEED} iterations=${ITERATIONS} crashes=0 (${fuzzMs.toFixed(1)} ms | html=${htmlChecked} sarif=${sarifChecked} diff=${diffChecked} determinism=${determinismChecked})`
);
console.log(`[copy-unslop redos] probes=${redosResults.length} maxMs=${maxRedosMs.toFixed(2)}ms`);
for (const r of redosResults) {
  console.log(`  - ${r.name} (${r.chars} chars, ${r.findings} findings): ${r.ms} ms`);
}
if (maxRedosMs > 50) {
  console.error(`[copy-unslop redos] FAIL: max probe latency ${maxRedosMs}ms > 50ms`);
  process.exit(1);
}
