import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { auditCopy } from "../dist/src/index.js";

const corpusPath = path.resolve("bench/corpus.json");
const cases = JSON.parse(fs.readFileSync(corpusPath, "utf8"));
const jsonMode = process.argv.includes("--json");

// Warmup JIT
for (const c of cases) {
  auditCopy({ text: c.text, locale: "auto", channel: c.channel, facts: c.facts });
}

const latencies = [];
const perLocale = {
  en: { tp: 0, fp: 0, tn: 0, fn: 0, localeHits: 0, total: 0 },
  zh: { tp: 0, fp: 0, tn: 0, fn: 0, localeHits: 0, total: 0 },
  ja: { tp: 0, fp: 0, tn: 0, fn: 0, localeHits: 0, total: 0 },
};
const failures = [];

for (const c of cases) {
  const t0 = performance.now();
  const report = auditCopy({
    text: c.text,
    locale: "auto",
    channel: c.channel,
    facts: c.facts,
    label: c.id,
  });
  const dt = performance.now() - t0;
  latencies.push(dt);

  const bucket = perLocale[c.locale];
  bucket.total += 1;
  const localeOk = report.locale === c.locale;
  if (localeOk) bucket.localeHits += 1;

  // Positive = should HOLD (expectedShippable === false); Negative = should SHIP (expectedShippable === true)
  const expectedHold = !c.expectedShippable;
  const actualHold = !report.scores.shippable;
  const blockFloorOk = report.counts.block >= (c.expectedBlockMin ?? 0);

  if (expectedHold && actualHold) bucket.tp += 1;
  else if (!expectedHold && actualHold) bucket.fp += 1;
  else if (!expectedHold && !actualHold) bucket.tn += 1;
  else bucket.fn += 1;

  if (actualHold !== expectedHold || !localeOk || !blockFloorOk) {
    failures.push({
      id: c.id,
      expectedLocale: c.locale,
      actualLocale: report.locale,
      expectedShippable: c.expectedShippable,
      actualShippable: report.scores.shippable,
      expectedBlockMin: c.expectedBlockMin ?? 0,
      actualBlocks: report.counts.block,
      overall: report.scores.overall,
      findings: report.findings.map((f) => `[${f.severity}] ${f.id}: "${f.matched}"`),
    });
  }
}

// 10-round latency stability sweep
const sweepMs = [];
for (let r = 0; r < 10; r += 1) {
  for (const c of cases) {
    const t0 = performance.now();
    auditCopy({ text: c.text, locale: "auto", channel: c.channel, facts: c.facts });
    sweepMs.push(performance.now() - t0);
  }
}
sweepMs.sort((a, b) => a - b);
const p50 = sweepMs[Math.floor(sweepMs.length * 0.5)] ?? 0;
const p95 = sweepMs[Math.floor(sweepMs.length * 0.95)] ?? 0;
const p99 = sweepMs[Math.floor(sweepMs.length * 0.99)] ?? 0;

function calcMetrics(b) {
  const precision = b.tp + b.fp === 0 ? 1 : b.tp / (b.tp + b.fp);
  const recall = b.tp + b.fn === 0 ? 1 : b.tp / (b.tp + b.fn);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  const fpr = b.fp + b.tn === 0 ? 0 : b.fp / (b.fp + b.tn);
  return {
    total: b.total,
    tp: b.tp,
    fp: b.fp,
    tn: b.tn,
    fn: b.fn,
    precision: Number((precision * 100).toFixed(2)),
    recall: Number((recall * 100).toFixed(2)),
    f1: Number((f1 * 100).toFixed(2)),
    fpr: Number((fpr * 100).toFixed(2)),
    localeAccuracy: Number(((b.localeHits / b.total) * 100).toFixed(2)),
  };
}

const totalBucket = {
  tp: perLocale.en.tp + perLocale.zh.tp + perLocale.ja.tp,
  fp: perLocale.en.fp + perLocale.zh.fp + perLocale.ja.fp,
  tn: perLocale.en.tn + perLocale.zh.tn + perLocale.ja.tn,
  fn: perLocale.en.fn + perLocale.zh.fn + perLocale.ja.fn,
  localeHits: perLocale.en.localeHits + perLocale.zh.localeHits + perLocale.ja.localeHits,
  total: cases.length,
};

const summary = {
  corpusSize: cases.length,
  overall: calcMetrics(totalBucket),
  byLocale: {
    en: calcMetrics(perLocale.en),
    zh: calcMetrics(perLocale.zh),
    ja: calcMetrics(perLocale.ja),
  },
  latencyMs: {
    samples: sweepMs.length,
    p50: Number(p50.toFixed(3)),
    p95: Number(p95.toFixed(3)),
    p99: Number(p99.toFixed(3)),
  },
  failures,
};

if (jsonMode) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  const o = summary.overall;
  console.log(
    `[copy-unslop bench] ${summary.corpusSize} cases | Precision ${o.precision}% | Recall ${o.recall}% | F1 ${o.f1}% | FPR ${o.fpr}% | Locale ${o.localeAccuracy}%`
  );
  console.log(
    `  Latency (${summary.latencyMs.samples} runs): p50=${summary.latencyMs.p50}ms p95=${summary.latencyMs.p95}ms p99=${summary.latencyMs.p99}ms`
  );
  for (const loc of ["en", "zh", "ja"]) {
    const m = summary.byLocale[loc];
    console.log(
      `  [${loc.toUpperCase()}] n=${m.total} TP=${m.tp} FP=${m.fp} TN=${m.tn} FN=${m.fn} | P=${m.precision}% R=${m.recall}% FPR=${m.fpr}%`
    );
  }
  if (failures.length > 0) {
    console.log(`\nMismatches (${failures.length}):`);
    for (const f of failures) {
      console.log(
        `  - ${f.id}: shippable=${f.actualShippable} (exp ${f.expectedShippable}), locale=${f.actualLocale} (exp ${f.expectedLocale}), blocks=${f.actualBlocks} (min ${f.expectedBlockMin}), overall=${f.overall}`
      );
      for (const hit of f.findings) console.log(`      ${hit}`);
    }
  }
}

process.exit(failures.length > 0 ? 1 : 0);
