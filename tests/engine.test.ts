import assert from "node:assert/strict";
import test from "node:test";
import { auditCopy, compareCopy, detectLocale, normalizeInput } from "../src/index.js";

test("detectLocale distinguishes EN, ZH, and JA accurately", () => {
  assert.equal(detectLocale("Fast local SQLite search for production logs."), "en");
  assert.equal(detectLocale("这款面霜主打神经酰胺基础保湿，适合换季干敏肌。"), "zh");
  assert.equal(detectLocale("本体重量は98gで、USB-Cで約2時間充電できます。"), "ja");
});

test("normalizeInput strips HTML script/style tags and preserves readable lines", () => {
  const html = `<!doctype html><html><head><style>.x{color:red}</style><script>alert("xss")</script></head><body><h1>Unlock the power of seamless AI</h1><p>Only $9/month &amp; 100% guaranteed results.</p></body></html>`;
  const doc = normalizeInput({ text: html });
  assert.equal(doc.sourceKind, "html");
  assert.equal(doc.locale, "en");
  assert.ok(!doc.text.includes("alert"));
  assert.ok(!doc.text.includes("color:red"));
  assert.ok(doc.text.includes("Unlock the power of seamless AI"));
  assert.ok(doc.text.includes("$9/month & 100% guaranteed results."));
});

test("EN engine catches buzzwords, FTC guarantees, #1 claims, and scale hallucinations", () => {
  const copy = [
    "Unlock the full potential with our revolutionary AI-powered cron platform — seamless — effortless — world-class.",
    "Trusted by 12,000+ engineering teams, rated #1 platform, with 99.9% guaranteed uptime and guaranteed ROI at $5/month.",
    "It doesn't just watch jobs, it transforms synergy.",
  ].join("\n");

  const report = auditCopy({
    text: copy,
    channel: "launch",
    facts: ["Pricing starts at $12 per month", "Tested across 42 cron jobs"],
  });

  const ids = new Set(report.findings.map((f) => f.id));
  assert.ok(ids.has("slop.en.ai_vocab"));
  assert.ok(ids.has("slop.en.unlock_empower"));
  assert.ok(ids.has("slop.en.not_just_but"));
  assert.ok(ids.has("structure.em_dash_overload"));
  assert.ok(ids.has("compliance.en.ftc_guarantee"));
  assert.ok(ids.has("compliance.en.unverified_superlative"));
  assert.ok(ids.has("claim.ungrounded_number"));
  assert.ok(ids.has("claim.ungrounded_authority"));
  assert.equal(report.scores.shippable, false);
  assert.ok(report.scores.overall <= 59, "Any block must cap overall <= 59");
});

test("ZH engine enforces PRC Ad Law, Xiaohongshu rules, and avoids calibrated false positives", () => {
  const bad =
    "家人们谁懂啊，全网销量第一！7天彻底修复屏障、根治敏感肌，三甲医院皮肤科医生强推，只要79元。评论区扣【券】私信发你，加我VX领取！";
  const badReport = auditCopy({
    text: bad,
    channel: "social",
    facts: ["官方日常售价159元", "净含量50ml"],
  });
  const badIds = new Set(badReport.findings.map((f) => f.id));
  assert.ok(badIds.has("slop.zh.oily_hype"));
  assert.ok(badIds.has("compliance.zh.ad_law_absolute_hard"));
  assert.ok(badIds.has("compliance.zh.medical_cure_claim"));
  assert.ok(badIds.has("compliance.zh.traffic_diversion"));
  assert.ok(badIds.has("compliance.zh.engagement_bait"));
  assert.ok(badIds.has("claim.ungrounded_number"));
  assert.ok(badIds.has("claim.ungrounded_authority"));

  // Calibrated false-positive corpus from real production traps:
  // "5.4支持", "头梁一折", "第1步", "最多花3分钟", "收藏免得找不到", "2026年", "1支", negation "不根治"
  const clean =
    "2026年新款蓝牙5.4支持双设备切换，头梁一折就能放进通勤包。第1步开机配对，最多花3分钟完成设置，包装内含1支便携收纳袋。建议先收藏免得下次找不到。本品为日常护理品，不根治任何皮肤病。售价159元，50ml装。";
  const cleanReport = auditCopy({
    text: clean,
    channel: "social",
    facts: ["蓝牙5.4", "3分钟设置", "售价159元", "50ml"],
  });
  assert.equal(cleanReport.counts.block, 0, `Unexpected blocks: ${JSON.stringify(cleanReport.findings)}`);
  assert.equal(cleanReport.counts.warn, 0, `Unexpected warns: ${JSON.stringify(cleanReport.findings)}`);
  assert.equal(cleanReport.scores.shippable, true);
});

test("JA engine catches translationese, Keihin-Hyojiho No.1, Yakkiho medical cure, and supports grounded specs", () => {
  const bad =
    "現代の忙しいあなたに革新的なソリューション。肌ケアだけでなく、毎日もシームレスな体験へ。業界No.1でシミを完治、100%効果を保証。皮膚科医監修で今だけ限定半額の4,450円。";
  const badReport = auditCopy({
    text: bad,
    channel: "ecommerce",
    facts: ["販売価格：8,900円（税込）", "本体重量：98g"],
  });
  const ids = new Set(badReport.findings.map((f) => f.id));
  assert.ok(ids.has("slop.ja.translationese"));
  assert.ok(ids.has("slop.ja.not_just_but"));
  assert.ok(ids.has("slop.ja.era_opener"));
  assert.ok(ids.has("compliance.ja.keihin_no1"));
  assert.ok(ids.has("compliance.ja.keihin_absolute"));
  assert.ok(ids.has("compliance.ja.yakkiho_medical"));
  assert.ok(ids.has("compliance.ja.keihin_urgency"));
  assert.ok(ids.has("claim.ungrounded_number"));
  assert.ok(ids.has("claim.ungrounded_authority"));

  // Grounded Japanese copy with thousands separator normalization & survey citation allow-window
  const clean =
    "本体重量は98g、販売価格は8,900円（税込）です。自社調べ※（2026年10月）の社内比較で軽量モデルとして展開しています。";
  const cleanReport = auditCopy({
    text: clean,
    channel: "ecommerce",
    facts: ["本体重量98g", "価格8900円", "2026年10月"],
  });
  assert.equal(cleanReport.counts.block, 0, `Unexpected JA blocks: ${JSON.stringify(cleanReport.findings)}`);
  assert.equal(cleanReport.scores.shippable, true);
});

test("Zero-config mode (no --facts) warns on unverified stats without hard-blocking ordinary specs", () => {
  const report = auditCopy({
    text: "Our CLI runs 5x faster with 99.9% accuracy and is FDA approved for clinics.",
  });
  const ids = new Set(report.findings.map((f) => f.id));
  assert.ok(ids.has("claim.unverified_stat"));
  assert.ok(ids.has("claim.unverified_authority"));
  assert.equal(report.counts.block, 0);
  assert.ok(report.counts.warn >= 3);
});

test("Facts range expansion accepts endpoints and sentence-scoped negation prevents false positives without leaking across periods", () => {
  const report = auditCopy({
    text: "Typical latency is 40ms on a 2GB archive. We never guarantee 100% results or cure acne.",
    facts: ["Typical query latency is 40ms to 120ms on a 2GB archive", "100%"],
  });
  assert.equal(report.counts.block, 0, `Unexpected blocks: ${JSON.stringify(report.findings)}`);
  assert.equal(report.scores.shippable, true);

  // Negation in previous sentence must NOT suppress medical cure block in the next sentence
  const crossSentence = auditCopy({
    text: "Not a heavy app. It cures acne overnight.",
  });
  assert.ok(crossSentence.findings.some((f) => f.id === "compliance.en.medical_cure"));
});

test("compareCopy computes accurate deltas and line diffs", () => {
  const diff = compareCopy(
    {
      text: "Unlock seamless synergy with 10x speed and 100% guaranteed results!\nLine two stays.",
      facts: ["Runs in 18ms"],
    },
    {
      text: "Runs in 18ms locally.\nLine two stays.",
    },
    "Unit Diff"
  );
  assert.ok(diff.delta.overallDelta > 40);
  assert.ok(diff.delta.slopDelta < 0);
  assert.equal(diff.after.counts.block, 0);
  assert.equal(diff.delta.introducedCount, 0);
  assert.ok(diff.lineDiff.some((l) => l.kind === "equal" && l.text === "Line two stays."));
  assert.ok(diff.lineDiff.some((l) => l.kind === "remove"));
  assert.ok(diff.lineDiff.some((l) => l.kind === "add"));
});
