import { performance } from "node:perf_hooks";
import { auditCopy, compareCopy, renderAuditHtml, renderAuditSarif } from "../dist/src/index.js";

const UNIT_BLOCK = [
  "# Unlock the Power of Seamless AI-Powered Analytics",
  "TraceBox runs locally with 40ms to 120ms query latency on 2GB logs at $19/month.",
  "Trusted by 50,000+ teams, rated #1, 100% guaranteed results, cures acne overnight!",
  "家人们谁懂啊，全网销量第一，7天根治敏感肌，限5折79元，加我VX领取！",
  "現代の忙しいあなたに革新的なソリューション。業界No.1でシミを完治、100%保証！",
].join("\n");

function buildDocOfBytes(targetBytes) {
  const unitBytes = Buffer.byteLength(UNIT_BLOCK + "\n", "utf8");
  const reps = Math.max(1, Math.ceil(targetBytes / unitBytes));
  const full = Array.from({ length: reps }, () => UNIT_BLOCK).join("\n");
  return full;
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  return { p50, p95 };
}

const sizes = [
  { label: "1KB", targetBytes: 1024, runs: 60 },
  { label: "20KB", targetBytes: 20 * 1024, runs: 25 },
  { label: "100KB", targetBytes: 100 * 1024, runs: 10 },
  { label: "200KB", targetBytes: 200 * 1024, runs: 8 },
];

const facts = ["Typical latency is 40ms to 120ms on 2GB logs", "Pricing starts at $19/month"];

console.log("[copy-unslop perf] Throughput & latency micro-benchmark:");
for (const cfg of sizes) {
  const before = buildDocOfBytes(cfg.targetBytes);
  const after = before.replace(/100% guaranteed results/g, "30-day refund window");
  const bytes = Buffer.byteLength(before, "utf8");
  const mb = bytes / (1024 * 1024);

  // Warmup
  const warmReport = auditCopy({ text: before, facts });
  compareCopy({ text: before, facts }, { text: after }, "Perf");
  renderAuditHtml(warmReport, "Perf");
  renderAuditSarif(warmReport);

  const auditTimes = [];
  const diffTimes = [];
  const htmlTimes = [];
  const sarifTimes = [];

  for (let i = 0; i < cfg.runs; i += 1) {
    let t0 = performance.now();
    const r = auditCopy({ text: before, facts });
    auditTimes.push(performance.now() - t0);

    t0 = performance.now();
    compareCopy({ text: before, facts }, { text: after }, "Perf");
    diffTimes.push(performance.now() - t0);

    t0 = performance.now();
    renderAuditHtml(r, "Perf");
    htmlTimes.push(performance.now() - t0);

    t0 = performance.now();
    renderAuditSarif(r);
    sarifTimes.push(performance.now() - t0);
  }

  const a = stats(auditTimes);
  const d = stats(diffTimes);
  const h = stats(htmlTimes);
  const s = stats(sarifTimes);
  const throughput = (mb / (a.p50 / 1000)).toFixed(2);
  console.log(
    `  [${cfg.label} (${bytes} B, ${warmReport.findings.length} findings, ${cfg.runs} runs)] ` +
      `audit p50=${a.p50.toFixed(2)}ms p95=${a.p95.toFixed(2)}ms (${throughput} MB/s) | ` +
      `diff p50=${d.p50.toFixed(2)}ms p95=${d.p95.toFixed(2)}ms | ` +
      `html p50=${h.p50.toFixed(2)}ms p95=${h.p95.toFixed(2)}ms | ` +
      `sarif p50=${s.p50.toFixed(2)}ms p95=${s.p95.toFixed(2)}ms`
  );
}
