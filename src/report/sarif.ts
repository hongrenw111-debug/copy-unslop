import type { AuditReport, Finding, Severity } from "../domain/types.js";

export interface SarifOptions {
  readonly uri?: string;
  readonly toolVersion?: string;
}

type SarifLevel = "error" | "warning" | "note";

function toSarifLevel(severity: Severity): SarifLevel {
  if (severity === "block") return "error";
  if (severity === "warn") return "warning";
  return "note";
}

function sanitizeArtifactUri(raw?: string): string {
  if (!raw) return "copy.txt";
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-") return "stdin";
  const posix = trimmed.replace(/\\/g, "/");

  const hasScheme = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(posix);
  const hasDrive = /^[A-Za-z]:/.test(posix);
  const isAbs = hasScheme || hasDrive || posix.startsWith("/") || posix.startsWith("//");

  const stack: string[] = [];
  let escapedRoot = false;
  for (const seg of posix.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0) stack.pop();
      else escapedRoot = true;
      continue;
    }
    stack.push(seg);
  }

  let kept: string[];
  if (isAbs || escapedRoot) {
    const cleanLeaf = [...stack]
      .reverse()
      .find((seg) => !seg.includes(":") && seg !== "." && seg !== "..");
    kept = cleanLeaf ? [cleanLeaf] : ["copy.txt"];
  } else {
    kept = stack.length > 0 ? stack : ["copy.txt"];
  }

  return kept.map((seg) => encodeURIComponent(seg)).join("/");
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function offsetToLineCol(
  lineStarts: readonly number[],
  offset: number,
  textLen: number
): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, textLen));
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid]! <= clamped) lo = mid + 1;
    else hi = mid - 1;
  }
  const idx = Math.max(0, hi);
  return {
    line: idx + 1,
    column: clamped - lineStarts[idx]! + 1,
  };
}

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((c << 5) | i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

function formatMessage(f: Finding): string {
  const parts = [`${f.reason}`];
  if (f.basis) parts.push(`Basis: ${f.basis}.`);
  if (f.suggestion) parts.push(`Suggestion: ${f.suggestion}`);
  return parts.join(" ");
}

export function renderAuditSarif(report: AuditReport, options: SarifOptions = {}): string {
  const uri = sanitizeArtifactUri(options.uri ?? report.label);
  const lineStarts = computeLineStarts(report.normalizedText);
  const textLen = report.normalizedText.length;

  const rulesById = new Map<string, Finding>();
  for (const f of report.findings) {
    if (!rulesById.has(f.id)) rulesById.set(f.id, f);
  }

  const rules = [...rulesById.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, sample]) => ({
      id,
      name: id,
      shortDescription: { text: sample.reason },
      help: { text: sample.suggestion },
      defaultConfiguration: { level: toSarifLevel(sample.severity) },
      properties: {
        dimension: sample.dimension,
        locale: sample.locale,
        ...(sample.basis ? { basis: sample.basis } : {}),
        tags: ["copy-unslop", sample.dimension, sample.locale],
      },
    }));

  const lineOffset = report.sourceLineOffset ?? 0;
  const colOffset = report.firstLineColOffset ?? 0;
  const lineMap = report.sourceLineMap;
  const mapSourceLine = (normLine: number): number => {
    if (lineMap && normLine >= 1 && normLine <= lineMap.length) {
      return lineMap[normLine - 1]!;
    }
    return normLine + lineOffset;
  };

  const results = report.findings.map((f) => {
    const rawStart = offsetToLineCol(lineStarts, f.start, textLen);
    const endOffset = Math.max(f.end, Math.min(textLen, f.start + 1));
    const rawEnd = offsetToLineCol(lineStarts, endOffset, textLen);

    const startLine = mapSourceLine(rawStart.line);
    const startColumn = !lineMap && rawStart.line === 1 ? rawStart.column + colOffset : rawStart.column;
    const endLine = mapSourceLine(rawEnd.line);
    const endColumn = !lineMap && rawEnd.line === 1 ? rawEnd.column + colOffset : rawEnd.column;
    const fingerprint = fnv1aHex(`${uri}|${f.id}|${startLine}:${startColumn}|${f.matched}`);

    return {
      ruleId: f.id,
      level: toSarifLevel(f.severity),
      message: { text: formatMessage(f) },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri },
            region: {
              startLine,
              startColumn,
              endLine,
              endColumn,
              snippet: { text: f.excerpt },
            },
          },
        },
      ],
      partialFingerprints: {
        primaryLocationLineHash: fingerprint,
      },
      properties: {
        dimension: f.dimension,
        severity: f.severity,
        matched: f.matched,
        ...(f.basis ? { basis: f.basis } : {}),
      },
    };
  });

  const sarif = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "copy-unslop",
            version: options.toolVersion ?? report.version,
            informationUri: "https://github.com/hongrenw111-debug/copy-unslop",
            rules,
          },
        },
        invocations: [
          {
            executionSuccessful: true,
            properties: {
              locale: report.locale,
              channel: report.channel,
              overallScore: report.scores.overall,
              slopScore: report.scores.slop,
              trustScore: report.scores.trust,
              grade: report.scores.grade,
              shippable: report.scores.shippable,
            },
          },
        ],
        results,
      },
    ],
  };

  return `${JSON.stringify(sarif, null, 2)}\n`;
}
