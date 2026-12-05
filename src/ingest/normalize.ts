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
const HTML_BLOCK_TAG_RE = /<\/?(?:html|head|body|main|section|article|aside|header|footer|nav|div|h[1-6]|p|ul|ol|li|table|thead|tbody|tr|blockquote|pre|hr)\b[^<>]*>/gi;
const HTML_DOCTYPE_RE = /<!doctype\b[^<>]*>/gi;
const HTML_SPLIT_BOUNDARY_RE =
  /<br\s*\/?>|<\/(?:h[1-6]|p|div|section|article|li|tr|blockquote|header|footer|main|aside|nav)\s*>/gi;
const EMPTY_FRONTMATTER_RE = /^---\n---(?:\n|$)/;
const NONEMPTY_FRONTMATTER_RE = /^---\n([\s\S]*?)\n---(?:\n|$)/;
const YAML_KEY_LINE_RE = /^[A-Za-z0-9_.-]+\s*:/;
const YAML_ALLOWED_LINE_RE = /^(?:[A-Za-z0-9_.-]+\s*:|\s+\S|-\s+\S)/;
const MD_HEADING_LINE_RE = /^#{1,6}\s+/;
const INLINE_TAG_RE = /<\/?(?:a|abbr|b|bdi|bdo|cite|code|data|del|dfn|em|font|i|ins|kbd|label|mark|q|rb|rp|rt|rtc|ruby|s|samp|small|span|strong|sub|sup|time|u|var|wbr)\b(?:\s[^<>]*)?\/?>/gi;
const GENERIC_HTML_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s[^<>]*)?\/?>/g;

function matchYamlFrontmatter(text: string): string | null {
  const empty = EMPTY_FRONTMATTER_RE.exec(text);
  if (empty) return empty[0];
  const nonEmpty = NONEMPTY_FRONTMATTER_RE.exec(text);
  if (!nonEmpty) return null;
  const lines = (nonEmpty[1] ?? "").split("\n");
  let hasYamlKey = false;
  for (const line of lines) {
    if (line.trim() === "") continue;
    if (MD_HEADING_LINE_RE.test(line)) return null;
    if (YAML_KEY_LINE_RE.test(line)) {
      hasYamlKey = true;
      continue;
    }
    if (!YAML_ALLOWED_LINE_RE.test(line)) return null;
  }
  return hasYamlKey ? nonEmpty[0] : null;
}

function preserveNewlinesOnly(match: string): string {
  const nl = match.match(/\n/g);
  return nl ? "\n".repeat(nl.length) : "";
}

function preserveNewlinesOrSpace(match: string): string {
  const nl = match.match(/\n/g);
  return nl ? "\n".repeat(nl.length) : " ";
}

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

function stripHtmlCommentsAndBlocks(raw: string): string {
  const closeScanRe = /<\/(head|script|style|noscript|svg|template)\s*>/gi;
  const maxCloseEnd = new Map<string, number>();
  let cm: RegExpExecArray | null;
  while ((cm = closeScanRe.exec(raw)) !== null) {
    const tag = (cm[1] ?? "").toLowerCase();
    maxCloseEnd.set(tag, cm.index + cm[0].length);
  }
  const hasAnyClosingComment = raw.includes("-->");
  if (!hasAnyClosingComment && maxCloseEnd.size === 0) return raw;

  const openAtRe = /<(head|script|style|noscript|svg|template)\b[^<>]*>/iy;
  const parts: string[] = [];
  let pos = 0;
  let searchFrom = 0;
  let commentsExhausted = !hasAnyClosingComment;

  while (searchFrom < raw.length) {
    const lt = raw.indexOf("<", searchFrom);
    if (lt === -1) break;

    if (!commentsExhausted && raw.startsWith("<!--", lt)) {
      const end = raw.indexOf("-->", lt + 4);
      if (end === -1) {
        commentsExhausted = true;
        searchFrom = lt + 4;
        continue;
      }
      const closeEnd = end + 3;
      if (lt > pos) parts.push(raw.slice(pos, lt));
      parts.push(preserveNewlinesOnly(raw.slice(lt, closeEnd)));
      pos = closeEnd;
      searchFrom = closeEnd;
      continue;
    }

    openAtRe.lastIndex = lt;
    const om = openAtRe.exec(raw);
    if (om) {
      const tag = (om[1] ?? "").toLowerCase();
      const openEnd = lt + om[0].length;
      const limit = maxCloseEnd.get(tag) ?? -1;
      if (openEnd < limit) {
        const closeRe = new RegExp(`</${tag}\\s*>`, "gi");
        closeRe.lastIndex = openEnd;
        const closeMatch = closeRe.exec(raw);
        if (closeMatch) {
          const closeEnd = closeMatch.index + closeMatch[0].length;
          if (lt > pos) parts.push(raw.slice(pos, lt));
          parts.push(preserveNewlinesOnly(raw.slice(lt, closeEnd)));
          pos = closeEnd;
          searchFrom = closeEnd;
          continue;
        }
      }
    }

    searchFrom = lt + 1;
  }

  if (pos === 0) return raw;
  if (pos < raw.length) parts.push(raw.slice(pos));
  return parts.join("");
}

function stripHtmlToReadableText(raw: string): { text: string; lineMap: number[] } {
  const SPLIT_MARK = "\u0000";
  let pre = raw.replace(/\u0000/g, "").replace(/\r\n?/g, "\n");
  pre = stripHtmlCommentsAndBlocks(pre);
  pre = pre.replace(HTML_DOCTYPE_RE, preserveNewlinesOnly);
  const out = pre
    .replace(HTML_SPLIT_BOUNDARY_RE, (m) => `${preserveNewlinesOnly(m)}${SPLIT_MARK}`)
    .replace(/<li\b[^<>]*>/gi, (m) => `${preserveNewlinesOnly(m)}- `)
    .replace(INLINE_TAG_RE, preserveNewlinesOnly)
    .replace(GENERIC_HTML_TAG_RE, preserveNewlinesOrSpace);

  const rawLines = out.split("\n");
  const compact: string[] = [];
  const lineMap: number[] = [];
  let blankStreak = 0;

  for (let i = 0; i < rawLines.length; i += 1) {
    const rawLineNum = i + 1;
    const segments = rawLines[i]!.split(SPLIT_MARK);
    let emitted = false;
    for (const seg of segments) {
      const cleaned = decodeHtmlEntities(seg).replace(/[ \t\f\v]+/g, " ").trim();
      if (cleaned.length > 0) {
        blankStreak = 0;
        compact.push(cleaned);
        lineMap.push(rawLineNum);
        emitted = true;
      }
    }
    if (!emitted) {
      blankStreak += 1;
      if (blankStreak <= 1 && compact.length > 0) {
        compact.push("");
        lineMap.push(rawLineNum);
      }
    }
  }
  while (compact.length > 0 && compact[compact.length - 1] === "") {
    compact.pop();
    lineMap.pop();
  }
  return { text: compact.join("\n"), lineMap };
}

export function detectSourceKind(raw: string, hint?: SourceKind | "auto"): SourceKind {
  if (hint && hint !== "auto") return hint;
  const cleaned = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (HTML_DOC_PREFIX_RE.test(cleaned)) return "html";
  if (matchYamlFrontmatter(cleaned) !== null) return "markdown";
  const hasMdHeadingOrList = /(?:^|\n)#{1,6}[ \t]+\S|\*\*[^*\n]+\*\*|(?:^|\n)[ \t]*[-*][ \t]+\S|(?:^|\n)[ \t]{0,3}`{3,}/.test(cleaned);
  const blockTagMatches = cleaned.match(HTML_BLOCK_TAG_RE) ?? [];
  if (blockTagMatches.length >= 2 && !hasMdHeadingOrList) return "html";
  if (blockTagMatches.length >= 1 && !hasMdHeadingOrList && /^\s*</.test(cleaned)) return "html";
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
  const raw = input.text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const sourceKind = detectSourceKind(raw, input.sourceKind);
  let sourceLineOffset = 0;
  let firstLineColOffset = 0;
  let sourceLineMap: number[] | undefined;

  let text: string;
  if (sourceKind === "html") {
    const htmlParsed = stripHtmlToReadableText(raw);
    text = htmlParsed.text;
    sourceLineMap = htmlParsed.lineMap;
  } else {
    text = raw;
    if (sourceKind === "markdown") {
      const fm = matchYamlFrontmatter(text);
      if (fm !== null) {
        sourceLineOffset += (fm.match(/\n/g) ?? []).length;
        text = text.slice(fm.length);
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
    ...(sourceLineMap ? { sourceLineMap } : {}),
    stats: {
      chars: text.length,
      words: countWords(text),
      lines,
      sentences: text.length === 0 ? 0 : countSentences(text),
    },
  };
}
