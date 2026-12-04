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

/**
 * Replace characters inside Markdown fenced code blocks and inline code spans
 * with spaces (preserving newlines and exact 1:1 UTF-16 offsets) so docs quoting
 * examples or CLI flags do not trigger prose/compliance false positives.
 */
export function maskMarkdownNonProse(text: string): string {
  const preserveNewlines = (m: string) => m.replace(/[^\n]/g, " ");
  return text
    .replace(/```[\s\S]*?```/g, preserveNewlines)
    .replace(/`[^`\n]+`/g, preserveNewlines);
}
