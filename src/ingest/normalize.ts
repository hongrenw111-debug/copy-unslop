import {
  buildSafeExcerpt,
  type Channel,
  type CopyInput,
  type Locale,
  type LocaleOption,
  type NormalizedDocument,
  type SourceKind,
} from "../domain/types.js";

const HTML_DOC_PREFIX_RE = /^\s*(?:<!doctype\s+html\b|<html\b|<head\b|<body\b)/i;
const HTML_BLOCK_TAG_RE = /<\/?(?:html|head|body|main|section|article|aside|header|footer|nav|div|h[1-6]|p|ul|ol|li|table|thead|tbody|tr|blockquote|pre|hr)\b[^>]*>/gi;
const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---\r?\n/;
const INLINE_TAG_RE = /<\/?(?:a|abbr|b|bdi|bdo|cite|code|data|del|dfn|em|font|i|ins|kbd|label|mark|q|rb|rp|rt|rtc|ruby|s|samp|small|span|strong|sub|sup|time|u|var|wbr)\b(?:\s+[^<>]*?)?\/?>/gi;
const GENERIC_HTML_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^<>]*?)?\/?>/g;

const HTML_ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&mdash;": "—",
  "&ndash;": "–",
  "&hellip;": "...",
  "&copy;": "©",
  "&yen;": "¥",
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp|mdash|ndash|hellip|copy|yen|#39|#x27);/gi, (ent) => {
      return HTML_ENTITIES[ent.toLowerCase()] ?? ent;
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function stripHtmlToReadableText(raw: string): string {
  let out = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:h[1-6]|p|div|section|article|li|tr|blockquote|header|footer|main|aside|nav)\s*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(INLINE_TAG_RE, "")
    .replace(GENERIC_HTML_TAG_RE, " ");

  out = decodeHtmlEntities(out);
  const lines = out
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim());

  const compact: string[] = [];
  let blankStreak = 0;
  for (const line of lines) {
    if (line.length === 0) {
      blankStreak += 1;
      if (blankStreak <= 1 && compact.length > 0) compact.push("");
    } else {
      blankStreak = 0;
      compact.push(line);
    }
  }
  while (compact.length > 0 && compact[compact.length - 1] === "") compact.pop();
  return compact.join("\n");
}

export function detectSourceKind(raw: string, hint?: SourceKind | "auto"): SourceKind {
  if (hint && hint !== "auto") return hint;
  if (HTML_DOC_PREFIX_RE.test(raw)) return "html";
  if (FRONTMATTER_RE.test(raw)) return "markdown";
  const hasMdHeadingOrList = /(?:^|\n)#{1,6}\s+\S|\*\*[^*\n]+\*\*|(?:^|\n)\s*[-*]\s+\S/.test(raw);
  const blockTagMatches = raw.match(HTML_BLOCK_TAG_RE) ?? [];
  if (blockTagMatches.length >= 2 && !hasMdHeadingOrList) return "html";
  if (blockTagMatches.length >= 1 && !hasMdHeadingOrList && /^\s*</.test(raw)) return "html";
  if (hasMdHeadingOrList) return "markdown";
  return "text";
}

export function detectLocale(text: string, hint?: LocaleOption): Locale {
  if (hint && hint !== "auto") return hint;
  const kanaCount = (text.match(/[\u3040-\u309f\u30a0-\u30ff]/g) ?? []).length;
  const hanCount = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latinCount = (text.match(/[A-Za-z]/g) ?? []).length;

  const cjkTotal = hanCount + kanaCount;
  if (kanaCount >= 2 && cjkTotal > 0 && kanaCount / cjkTotal >= 0.15 && cjkTotal >= latinCount * 0.12) {
    return "ja";
  }
  if (kanaCount >= 3 && hanCount === 0 && kanaCount >= latinCount * 0.12) {
    return "ja";
  }
  if (hanCount >= 2 && (hanCount >= latinCount * 0.15 || latinCount === 0)) {
    return "zh";
  }
  return "en";
}

export function buildLineStarts(text: string): number[] {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

export function offsetToLine(lineStarts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const start = lineStarts[mid] ?? 0;
    if (start <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(1, hi + 1);
}

export function buildExcerpt(text: string, start: number, end: number, radius = 32): string {
  return buildSafeExcerpt(text, start, end, radius);
}

function countWords(text: string): number {
  const latinWords = (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) ?? []).length;
  const cjkChars = (text.match(/[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff]/g) ?? []).length;
  return latinWords + cjkChars;
}

function countSentences(text: string): number {
  const parts = text
    .split(/[.!?。！？\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return Math.max(1, parts.length);
}

export function normalizeInput(input: CopyInput): NormalizedDocument {
  const raw = input.text.replace(/\r\n/g, "\n");
  const sourceKind = detectSourceKind(raw, input.sourceKind);
  let sourceLineOffset = 0;
  let firstLineColOffset = 0;

  let text: string;
  if (sourceKind === "html") {
    text = stripHtmlToReadableText(raw);
  } else {
    text = raw;
    if (sourceKind === "markdown") {
      const fmMatch = FRONTMATTER_RE.exec(text);
      if (fmMatch) {
        sourceLineOffset += (fmMatch[0].match(/\n/g) ?? []).length;
        text = text.slice(fmMatch[0].length);
      }
    }
    const leadMatch = /^[\s]+/.exec(text);
    if (leadMatch) {
      const lead = leadMatch[0];
      const nlMatches = lead.match(/\n/g);
      if (nlMatches) {
        sourceLineOffset += nlMatches.length;
        const lastNl = lead.lastIndexOf("\n");
        firstLineColOffset = lead.length - lastNl - 1;
      } else {
        firstLineColOffset = lead.length;
      }
    }
    text = text.trim();
  }

  const locale = detectLocale(text, input.locale);
  const channel: Channel = input.channel ?? "landing";
  const lineStarts = buildLineStarts(text);
  const lines = text.length === 0 ? 0 : lineStarts.length;

  return {
    text,
    locale,
    channel,
    sourceKind,
    lineStarts,
    sourceLineOffset,
    firstLineColOffset,
    stats: {
      chars: text.length,
      words: countWords(text),
      lines,
      sentences: text.length === 0 ? 0 : countSentences(text),
    },
  };
}
