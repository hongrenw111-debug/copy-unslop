import {
  SEVERITY_RANK,
  type AuditReport,
  type CopyInput,
  type Dimension,
  type Finding,
  type Grade,
} from "../domain/types.js";
import { normalizeInput } from "../ingest/normalize.js";
import { evaluateClaimGrounding } from "../rules/claim-grounding.js";
import { evaluateCompliance } from "../rules/compliance-rules.js";
import { evaluateSlopAndStructure } from "../rules/slop-rules.js";

function gradeFromScore(score: number): Grade {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 55) return "D";
  return "F";
}

function deduplicateAndSort(raw: readonly Finding[]): Finding[] {
  const map = new Map<string, Finding>();
  for (const f of raw) {
    const key = `${f.id}::${f.start}::${f.end}::${f.matched}`;
    if (!map.has(key)) map.set(key, f);
  }
  return [...map.values()].sort((a, b) => {
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;
    if (a.start !== b.start) return a.start - b.start;
    return a.id.localeCompare(b.id);
  });
}

export function auditCopy(input: CopyInput): AuditReport {
  const doc = normalizeInput(input);
  const facts = (input.facts ?? []).map((f) => f.trim()).filter(Boolean);
  const forbidden = (input.forbidden ?? []).map((f) => f.trim()).filter(Boolean);

  const slopFindings = evaluateSlopAndStructure(doc);
  const complianceFindings = evaluateCompliance(doc, forbidden);
  const claimResult = evaluateClaimGrounding(doc, facts);

  const findings = deduplicateAndSort([
    ...slopFindings,
    ...complianceFindings,
    ...claimResult.findings,
  ]);

  const byDimension: Record<Dimension, number> = {
    slop: 0,
    claim: 0,
    compliance: 0,
    structure: 0,
  };
  let block = 0;
  let warn = 0;
  let info = 0;

  let slopWeight = 0;
  let trustPenalty = 0;

  for (const f of findings) {
    byDimension[f.dimension] += 1;
    if (f.severity === "block") block += 1;
    else if (f.severity === "warn") warn += 1;
    else info += 1;

    if (f.dimension === "slop" || f.dimension === "structure") {
      slopWeight += f.weight ?? 1.0;
    } else {
      if (f.severity === "block") trustPenalty += 22;
      else if (f.severity === "warn") trustPenalty += 7;
      else trustPenalty += 2;
    }
  }

  const slopScore = Math.min(100, Math.round(slopWeight * 10));
  const trustScore = Math.max(0, Math.min(100, 100 - trustPenalty));
  let overall = Math.round(trustScore * 0.6 + (100 - slopScore) * 0.4);
  if (block > 0) {
    overall = Math.min(overall, 59);
  }

  return {
    version: "1.0.0",
    label: input.label,
    locale: doc.locale,
    channel: doc.channel,
    sourceKind: doc.sourceKind,
    stats: {
      ...doc.stats,
      hasFactsWhitelist: facts.length > 0,
      factsCount: facts.length,
      extractedClaimsCount: claimResult.extractedClaimsCount,
    },
    scores: {
      slop: slopScore,
      trust: trustScore,
      overall,
      grade: gradeFromScore(overall),
      shippable: block === 0 && overall >= 70,
    },
    counts: {
      block,
      warn,
      info,
      byDimension,
    },
    findings,
    normalizedText: doc.text,
    sourceLineOffset: doc.sourceLineOffset ?? 0,
    firstLineColOffset: doc.firstLineColOffset ?? 0,
    ...(doc.sourceLineMap ? { sourceLineMap: doc.sourceLineMap } : {}),
    facts,
  };
}
