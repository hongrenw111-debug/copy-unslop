export type Locale = "en" | "zh" | "ja";
export type LocaleOption = Locale | "auto";

export type Channel = "landing" | "launch" | "social" | "ad" | "ecommerce";
export type Dimension = "slop" | "claim" | "compliance" | "structure";
export type Severity = "block" | "warn" | "info";
export type SourceKind = "markdown" | "html" | "text";
export type Grade = "A" | "B" | "C" | "D" | "F";
export type FailThreshold = "block" | "warn" | "none";

export interface CopyInput {
  readonly text: string;
  readonly locale?: LocaleOption;
  readonly channel?: Channel;
  readonly sourceKind?: SourceKind | "auto";
  readonly facts?: readonly string[];
  readonly forbidden?: readonly string[];
  readonly label?: string;
}

export interface NormalizedDocument {
  readonly text: string;
  readonly locale: Locale;
  readonly channel: Channel;
  readonly sourceKind: SourceKind;
  readonly lineStarts: readonly number[];
  readonly sourceLineOffset?: number;
  readonly firstLineColOffset?: number;
  readonly sourceLineMap?: readonly number[];
  readonly stats: {
    readonly chars: number;
    readonly words: number;
    readonly lines: number;
    readonly sentences: number;
  };
}

export interface Finding {
  readonly id: string;
  readonly dimension: Dimension;
  readonly severity: Severity;
  readonly locale: Locale | "any";
  readonly matched: string;
  readonly start: number;
  readonly end: number;
  readonly line: number;
  readonly excerpt: string;
  readonly reason: string;
  readonly suggestion: string;
  readonly basis?: string;
  readonly weight?: number;
}

export interface AuditScores {
  readonly slop: number;
  readonly trust: number;
  readonly overall: number;
  readonly grade: Grade;
  readonly shippable: boolean;
}

export interface AuditCounts {
  readonly block: number;
  readonly warn: number;
  readonly info: number;
  readonly byDimension: Readonly<Record<Dimension, number>>;
}

export interface AuditReport {
  readonly version: "1.0.0";
  readonly label?: string;
  readonly locale: Locale;
  readonly channel: Channel;
  readonly sourceKind: SourceKind;
  readonly stats: {
    readonly chars: number;
    readonly words: number;
    readonly lines: number;
    readonly sentences: number;
    readonly hasFactsWhitelist: boolean;
    readonly factsCount: number;
    readonly extractedClaimsCount: number;
  };
  readonly scores: AuditScores;
  readonly counts: AuditCounts;
  readonly findings: readonly Finding[];
  readonly normalizedText: string;
  readonly sourceLineOffset?: number;
  readonly firstLineColOffset?: number;
  readonly sourceLineMap?: readonly number[];
  readonly facts: readonly string[];
}

export interface DiffLine {
  readonly kind: "equal" | "remove" | "add";
  readonly beforeLine?: number;
  readonly afterLine?: number;
  readonly text: string;
}

export interface DiffDelta {
  readonly overallDelta: number;
  readonly slopDelta: number;
  readonly trustDelta: number;
  readonly blocksDelta: number;
  readonly warnsDelta: number;
  readonly resolvedCount: number;
  readonly remainingCount: number;
  readonly introducedCount: number;
}

export interface DiffReport {
  readonly version: "1.0.0";
  readonly title: string;
  readonly before: AuditReport;
  readonly after: AuditReport;
  readonly delta: DiffDelta;
  readonly lineDiff: readonly DiffLine[];
}

export const SEVERITY_RANK: Readonly<Record<Severity, number>> = {
  block: 0,
  warn: 1,
  info: 2,
};

export const VALID_LOCALES: readonly LocaleOption[] = ["auto", "en", "zh", "ja"];
export const VALID_CHANNELS: readonly Channel[] = ["landing", "launch", "social", "ad", "ecommerce"];
export const VALID_FAIL_THRESHOLDS: readonly FailThreshold[] = ["block", "warn", "none"];

/**
 * 1:1 UTF-16 code-unit full-width fold for ASCII digits, Latin letters, and claim punctuation.
 * Preserves exact character offsets against the original normalizedText.
 */
export function foldFullWidthAscii(text: string): string {
  return text.replace(/[\uFF01-\uFF5E]/g, (ch) => {
    const code = ch.charCodeAt(0) - 0xfee0;
    if (
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      code === 0x23 ||
      code === 0x24 ||
      code === 0x25 ||
      code === 0x2d ||
      code === 0x2e
    ) {
      return String.fromCharCode(code);
    }
    return ch;
  });
}

function maskInlineCodeSpansInLine(line: string): string {
  if (!line.includes("`")) return line;
  const runs: Array<{ start: number; len: number }> = [];
  const lastStartByLen = new Map<number, number>();
  let i = 0;
  while (i < line.length) {
    if (line.charCodeAt(i) === 96) {
      const start = i;
      while (i < line.length && line.charCodeAt(i) === 96) i += 1;
      const len = i - start;
      runs.push({ start, len });
      lastStartByLen.set(len, start);
    } else {
      i += 1;
    }
  }
  if (runs.length < 2) return line;

  const out: string[] = [];
  let cursor = 0;
  let rIdx = 0;
  while (rIdx < runs.length) {
    const open = runs[rIdx]!;
    if ((lastStartByLen.get(open.len) ?? -1) <= open.start) {
      rIdx += 1;
      continue;
    }
    let matchIdx = -1;
    for (let j = rIdx + 1; j < runs.length; j += 1) {
      if (runs[j]!.len === open.len) {
        matchIdx = j;
        break;
      }
    }
    if (matchIdx === -1) {
      rIdx += 1;
      continue;
    }
    const close = runs[matchIdx]!;
    const end = close.start + close.len;
    if (open.start > cursor) out.push(line.slice(cursor, open.start));
    out.push(" ".repeat(end - open.start));
    cursor = end;
    rIdx = matchIdx + 1;
  }
  if (cursor === 0) return line;
  if (cursor < line.length) out.push(line.slice(cursor));
  return out.join("");
}

/**
 * Replace characters inside Markdown fenced code blocks (>=3 backticks) and
 * CommonMark inline code spans (matching N-to-N backticks on the line) with
 * spaces (preserving newlines and exact 1:1 UTF-16 offsets) in O(N) time.
 */
export function maskMarkdownNonProse(text: string): string {
  if (!text.includes("`")) return text;

  const fences: Array<{ lineStart: number; lineEnd: number; len: number; isClosing: boolean }> = [];
  let pos = 0;
  while (pos <= text.length) {
    const nl = text.indexOf("\n", pos);
    const lineEnd = nl === -1 ? text.length : nl;
    let p = pos;
    while (p < lineEnd && (text.charCodeAt(p) === 32 || text.charCodeAt(p) === 9)) p += 1;
    if (p < lineEnd && text.charCodeAt(p) === 96) {
      const tickStart = p;
      while (p < lineEnd && text.charCodeAt(p) === 96) p += 1;
      const len = p - tickStart;
      if (len >= 3) {
        let restOnlyWs = true;
        let restHasTick = false;
        for (let k = p; k < lineEnd; k += 1) {
          const c = text.charCodeAt(k);
          if (c === 96) {
            restHasTick = true;
            restOnlyWs = false;
            break;
          }
          if (c !== 32 && c !== 9) restOnlyWs = false;
        }
        if (!restHasTick) {
          fences.push({ lineStart: pos, lineEnd, len, isClosing: restOnlyWs });
        }
      }
    }
    if (nl === -1) break;
    pos = nl + 1;
  }

  const fenceRanges: Array<{ start: number; end: number }> = [];
  if (fences.length >= 2) {
    const maxCloseAfter = new Array<number>(fences.length).fill(0);
    for (let i = fences.length - 2; i >= 0; i -= 1) {
      const next = fences[i + 1]!;
      maxCloseAfter[i] = Math.max(maxCloseAfter[i + 1]!, next.isClosing ? next.len : 0);
    }
    let i = 0;
    while (i < fences.length) {
      const open = fences[i]!;
      if (maxCloseAfter[i]! < open.len) {
        i += 1;
        continue;
      }
      let closeIdx = -1;
      for (let j = i + 1; j < fences.length; j += 1) {
        if (fences[j]!.isClosing && fences[j]!.len >= open.len) {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx === -1) {
        i += 1;
        continue;
      }
      fenceRanges.push({ start: open.lineStart, end: fences[closeIdx]!.lineEnd });
      i = closeIdx + 1;
    }
  }

  const maskPlainChunk = (chunk: string): string => {
    if (!chunk.includes("`")) return chunk;
    const lines = chunk.split("\n");
    for (let li = 0; li < lines.length; li += 1) {
      lines[li] = maskInlineCodeSpansInLine(lines[li]!);
    }
    return lines.join("\n");
  };

  if (fenceRanges.length === 0) {
    return maskPlainChunk(text);
  }

  const out: string[] = [];
  let cursor = 0;
  for (const r of fenceRanges) {
    if (r.start > cursor) {
      out.push(maskPlainChunk(text.slice(cursor, r.start)));
    }
    out.push(text.slice(r.start, r.end).replace(/[^\n]/g, " "));
    cursor = r.end;
  }
  if (cursor < text.length) {
    out.push(maskPlainChunk(text.slice(cursor)));
  }
  return out.join("");
}

/**
 * Slice an excerpt around [start, end) without splitting UTF-16 surrogate pairs.
 */
export function buildSafeExcerpt(text: string, start: number, end: number, radius = 28): string {
  let from = Math.max(0, start - radius);
  let to = Math.min(text.length, end + radius);
  if (from > 0 && from < text.length) {
    const code = text.charCodeAt(from);
    if (code >= 0xdc00 && code <= 0xdfff) from += 1;
  }
  if (to > 0 && to < text.length) {
    const code = text.charCodeAt(to - 1);
    if (code >= 0xd800 && code <= 0xdbff) to -= 1;
  }
  if (to < from) to = from;
  const snippet = text.slice(from, to).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "..." : ""}${snippet}${to < text.length ? "..." : ""}`;
}
