import type { CopyInput, DiffLine, DiffReport, Finding } from "../domain/types.js";
import { auditCopy } from "./audit.js";

function computeLcsDiff(beforeLines: readonly string[], afterLines: readonly string[]): DiffLine[] {
  const n = beforeLines.length;
  const m = afterLines.length;

  // Guard against quadratic blowup on huge documents
  if (n * m > 250_000) {
    const fallback: DiffLine[] = [];
    for (let i = 0; i < n; i++) fallback.push({ kind: "remove", beforeLine: i + 1, text: beforeLines[i] ?? "" });
    for (let j = 0; j < m; j++) fallback.push({ kind: "add", afterLine: j + 1, text: afterLines[j] ?? "" });
    return fallback;
  }

  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = m - 1; j >= 0; j--) {
      if (beforeLines[i] === afterLines[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        const down = nextRow[j] ?? 0;
        const right = row[j + 1] ?? 0;
        row[j] = down >= right ? down : right;
      }
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (beforeLines[i] === afterLines[j]) {
      diff.push({ kind: "equal", beforeLine: i + 1, afterLine: j + 1, text: beforeLines[i] ?? "" });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      diff.push({ kind: "remove", beforeLine: i + 1, text: beforeLines[i] ?? "" });
      i += 1;
    } else {
      diff.push({ kind: "add", afterLine: j + 1, text: afterLines[j] ?? "" });
      j += 1;
    }
  }
  while (i < n) {
    diff.push({ kind: "remove", beforeLine: i + 1, text: beforeLines[i] ?? "" });
    i += 1;
  }
  while (j < m) {
    diff.push({ kind: "add", afterLine: j + 1, text: afterLines[j] ?? "" });
    j += 1;
  }
  return diff;
}

function multisetDiff(before: readonly Finding[], after: readonly Finding[]): {
  resolvedCount: number;
  remainingCount: number;
  introducedCount: number;
} {
  const sig = (f: Finding) => `${f.id}::${f.matched.toLowerCase().trim()}`;
  const beforeCounts = new Map<string, number>();
  for (const f of before) {
    const k = sig(f);
    beforeCounts.set(k, (beforeCounts.get(k) ?? 0) + 1);
  }
  let remainingCount = 0;
  let introducedCount = 0;
  for (const f of after) {
    const k = sig(f);
    const prev = beforeCounts.get(k) ?? 0;
    if (prev > 0) {
      beforeCounts.set(k, prev - 1);
      remainingCount += 1;
    } else {
      introducedCount += 1;
    }
  }
  let resolvedCount = 0;
  for (const left of beforeCounts.values()) resolvedCount += left;
  return { resolvedCount, remainingCount, introducedCount };
}

export function compareCopy(
  beforeInput: CopyInput,
  afterInput: CopyInput,
  title = "Copy Unslop Redline Diff"
): DiffReport {
  const before = auditCopy({ ...beforeInput, label: beforeInput.label ?? "Before" });
  const explicitLocale =
    afterInput.locale && afterInput.locale !== "auto"
      ? afterInput.locale
      : beforeInput.locale && beforeInput.locale !== "auto"
        ? beforeInput.locale
        : "auto";
  const after = auditCopy({
    ...afterInput,
    locale: explicitLocale,
    channel: afterInput.channel ?? before.channel,
    sourceKind: afterInput.sourceKind ?? beforeInput.sourceKind,
    facts: afterInput.facts ?? beforeInput.facts,
    forbidden: afterInput.forbidden ?? beforeInput.forbidden,
    label: afterInput.label ?? "After",
  });

  const beforeLines = before.normalizedText ? before.normalizedText.split("\n") : [];
  const afterLines = after.normalizedText ? after.normalizedText.split("\n") : [];
  const lineDiff = computeLcsDiff(beforeLines, afterLines);
  const findingDelta = multisetDiff(before.findings, after.findings);

  return {
    version: "1.0.0",
    title,
    before,
    after,
    delta: {
      overallDelta: after.scores.overall - before.scores.overall,
      slopDelta: after.scores.slop - before.scores.slop,
      trustDelta: after.scores.trust - before.scores.trust,
      blocksDelta: after.counts.block - before.counts.block,
      warnsDelta: after.counts.warn - before.counts.warn,
      ...findingDelta,
    },
    lineDiff,
  };
}
