/* copy-unslop v1.0.0 browser engine bundle — zero runtime dependencies, 0-LLM deterministic */
(function (global) {
  "use strict";
  const __modules = {
  "./domain/types.js": function (require, exports, module) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_FAIL_THRESHOLDS = exports.VALID_CHANNELS = exports.VALID_LOCALES = exports.SEVERITY_RANK = void 0;
exports.foldFullWidthAscii = foldFullWidthAscii;
exports.maskMarkdownNonProse = maskMarkdownNonProse;
exports.buildSafeExcerpt = buildSafeExcerpt;
exports.SEVERITY_RANK = {
    block: 0,
    warn: 1,
    info: 2,
};
exports.VALID_LOCALES = ["auto", "en", "zh", "ja"];
exports.VALID_CHANNELS = ["landing", "launch", "social", "ad", "ecommerce"];
exports.VALID_FAIL_THRESHOLDS = ["block", "warn", "none"];
function foldFullWidthAscii(text) {
    return text.replace(/[\uFF01-\uFF5E]/g, (ch) => {
        const code = ch.charCodeAt(0) - 0xfee0;
        if ((code >= 0x30 && code <= 0x39) ||
            (code >= 0x41 && code <= 0x5a) ||
            (code >= 0x61 && code <= 0x7a) ||
            code === 0x23 ||
            code === 0x24 ||
            code === 0x25 ||
            code === 0x2d ||
            code === 0x2e) {
            return String.fromCharCode(code);
        }
        return ch;
    });
}
function maskInlineCodeSpansInLine(line) {
    if (!line.includes("`"))
        return line;
    const runs = [];
    const lastStartByLen = new Map();
    let i = 0;
    while (i < line.length) {
        if (line.charCodeAt(i) === 96) {
            const start = i;
            while (i < line.length && line.charCodeAt(i) === 96)
                i += 1;
            const len = i - start;
            runs.push({ start, len });
            lastStartByLen.set(len, start);
        }
        else {
            i += 1;
        }
    }
    if (runs.length < 2)
        return line;
    const out = [];
    let cursor = 0;
    let rIdx = 0;
    while (rIdx < runs.length) {
        const open = runs[rIdx];
        if ((lastStartByLen.get(open.len) ?? -1) <= open.start) {
            rIdx += 1;
            continue;
        }
        let matchIdx = -1;
        for (let j = rIdx + 1; j < runs.length; j += 1) {
            if (runs[j].len === open.len) {
                matchIdx = j;
                break;
            }
        }
        if (matchIdx === -1) {
            rIdx += 1;
            continue;
        }
        const close = runs[matchIdx];
        const end = close.start + close.len;
        if (open.start > cursor)
            out.push(line.slice(cursor, open.start));
        out.push(" ".repeat(end - open.start));
        cursor = end;
        rIdx = matchIdx + 1;
    }
    if (cursor === 0)
        return line;
    if (cursor < line.length)
        out.push(line.slice(cursor));
    return out.join("");
}
function maskMarkdownNonProse(text) {
    if (!text.includes("`"))
        return text;
    const fences = [];
    let pos = 0;
    while (pos <= text.length) {
        const nl = text.indexOf("\n", pos);
        const lineEnd = nl === -1 ? text.length : nl;
        let p = pos;
        while (p < lineEnd && (text.charCodeAt(p) === 32 || text.charCodeAt(p) === 9))
            p += 1;
        if (p < lineEnd && text.charCodeAt(p) === 96) {
            const tickStart = p;
            while (p < lineEnd && text.charCodeAt(p) === 96)
                p += 1;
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
                    if (c !== 32 && c !== 9)
                        restOnlyWs = false;
                }
                if (!restHasTick) {
                    fences.push({ lineStart: pos, lineEnd, len, isClosing: restOnlyWs });
                }
            }
        }
        if (nl === -1)
            break;
        pos = nl + 1;
    }
    const fenceRanges = [];
    if (fences.length >= 2) {
        const maxCloseAfter = new Array(fences.length).fill(0);
        for (let i = fences.length - 2; i >= 0; i -= 1) {
            const next = fences[i + 1];
            maxCloseAfter[i] = Math.max(maxCloseAfter[i + 1], next.isClosing ? next.len : 0);
        }
        let i = 0;
        while (i < fences.length) {
            const open = fences[i];
            if (maxCloseAfter[i] < open.len) {
                i += 1;
                continue;
            }
            let closeIdx = -1;
            for (let j = i + 1; j < fences.length; j += 1) {
                if (fences[j].isClosing && fences[j].len >= open.len) {
                    closeIdx = j;
                    break;
                }
            }
            if (closeIdx === -1) {
                i += 1;
                continue;
            }
            fenceRanges.push({ start: open.lineStart, end: fences[closeIdx].lineEnd });
            i = closeIdx + 1;
        }
    }
    const maskPlainChunk = (chunk) => {
        if (!chunk.includes("`"))
            return chunk;
        const lines = chunk.split("\n");
        for (let li = 0; li < lines.length; li += 1) {
            lines[li] = maskInlineCodeSpansInLine(lines[li]);
        }
        return lines.join("\n");
    };
    if (fenceRanges.length === 0) {
        return maskPlainChunk(text);
    }
    const out = [];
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
function buildSafeExcerpt(text, start, end, radius = 28) {
    let from = Math.max(0, start - radius);
    let to = Math.min(text.length, end + radius);
    if (from > 0 && from < text.length) {
        const code = text.charCodeAt(from);
        if (code >= 0xdc00 && code <= 0xdfff)
            from += 1;
    }
    if (to > 0 && to < text.length) {
        const code = text.charCodeAt(to - 1);
        if (code >= 0xd800 && code <= 0xdbff)
            to -= 1;
    }
    if (to < from)
        to = from;
    const snippet = text.slice(from, to).replace(/\s+/g, " ").trim();
    return `${from > 0 ? "..." : ""}${snippet}${to < text.length ? "..." : ""}`;
}

  },
  "./ingest/normalize.js": function (require, exports, module) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.detectSourceKind = detectSourceKind;
exports.detectLocale = detectLocale;
exports.buildLineStarts = buildLineStarts;
exports.offsetToLine = offsetToLine;
exports.buildExcerpt = buildExcerpt;
exports.normalizeInput = normalizeInput;
const types_js_1 = require("../domain/types.js");
const HTML_DOC_PREFIX_RE = /^\s*(?:<!doctype\s+html\b|<html\b|<head\b|<body\b)/i;
const HTML_BLOCK_TAG_RE = /<\/?(?:html|head|body|main|section|article|aside|header|footer|nav|div|h[1-6]|p|ul|ol|li|table|thead|tbody|tr|blockquote|pre|hr)\b[^<>]*>/gi;
const HTML_DOCTYPE_RE = /<!doctype\b[^<>]*>/gi;
const HTML_SPLIT_BOUNDARY_RE = /<br\s*\/?>|<\/(?:h[1-6]|p|div|section|article|li|tr|blockquote|header|footer|main|aside|nav)\s*>/gi;
const EMPTY_FRONTMATTER_RE = /^---\n---(?:\n|$)/;
const NONEMPTY_FRONTMATTER_RE = /^---\n([\s\S]*?)\n---(?:\n|$)/;
const YAML_KEY_LINE_RE = /^[A-Za-z0-9_.-]+\s*:/;
const YAML_ALLOWED_LINE_RE = /^(?:[A-Za-z0-9_.-]+\s*:|\s+\S|-\s+\S)/;
const MD_HEADING_LINE_RE = /^#{1,6}\s+/;
const INLINE_TAG_RE = /<\/?(?:a|abbr|b|bdi|bdo|cite|code|data|del|dfn|em|font|i|ins|kbd|label|mark|q|rb|rp|rt|rtc|ruby|s|samp|small|span|strong|sub|sup|time|u|var|wbr)\b(?:\s[^<>]*)?\/?>/gi;
const GENERIC_HTML_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s[^<>]*)?\/?>/g;
function matchYamlFrontmatter(text) {
    const empty = EMPTY_FRONTMATTER_RE.exec(text);
    if (empty)
        return empty[0];
    const nonEmpty = NONEMPTY_FRONTMATTER_RE.exec(text);
    if (!nonEmpty)
        return null;
    const lines = (nonEmpty[1] ?? "").split("\n");
    let hasYamlKey = false;
    for (const line of lines) {
        if (line.trim() === "")
            continue;
        if (MD_HEADING_LINE_RE.test(line))
            return null;
        if (YAML_KEY_LINE_RE.test(line)) {
            hasYamlKey = true;
            continue;
        }
        if (!YAML_ALLOWED_LINE_RE.test(line))
            return null;
    }
    return hasYamlKey ? nonEmpty[0] : null;
}
function preserveNewlinesOnly(match) {
    const nl = match.match(/\n/g);
    return nl ? "\n".repeat(nl.length) : "";
}
function preserveNewlinesOrSpace(match) {
    const nl = match.match(/\n/g);
    return nl ? "\n".repeat(nl.length) : " ";
}
const HTML_ENTITIES = {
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
function decodeHtmlEntities(input) {
    return input
        .replace(/&(?:amp|lt|gt|quot|apos|nbsp|mdash|ndash|hellip|copy|yen|#39|#x27);/gi, (ent) => {
        return HTML_ENTITIES[ent.toLowerCase()] ?? ent;
    })
        .replace(/&#(\d+);/g, (_, dec) => {
        const code = Number.parseInt(dec, 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const code = Number.parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
}
function stripHtmlCommentsAndBlocks(raw) {
    const closeScanRe = /<\/(head|script|style|noscript|svg|template)\s*>/gi;
    const maxCloseEnd = new Map();
    let cm;
    while ((cm = closeScanRe.exec(raw)) !== null) {
        const tag = (cm[1] ?? "").toLowerCase();
        maxCloseEnd.set(tag, cm.index + cm[0].length);
    }
    const hasAnyClosingComment = raw.includes("-->");
    if (!hasAnyClosingComment && maxCloseEnd.size === 0)
        return raw;
    const openAtRe = /<(head|script|style|noscript|svg|template)\b[^<>]*>/iy;
    const parts = [];
    let pos = 0;
    let searchFrom = 0;
    let commentsExhausted = !hasAnyClosingComment;
    while (searchFrom < raw.length) {
        const lt = raw.indexOf("<", searchFrom);
        if (lt === -1)
            break;
        if (!commentsExhausted && raw.startsWith("<!--", lt)) {
            const end = raw.indexOf("-->", lt + 4);
            if (end === -1) {
                commentsExhausted = true;
                searchFrom = lt + 4;
                continue;
            }
            const closeEnd = end + 3;
            if (lt > pos)
                parts.push(raw.slice(pos, lt));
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
                    if (lt > pos)
                        parts.push(raw.slice(pos, lt));
                    parts.push(preserveNewlinesOnly(raw.slice(lt, closeEnd)));
                    pos = closeEnd;
                    searchFrom = closeEnd;
                    continue;
                }
            }
        }
        searchFrom = lt + 1;
    }
    if (pos === 0)
        return raw;
    if (pos < raw.length)
        parts.push(raw.slice(pos));
    return parts.join("");
}
function stripHtmlToReadableText(raw) {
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
    const compact = [];
    const lineMap = [];
    let blankStreak = 0;
    for (let i = 0; i < rawLines.length; i += 1) {
        const rawLineNum = i + 1;
        const segments = rawLines[i].split(SPLIT_MARK);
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
function detectSourceKind(raw, hint) {
    if (hint && hint !== "auto")
        return hint;
    const cleaned = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    if (HTML_DOC_PREFIX_RE.test(cleaned))
        return "html";
    if (matchYamlFrontmatter(cleaned) !== null)
        return "markdown";
    const hasMdHeadingOrList = /(?:^|\n)#{1,6}[ \t]+\S|\*\*[^*\n]+\*\*|(?:^|\n)[ \t]*[-*][ \t]+\S|(?:^|\n)[ \t]{0,3}`{3,}/.test(cleaned);
    const blockTagMatches = cleaned.match(HTML_BLOCK_TAG_RE) ?? [];
    if (blockTagMatches.length >= 2 && !hasMdHeadingOrList)
        return "html";
    if (blockTagMatches.length >= 1 && !hasMdHeadingOrList && /^\s*</.test(cleaned))
        return "html";
    if (hasMdHeadingOrList)
        return "markdown";
    return "text";
}
function detectLocale(text, hint) {
    if (hint && hint !== "auto")
        return hint;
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
function buildLineStarts(text) {
    const starts = [0];
    for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) === 10) {
            starts.push(i + 1);
        }
    }
    return starts;
}
function offsetToLine(lineStarts, offset) {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const start = lineStarts[mid] ?? 0;
        if (start <= offset) {
            lo = mid + 1;
        }
        else {
            hi = mid - 1;
        }
    }
    return Math.max(1, hi + 1);
}
function buildExcerpt(text, start, end, radius = 32) {
    return (0, types_js_1.buildSafeExcerpt)(text, start, end, radius);
}
function countWords(text) {
    const latinWords = (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) ?? []).length;
    const cjkChars = (text.match(/[\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff]/g) ?? []).length;
    return latinWords + cjkChars;
}
function countSentences(text) {
    const parts = text
        .split(/[.!?。！？\n]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    return Math.max(1, parts.length);
}
function normalizeInput(input) {
    const raw = input.text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const sourceKind = detectSourceKind(raw, input.sourceKind);
    let sourceLineOffset = 0;
    let firstLineColOffset = 0;
    let sourceLineMap;
    let text;
    if (sourceKind === "html") {
        const htmlParsed = stripHtmlToReadableText(raw);
        text = htmlParsed.text;
        sourceLineMap = htmlParsed.lineMap;
    }
    else {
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
            }
            else {
                firstLineColOffset = lead.length;
            }
        }
        text = text.trim();
    }
    const locale = detectLocale(text, input.locale);
    const channel = input.channel ?? "landing";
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

  },
  "./rules/slop-rules.js": function (require, exports, module) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.evaluateSlopAndStructure = evaluateSlopAndStructure;
const types_js_1 = require("../domain/types.js");
const SLOP_RULES = [
    {
        id: "slop.en.ai_vocab",
        dimension: "slop",
        severity: "warn",
        locale: "en",
        weight: 1.0,
        pattern: /\b(?:delve(?:s|d|ing)?|tapestry|testament|pivotal|paramount|vibrant|foster(?:s|ed|ing)?|underscore(?:s|d|ing)?|realm|embark|spearhead(?:s|ed|ing)?|synergy|holistic|robust|transformative|game[- ]chang(?:er|ing)|cutting[- ]edge|next[- ]gen(?:eration)?|state[- ]of[- ]the[- ]art|world[- ]class|frictionless|effortlessly|seamless(?:ly)?|supercharge(?:s|d|ing)?|unleash(?:es|ed|ing)?|elevate(?:s|d|ing)?|revolutionar(?:y|ies)|revolutioniz(?:e|es|ed|ing))\b/gi,
        reason: "Uses generic AI-generated buzzword instead of a concrete product capability.",
        suggestion: "Replace with a literal verb or measurable outcome.",
    },
    {
        id: "slop.en.unlock_empower",
        dimension: "slop",
        severity: "warn",
        locale: "en",
        weight: 1.2,
        pattern: /\b(?:unlock(?:s|ed|ing)?\s+the\s+(?:full\s+)?(?:power|potential)|empower(?:s|ed|ing)?\s+(?:your\s+)?(?:team|business|workflow)s?|streamlin(?:e|es|ed|ing)\s+your\s+workflow|all[- ]in[- ]one\s+(?:ai[- ]powered\s+)?solution|ai[- ]powered\s+(?:[a-z0-9-]+\s+){0,2}(?:platform|engine|solution|analytics))\b/gi,
        reason: "Generic SaaS filler phrase that could describe any product on the internet.",
        suggestion: "Name the exact input, mechanism, and output your product delivers.",
    },
    {
        id: "slop.en.not_just_but",
        dimension: "slop",
        severity: "warn",
        locale: "en",
        weight: 1.3,
        pattern: /\b(?:not\s+(?:just|only)\s+[^.!?\n]{2,48},?\s+but\s+(?:also\s+)?|(?:isn|doesn|don)['’]t\s+just\s+[^.!?\n]{2,48}[,;—-]\s*it(?:'s|’s|\s+[a-z]+)\b|more\s+than\s+just\s+a\b)/giu,
        reason: "Classic LLM rhetorical contrast ('not just X, but Y') adds cadence without facts.",
        suggestion: "State the single direct claim in one plain sentence.",
    },
    {
        id: "slop.en.era_opener",
        dimension: "slop",
        severity: "warn",
        locale: "en",
        weight: 1.5,
        pattern: /\b(?:in\s+today['’]s\s+(?:fast[- ]paced|ever[- ]evolving|rapidly\s+changing|digital)\s+(?:world|landscape|era|market)|in\s+an\s+era\s+(?:of|where)|say\s+goodbye\s+to\s+[^.!?\n]{2,36}\s+and\s+hello\s+to|tired\s+of\s+[^?\n]{3,48}\?\s*(?:meet|introducing)\b)/giu,
        reason: "Template AI intro hook signals generated copy within the first line.",
        suggestion: "Open with the specific user problem or measured before/after result.",
    },
    {
        id: "slop.en.filler_bridge",
        dimension: "slop",
        severity: "info",
        locale: "en",
        weight: 0.7,
        pattern: /\b(?:it['’]s\s+important\s+to\s+note\s+that|needless\s+to\s+say|at\s+the\s+end\s+of\s+the\s+day|whether\s+you['’]re\s+a\s+[^,\n]{2,32}\s+or\s+a\b)/giu,
        reason: "Low-information filler phrase dilutes commercial copy.",
        suggestion: "Delete the throat-clearing clause and lead with the concrete point.",
    },
    {
        id: "slop.zh.ai_cliche",
        dimension: "slop",
        severity: "warn",
        locale: "zh",
        weight: 1.1,
        pattern: /值得一提的是|总而言之|综上所述|不言而喻|在这个快节奏的时代|在这个信息爆炸的时代|让我们一起|无疑是|堪称|赋能|重塑|生态闭环|抓手|开启[^，。\n]{1,8}新篇章|焕然一新|告别烦恼|一站式解决方案|重新定义|痛点全解决/gu,
        reason: "包含高频 AI 腔或空洞黑话，读起来像模板化生成文案。",
        suggestion: "替换为具体的产品动作、适用场景或可核对参数。",
    },
    {
        id: "slop.zh.not_just_but",
        dimension: "slop",
        severity: "warn",
        locale: "zh",
        weight: 1.0,
        pattern: /不仅[^，。\n]{1,22}[，,]?\s*(?:更是|而且更|更能|更)/gu,
        reason: "高频 AI 递进句式（不仅……更……），容易制造空洞堆砌感。",
        suggestion: "直接陈述最核心的单一卖点，拆成短句。",
    },
    {
        id: "slop.zh.oily_hype",
        dimension: "slop",
        severity: "warn",
        locale: "zh",
        weight: 1.5,
        pattern: /家人们谁懂啊|姐妹们(?:冲|快冲)?|宝子们|闭眼(?:入|冲)|yyds|绝绝子|救命太好用了|按头安利|恨不得焊在身上|直接封神|天花板|谁用谁知道|人手必备|冲就完了|真的哭死/gi,
        reason: "过度油腻的模板种草黑话，显著拉低品牌信任度。",
        suggestion: "改为真实使用细节、肤质/场景限定与客观体验对比。",
    },
    {
        id: "slop.ja.translationese",
        dimension: "slop",
        severity: "warn",
        locale: "ja",
        weight: 1.2,
        pattern: /革新的なソリューション|次世代のソリューション|オールインワンソリューション|シームレスな(?:体験|連携|ワークフロー)|シームレスに|比類のない|圧倒的なパフォーマンス|劇的に(?:変える|向上|改善)|新(?:しい)?時代を切り(?:拓|開)く|未来を切り(?:拓|開)く|可能性を最大限に引き出す|ポテンシャルを解き放つ|魔法のように|驚くほど簡単に/g,
        reason: "英語直訳調の AI 決まり文句が含まれており、実態のない誇張表現に見えます。",
        suggestion: "具体的な機能、数値、または使用シーンに言い換えてください。",
    },
    {
        id: "slop.ja.not_just_but",
        dimension: "slop",
        severity: "warn",
        locale: "ja",
        weight: 1.1,
        pattern: /だけでなく[、,][^。\n]{1,28}(?:も|さらに)/gu,
        reason: "AI 生成文に多い対比構文（〜だけでなく、〜も）が冗長です。",
        suggestion: "最も伝えたい事実を1文で簡潔に述べてください。",
    },
    {
        id: "slop.ja.era_opener",
        dimension: "slop",
        severity: "warn",
        locale: "ja",
        weight: 1.4,
        pattern: /今日の急速に変化する|めまぐるしく変化する時代|現代の忙しい[^、。\n]{1,16}に|もう悩む必要はありません|[^、。\n]{1,14}にさようなら/gu,
        reason: "AI テンプレートの導入句であり、読者の離脱を招きます。",
        suggestion: "具体的な課題や使用前後の違いから書き始めてください。",
    },
];
const EM_DASH_RE = /——|—/g;
const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const EXCLAMATION_RE = /[!！]/g;
const REPEATED_EXCLAMATION_RE = /[!！]{2,}/;
const BOLD_COLON_BULLET_RE = /(?:^|\n)[ \t]*[-*•][ \t]+\*\*[^*\n]{2,40}[:：]\*\*/gu;
const MARKDOWN_SYNTAX_RE = /\*\*[^*\n]{2,40}\*\*|(?:^|\n)#{1,4}[ \t]+\S/u;
function buildExcerptLocal(text, start, end) {
    return (0, types_js_1.buildSafeExcerpt)(text, start, end, 28);
}
function lineOf(lineStarts, offset) {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if ((lineStarts[mid] ?? 0) <= offset)
            lo = mid + 1;
        else
            hi = mid - 1;
    }
    return Math.max(1, hi + 1);
}
function evaluateSlopAndStructure(doc) {
    const findings = [];
    const text = doc.text;
    if (!text)
        return findings;
    const shouldMaskMd = doc.sourceKind === "markdown" && doc.channel !== "social" && doc.channel !== "ad";
    const proseText = shouldMaskMd ? (0, types_js_1.maskMarkdownNonProse)(text) : text;
    const scanText = (0, types_js_1.foldFullWidthAscii)(proseText);
    for (const rule of SLOP_RULES) {
        if (rule.locale !== "any" && rule.locale !== doc.locale)
            continue;
        if (rule.channels && !rule.channels.includes(doc.channel))
            continue;
        const flags = rule.pattern.flags.includes("g") ? rule.pattern.flags : `${rule.pattern.flags}g`;
        const re = new RegExp(rule.pattern.source, flags);
        let m;
        while ((m = re.exec(scanText)) !== null) {
            const start = m.index;
            const end = start + m[0].length;
            const matched = text.slice(start, end);
            if (rule.allow?.some((a) => a.test(scanText.slice(Math.max(0, start - 10), Math.min(scanText.length, end + 10))))) {
                if (matched.length === 0)
                    re.lastIndex++;
                continue;
            }
            findings.push({
                id: rule.id,
                dimension: rule.dimension,
                severity: rule.severity,
                locale: rule.locale,
                matched,
                start,
                end,
                line: lineOf(doc.lineStarts, start),
                excerpt: buildExcerptLocal(text, start, end),
                reason: rule.reason,
                suggestion: rule.suggestion,
                weight: rule.weight,
            });
            if (matched.length === 0)
                re.lastIndex++;
        }
    }
    const proseForDash = shouldMaskMd
        ? proseText.replace(/\|[ \t]*(?:——|—)[ \t]*(?=\|)/g, (m) => " ".repeat(m.length))
        : proseText;
    const emDashes = [...proseForDash.matchAll(EM_DASH_RE)];
    if (emDashes.length >= 3) {
        const first = emDashes[0];
        const start = first?.index ?? 0;
        const matched = first?.[0] ?? "—";
        findings.push({
            id: "structure.em_dash_overload",
            dimension: "structure",
            severity: "warn",
            locale: "any",
            matched: `${emDashes.length}x "${matched}"`,
            start,
            end: start + matched.length,
            line: lineOf(doc.lineStarts, start),
            excerpt: buildExcerptLocal(text, start, start + matched.length),
            reason: `Overuses long dashes (${emDashes.length} occurrences), a strong AI-prose tell.`,
            suggestion: "Replace long dashes with short sentences separated by periods or commas.",
            weight: Math.min(2.4, 0.5 * emDashes.length),
        });
    }
    const emojis = [...text.matchAll(EMOJI_RE)];
    const emojiDensity = (emojis.length / Math.max(1, doc.stats.chars)) * 100;
    if (emojis.length >= 8 || (emojis.length >= 4 && emojiDensity > 2.4)) {
        const first = emojis[0];
        const start = first?.index ?? 0;
        const matched = first?.[0] ?? "";
        findings.push({
            id: "structure.emoji_overload",
            dimension: "structure",
            severity: "warn",
            locale: "any",
            matched: `${emojis.length} emojis (${emojiDensity.toFixed(1)}/100 chars)`,
            start,
            end: start + matched.length,
            line: lineOf(doc.lineStarts, start),
            excerpt: buildExcerptLocal(text, start, start + matched.length),
            reason: "Decorative emoji density makes commercial copy look auto-generated.",
            suggestion: "Remove decorative emojis; keep at most 0 to 2 purposeful markers.",
            weight: 1.4,
        });
    }
    const exclamations = [...text.matchAll(EXCLAMATION_RE)];
    const repeatedBang = REPEATED_EXCLAMATION_RE.exec(text);
    const bangDensity = (exclamations.length / Math.max(1, doc.stats.sentences)) * 100;
    if (repeatedBang || (exclamations.length >= 4 && bangDensity >= 45)) {
        const start = repeatedBang?.index ?? exclamations[0]?.index ?? 0;
        const matched = repeatedBang?.[0] ?? `${exclamations.length}x "!"`;
        findings.push({
            id: "structure.exclamation_overload",
            dimension: "structure",
            severity: "warn",
            locale: "any",
            matched,
            start,
            end: start + Math.max(1, repeatedBang?.[0].length ?? 1),
            line: lineOf(doc.lineStarts, start),
            excerpt: buildExcerptLocal(text, start, start + 2),
            reason: `Shouty punctuation (${exclamations.length} exclamation marks) undermines credibility.`,
            suggestion: "Replace exclamation marks with periods and concrete proof.",
            weight: 1.1,
        });
    }
    const boldColonBullets = [...text.matchAll(BOLD_COLON_BULLET_RE)];
    if (boldColonBullets.length >= 3) {
        const first = boldColonBullets[0];
        let start = first?.index ?? 0;
        while (start < text.length && (text[start] === "\n" || text[start] === " " || text[start] === "\t"))
            start += 1;
        const matched = (first?.[0] ?? "").trim();
        findings.push({
            id: "structure.bold_colon_listicle",
            dimension: "structure",
            severity: "info",
            locale: "any",
            matched: `${boldColonBullets.length}x bold-colon bullets`,
            start,
            end: Math.min(text.length, start + matched.length),
            line: lineOf(doc.lineStarts, start),
            excerpt: buildExcerptLocal(text, start, start + matched.length),
            reason: `Repeats the "**Label:** description" LLM bullet pattern ${boldColonBullets.length} times.`,
            suggestion: "Vary sentence leads or turn repeated feature labels into plain prose or a spec table.",
            weight: 0.9,
        });
    }
    if (doc.channel === "social" || doc.channel === "ad") {
        const mdHit = MARKDOWN_SYNTAX_RE.exec(text);
        if (mdHit) {
            let start = mdHit.index;
            while (start < text.length && text[start] === "\n")
                start += 1;
            const matched = mdHit[0].trim();
            findings.push({
                id: "structure.markdown_leak",
                dimension: "structure",
                severity: "warn",
                locale: "any",
                matched,
                start,
                end: start + matched.length,
                line: lineOf(doc.lineStarts, start),
                excerpt: buildExcerptLocal(text, start, start + matched.length),
                reason: "Raw Markdown syntax (**bold** or ### heading) leaked into social/ad platform copy.",
                suggestion: "Strip raw Markdown syntax before publishing to platforms that render plain text.",
                weight: 1.0,
            });
        }
    }
    return findings;
}

  },
  "./rules/compliance-rules.js": function (require, exports, module) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.COMPLIANCE_RULES = void 0;
exports.evaluateCompliance = evaluateCompliance;
const types_js_1 = require("../domain/types.js");
const ZH_NON_NEGATION_IDIOMS_RE = /(?:不仅|不但|不止|不只|不光|不愧|不妨|不错|不用说|无添加|无香精|无酒精|无防腐|无刺激|无负担|告别|特别|分别|区别|非常|非凡|非同|不要错过|别错过)/g;
const EN_NON_NEGATION_IDIOMS_RE = /\b(?:no\s+matter|without\s+(?:lifting|waiting|hassle|effort|fail|compromise|coding|leaving|breaking)|not\s+(?:only|just)|no\s+longer|no\s+wonder)\b/gi;
const NEGATION_RE = {
    zh: /(?:不(?:会|能|可|做|含|承诺|保证|宣称|根治|治疗|构成|属于|提供)?|非|无(?:法|需)?|没(?:有)?|勿|未|别|拒绝|禁止|避免|切勿|无需|不用)/,
    en: /\b(?:not|never|no|without|avoid|cannot|can't|won't|don't|doesn't|neither|nor)\b/i,
    ja: /(?:しない|ではない|ではなく|ありません|限りません|ません|禁止|避ける|不要|非対応|保証しません|できません)/,
};
exports.COMPLIANCE_RULES = [
    {
        id: "compliance.zh.ad_law_absolute_hard",
        locale: "zh",
        severity: "block",
        basis: "《中华人民共和国广告法》第九条第（三）项",
        negationAware: true,
        patterns: [
            /国家级|世界级|国际级|最高级|全网最低|史上最低|绝无仅有|填补空白|绝对有效|百分百有效|100%\s*有效|销量冠军|全国第一|世界第一|全球第一|全网销量第一|日本销量第一|全网最火|全网最快|全网最全/g,
        ],
        reason: "包含《广告法》第九条明令禁止的绝对化用语，属于法定高危拦截项。",
        suggestion: "改为具体实验条件、测试日期或可核对的客观参数。",
    },
    {
        id: "compliance.zh.ad_law_absolute_context",
        locale: "zh",
        severity: "warn",
        basis: "《中华人民共和国广告法》第九条第（三）项",
        negationAware: true,
        patterns: [/最好|最佳|最强|最优|最先进|最便宜|独一无二|唯一|独家|首创|顶级|极致|完美无缺|全网唯一|行业唯一/g],
        allow: [
            /最好\s*(?:别|不|先|再|新建|在|是|能|会|了|还)/,
            /独家\s*(?:后台|数据|视角|素材|截图|照片|内容|观点|经验|案例|方法|流程)/,
            /唯一\s*(?:标识|性|入口|出口|编号|ID)/i,
            /首创\s*(?:者|于)/,
        ],
        reason: "包含高敏绝对化词汇，用于商品宣传时容易触发广告法违规风险。",
        suggestion: "限定到具体适用人群或主观使用体验，避免无依据绝对化宣称。",
    },
    {
        id: "compliance.zh.superlative_soft",
        locale: "zh",
        severity: "warn",
        basis: "《中华人民共和国广告法》第九条第（三）项",
        negationAware: true,
        patterns: [/第一|领先|最大|最小|最快|最多|最少|销量第一/g],
        allow: [
            /第\s*[一二三四五六七八九十\d]+\s*(?:步|张|条|点|课|次|天|周|月|年|阶段|批|人称|轮|遍|件事|部分|章|节|关|层|类|种|款|部|期|场|名|位|页|句|段|行|版|方|时间|感觉|印象|眼|梯队)/,
            /(?:最多|最少)\s*(?:花|用|要|需|只|也就|不过|停留|等|耗时|支持|容纳|可)?[^，。？！\n]{0,6}[\d一二三四五六七八九十百千万]/u,
            /最大(?:功率|输出|输入|支持|容量|分辨率|亮度|承重|电流|电压|体积|长度|宽度|厚度|负载|速度|带宽|化|程度|限度)/,
            /最小(?:延迟|功耗|体积|单位|误差|起订|分辨率|尺寸|距离|化)/,
            /最快\s*\d+(?:\.\d+)?\s*(?:秒|分钟|小时|天|ms|s|h)/i,
        ],
        reason: "包含非序数语境下的最高级比较词，容易引发广告法审核提示。",
        suggestion: "替换为具体数值对比或明确适用前提。",
    },
    {
        id: "compliance.zh.medical_cure_claim",
        locale: "zh",
        severity: "block",
        basis: "《广告法》第十七条 & 《化妆品监督管理条例》第四十三条",
        negationAware: true,
        patterns: [
            /包治(?:百病)?|药到病除|根治(?:癌症|糖尿病|高血压|近视|脱发|失眠|色斑|黄褐斑|痘痘|敏感肌|闭口)?|治愈率\s*\d+(?:\.\d+)?%|治好近视|治疗(?:干眼症|脱发|失眠|色斑|黄褐斑|痘痘|近视)|7天(?:彻底)?(?:修复屏障|根治)|三天消炎|逆转肌龄|注射级抗老|医疗级|立减十岁/g,
        ],
        reason: "普通商品或护肤品使用疾病治疗或医疗级宣称，违反《广告法》第十七条。",
        suggestion: "改为「舒缓」「保湿」「辅助改善干燥」等合规日常护理描述。",
    },
    {
        id: "compliance.zh.income_promise",
        locale: "zh",
        severity: "block",
        basis: "《广告法》第二十五条 & 平台反灰产规范",
        negationAware: true,
        patterns: [
            /保证(?:收益|赚钱|回本|涨粉)|稳赚(?:不赔)?|包赚|躺赚|日入过万|月入(?:过万|十万)|轻松月入|无脑赚钱|睡后收入|零成本暴富/g,
        ],
        reason: "做出确定性赚钱或涨粉承诺，属于法定违规与平台硬拦截项。",
        suggestion: "删除收益承诺，改为客观说明工具流程与效率边界。",
    },
    {
        id: "compliance.zh.price_fraud",
        locale: "zh",
        severity: "block",
        basis: "《明码标价和禁止价格欺诈规定》",
        negationAware: true,
        patterns: [/全网最低价|史上最低价|亏本大甩卖|清仓血亏价|全网比价最低/g],
        reason: "缺乏可核验比价基准的低价宣称易构成价格欺诈。",
        suggestion: "直接写明当前售价、规格与活动起止时间。",
    },
    {
        id: "compliance.zh.traffic_diversion",
        locale: "zh",
        severity: "block",
        basis: "小红书/抖音《社区规范》站外导流治理规则",
        channels: ["social", "ad"],
        negationAware: true,
        patterns: [
            /加(?:我)?(?:微信|vx|v信|威信|企鹅)|微信号|加\s*v(?:\s*[0-9a-z_-]{3,}|\b)|私信我(?:要|领|拿|发)|私聊我(?:要|领|拿|发)|扫码加|qq群|扣扣群|公众号回复/gi,
        ],
        reason: "社媒或广告文案中留微信号、引导私聊领资料属于平台明令禁止的站外导流。",
        suggestion: "移除站外联系方式，改为平台内商品卡或官方店铺承接。",
    },
    {
        id: "compliance.zh.engagement_bait",
        locale: "zh",
        severity: "block",
        basis: "平台《社区规范》诱导互动治理",
        channels: ["social", "ad"],
        negationAware: true,
        patterns: [
            /评论区\s*(?:留|扣|回复|打)\s*[【\[]?[^\s，。！？]{1,8}[】\]]?[，,、]?\s*(?:我|就|即可|帮你|发你|送你|分享|给|私信)/gu,
            /(?:点赞|收藏|关注|转发)[^\n。！？]{0,8}(?:私信|评论|留言|找|联系)?[^\n。！？]{0,4}(?:领取|获取|发你|送你|拿)/gu,
            /互关|互赞|互粉|关必回|赞必回/g,
        ],
        allow: [/(?:收藏|点赞)[^\n。！？]{0,6}(?:免得|以免|以防|方便|以后|随时|下次)/u],
        reason: "以发券、发资料为条件诱导点赞评论收藏，极易被平台拒审或限流。",
        suggestion: "改为自然讨论问题，或去掉换取礼品的互动条件。",
    },
    {
        id: "compliance.zh.ai_governance",
        locale: "zh",
        severity: "block",
        basis: "《AI 生成合成内容标识办法》第十条 & 平台治理规则",
        negationAware: true,
        patterns: [/规避审核|绕过审核|去(?:除)?\s*ai\s*标识|去掉\s*ai\s*标(?:识|记)|全自动运营账号|批量养号|刷粉|刷量|刷单/gi],
        reason: "宣扬去除 AI 标识、绕过风控或批量养号触发平台治理红线。",
        suggestion: "删除规避审核与违规自动化表述。",
    },
    {
        id: "compliance.en.ftc_guarantee",
        locale: "en",
        severity: "block",
        basis: "FTC Act Sec. 5 & 16 CFR Part 255",
        negationAware: true,
        patterns: [
            /\b(?:\d+(?:\.\d+)?%\s*guaranteed(?:\s+(?:results?|success|roi|uptime|accuracy|safe))?|guaranteed\s+(?:results?|roi|uptime|returns?|profits?|savings?)|guaranteed\s+to\s+(?:double|triple|10x|boost|increase|cure|heal|eliminate|solve)|zero\s+side\s+effects|never\s+fails|risk[- ]free\s+(?:profit|returns?|income))\b/gi,
        ],
        reason: "Unqualified outcome guarantee violates FTC substantiation rules and ad network policies.",
        suggestion: "State measured benchmark conditions, sample size, or explicit refund terms instead.",
    },
    {
        id: "compliance.en.medical_cure",
        locale: "en",
        severity: "block",
        basis: "FTC Health Products Compliance Guidance & FDA 21 CFR",
        negationAware: true,
        patterns: [
            /\b(?:cures?\s+(?:acne|aging|wrinkles|cancer|insomnia|anxiety|depression|baldness|hair\s+loss)|miracle\s+cure|erases?\s+wrinkles\s+overnight|replaces?\s+prescription|clinically\s+cures?)\b/gi,
        ],
        reason: "Disease-cure or drug-equivalent claim for a non-drug product triggers regulatory and ad-account bans.",
        suggestion: "Describe cosmetic appearance, comfort, or documented non-medical support only.",
    },
    {
        id: "compliance.en.income_promise",
        locale: "en",
        severity: "block",
        basis: "FTC Business Opportunity Rule (16 CFR Part 437)",
        negationAware: true,
        patterns: [
            /\b(?:make\s+\$\d[\d,]*(?:\+)?\s*(?:a|per)\s*(?:day|week|month)\s*(?:effortlessly|guaranteed|while\s+you\s+sleep|on\s+autopilot)?|get\s+rich\s+quick|guaranteed\s+passive\s+income)\b/gi,
        ],
        reason: "Unsubstantiated earnings claim violates FTC rules and Meta/Google ad policies.",
        suggestion: "Replace income promises with concrete workflow capabilities and realistic constraints.",
    },
    {
        id: "compliance.en.unverified_superlative",
        locale: "en",
        severity: "warn",
        basis: "FTC Advertising Substantiation Policy",
        negationAware: true,
        patterns: [
            /(?<![A-Za-z0-9])#1\s+(?:rated|ranked|selling|best|choice|platform|tool|app)\b|\b(?:rated\s+#1|world['’]s\s+(?:best|fastest|most\s+advanced)|best[- ]in[- ]class|industry[- ]leading|the\s+only\s+[a-z0-9\s-]{2,24}\s+you(?:['’]ll)?\s+ever\s+need)\b/gi,
        ],
        reason: "Unsubstantiated superiority claim reads like hype and may require third-party proof.",
        suggestion: "Cite the specific benchmark and date, or describe the exact concrete differentiator.",
    },
    {
        id: "compliance.en.fake_urgency",
        locale: "en",
        severity: "warn",
        basis: "FTC Dark Patterns Enforcement & Platform Ad Policies",
        negationAware: true,
        patterns: [
            /\b(?:only\s+\d+\s+spots?\s+left|offer\s+expires\s+in\s+\d+\s+minutes?|act\s+now\s+or\s+miss\s+out\s+forever|last\s+chance\s+ever)\b/gi,
        ],
        reason: "Manufactured scarcity or countdown pressure is flagged as a dark pattern.",
        suggestion: "Give an actual calendar end date or plain pricing without fake urgency.",
    },
    {
        id: "compliance.ja.keihin_no1",
        locale: "ja",
        severity: "block",
        basis: "景品表示法 第5条第1号（優良誤認・No.1表示）",
        negationAware: true,
        patterns: [
            /業界\s*No\.?\s*1|国内\s*No\.?\s*1|売上\s*No\.?\s*1|(?:顧客)?満足度\s*No\.?\s*1|日本一|世界初|業界初|業界最安|史上最安|全品最安値/gi,
        ],
        allow: [/(?:調査機関|調査時期|自社調べ|第三者機関調査|出典|マーケティング機構)/],
        reason: "客観的な調査根拠（調査機関・時期・対象）のない No.1・最安表示は景品表示法違反リスクが高いです。",
        suggestion: "調査出典と時期を明記するか、具体的なスペック・機能差に書き換えてください。",
    },
    {
        id: "compliance.ja.keihin_absolute",
        locale: "ja",
        severity: "block",
        basis: "景品表示法 第5条第1号（優良誤認）",
        negationAware: true,
        patterns: [
            /絶対(?:に)?(?:効く|効きます|効果|痩せる|痩せます|儲かる|儲かります|失敗しない|満足)|100%\s*(?:効果|保証|満足|安全|確実)|確実に(?:痩せる|痩せます|治る|治ります|稼げる|稼げます|効果)/g,
        ],
        reason: "例外のない効果保証は優良誤認表示に該当するおそれがあります。",
        suggestion: "使用条件や個人差への配慮を前提とした客観的な表現に変更してください。",
    },
    {
        id: "compliance.ja.yakkiho_medical",
        locale: "ja",
        severity: "block",
        basis: "薬機法 第66条・第68条（誇大広告・未承認医薬品的効能）",
        negationAware: true,
        patterns: [
            /(?:シミ|シワ|ニキビ|肌荒れ|薄毛|不眠|疲れ)[をが](?:完治(?:する|します)?|治す|治します|治る|治ります|消す|消します|消える|消えます|根治)|医療級|医薬品レベル|細胞(?:レベルで)?再生|若返り(?:効果|保証)/g,
        ],
        reason: "化粧品・美容家電等で医薬品的効能や治療効果を謳うと薬機法違反になります。",
        suggestion: "「肌を整える」「乾燥による小ジワを目立たなくする（効能評価試験済みの場合）」等、法定範囲の表現に修正してください。",
    },
    {
        id: "compliance.ja.keihin_urgency",
        locale: "ja",
        severity: "warn",
        basis: "景品表示法 第5条第2号（有利誤認）",
        negationAware: true,
        patterns: [/今だけ(?:限定)?半額|本日限り(?:の特別価格)?|残りわずか\s*\d+\s*名|二度とない価格/g],
        reason: "根拠のない期間限定・数量限定の煽りは有利誤認（二重価格・架空限定）とみなされる可能性があります。",
        suggestion: "実際のキャンペーン期間（年月日）と通常価格の根拠を明記してください。",
    },
];
function escapeRegExp(literal) {
    return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function lineOf(lineStarts, offset) {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if ((lineStarts[mid] ?? 0) <= offset)
            lo = mid + 1;
        else
            hi = mid - 1;
    }
    return Math.max(1, hi + 1);
}
function buildExcerptLocal(text, start, end) {
    return (0, types_js_1.buildSafeExcerpt)(text, start, end, 28);
}
function extractCurrentClauseBefore(text, start, maxLen) {
    const raw = text.slice(Math.max(0, start - maxLen), start);
    const breaks = [".", "!", "?", ";", ":", ",", "。", "！", "？", "；", "，", "、", "\n"];
    let cut = -1;
    for (const ch of breaks) {
        const idx = raw.lastIndexOf(ch);
        if (idx > cut)
            cut = idx;
    }
    return cut >= 0 ? raw.slice(cut + 1) : raw;
}
function hasNegationContext(text, start, end, locale) {
    const re = NEGATION_RE[locale];
    const beforeLen = locale === "en" ? 36 : 8;
    let before = extractCurrentClauseBefore(text, start, beforeLen);
    if (locale === "zh") {
        before = before.replace(ZH_NON_NEGATION_IDIOMS_RE, "");
    }
    else if (locale === "en") {
        before = before.replace(EN_NON_NEGATION_IDIOMS_RE, "");
    }
    if (re.test(before))
        return true;
    if (locale === "ja") {
        const rawAfter = text.slice(end, Math.min(text.length, end + 14));
        const afterStop = rawAfter.search(/[。！？、,\n]/);
        const after = afterStop >= 0 ? rawAfter.slice(0, afterStop) : rawAfter;
        if (re.test(after))
            return true;
    }
    return false;
}
function evaluateCompliance(doc, forbidden = []) {
    const findings = [];
    const text = doc.text;
    if (!text)
        return findings;
    const shouldMaskMd = doc.sourceKind === "markdown" && doc.channel !== "social" && doc.channel !== "ad";
    const scanText = (0, types_js_1.foldFullWidthAscii)(shouldMaskMd ? (0, types_js_1.maskMarkdownNonProse)(text) : text);
    for (const rule of exports.COMPLIANCE_RULES) {
        if (rule.locale !== "any" && rule.locale !== doc.locale)
            continue;
        if (rule.channels && !rule.channels.includes(doc.channel))
            continue;
        for (const pattern of rule.patterns) {
            const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
            const re = new RegExp(pattern.source, flags);
            let m;
            while ((m = re.exec(scanText)) !== null) {
                const start = m.index;
                const end = start + m[0].length;
                const matched = text.slice(start, end);
                if (rule.negationAware && hasNegationContext(scanText, start, end, doc.locale)) {
                    if (matched.length === 0)
                        re.lastIndex++;
                    continue;
                }
                if (rule.allow?.some((a) => a.test(scanText.slice(Math.max(0, start - 14), Math.min(scanText.length, end + 18))))) {
                    if (matched.length === 0)
                        re.lastIndex++;
                    continue;
                }
                findings.push({
                    id: rule.id,
                    dimension: "compliance",
                    severity: rule.severity,
                    locale: rule.locale,
                    matched,
                    start,
                    end,
                    line: lineOf(doc.lineStarts, start),
                    excerpt: buildExcerptLocal(text, start, end),
                    reason: rule.reason,
                    suggestion: rule.suggestion,
                    basis: rule.basis,
                });
                if (matched.length === 0)
                    re.lastIndex++;
            }
        }
    }
    for (const rawForbidden of forbidden) {
        const term = (0, types_js_1.foldFullWidthAscii)(rawForbidden.trim());
        if (!term)
            continue;
        const re = new RegExp(escapeRegExp(term), "gi");
        let m;
        while ((m = re.exec(scanText)) !== null) {
            const start = m.index;
            const end = start + m[0].length;
            const matched = text.slice(start, end);
            if (hasNegationContext(scanText, start, end, doc.locale)) {
                if (matched.length === 0)
                    re.lastIndex++;
                continue;
            }
            findings.push({
                id: "compliance.custom.forbidden",
                dimension: "compliance",
                severity: "block",
                locale: "any",
                matched,
                start,
                end,
                line: lineOf(doc.lineStarts, start),
                excerpt: buildExcerptLocal(text, start, end),
                reason: `Matches custom forbidden claim "${rawForbidden.trim()}".`,
                suggestion: "Remove this claim or rewrite strictly within approved facts.",
                basis: "Custom --forbidden constraint",
            });
            if (matched.length === 0)
                re.lastIndex++;
        }
    }
    return findings;
}

  },
  "./rules/claim-grounding.js": function (require, exports, module) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.evaluateClaimGrounding = evaluateClaimGrounding;
const types_js_1 = require("../domain/types.js");
const CN_DIGIT_MAP = {
    零: "0",
    一: "1",
    二: "2",
    两: "2",
    三: "3",
    四: "4",
    五: "5",
    六: "6",
    七: "7",
    八: "8",
    九: "9",
    十: "10",
};
const ZH_NON_NEGATION_IDIOMS_RE = /(?:不仅|不但|不止|不只|不光|无添加|无香精|无酒精|无防腐|告别|特别|非常|不要错过|别错过)/g;
const EN_NON_NEGATION_IDIOMS_RE = /\b(?:no\s+matter|without\s+(?:lifting|waiting|hassle|effort|fail|compromise|coding)|not\s+(?:only|just))\b/gi;
const NEGATION_RE = {
    zh: /(?:不(?:会|能|可|含|承诺|保证|宣称|根治|治疗)?|非|无(?:法|需)?|没(?:有)?|勿|未|别|拒绝|禁止|避免|切勿|无需)/,
    en: /\b(?:not|never|no|without|unverified|non)\b/i,
    ja: /(?:しない|ではない|ではなく|ありません|限りません|ません|未取得|非対応)/,
};
const SINGULAR_ZH_CLASSIFIERS = new Set(["张", "条", "瓶", "罐", "支", "粒", "片", "颗", "套", "款", "节"]);
const AUTHORITY_PATTERNS = [
    { locale: "en", pattern: /\bFDA[- ]?(?:approved|cleared|certified)\b/gi, keywords: ["fda"], label: "FDA endorsement" },
    { locale: "en", pattern: /\bclinically\s+(?:proven|tested|validated)\b/gi, keywords: ["clinical"], label: "clinical claim" },
    { locale: "en", pattern: /\bdermatologist[- ]?(?:recommended|tested|approved)\b/gi, keywords: ["dermatologist"], label: "dermatologist endorsement" },
    { locale: "en", pattern: /\bSOC\s*2(?:\s*Type\s*II)?\s*(?:certified|compliant)\b/gi, keywords: ["soc 2", "soc2"], label: "SOC 2 certification" },
    { locale: "en", pattern: /\bISO\s*27001\s*(?:certified|compliant)\b/gi, keywords: ["iso 27001", "iso27001"], label: "ISO 27001 certification" },
    { locale: "en", pattern: /\bHIPAA\s*(?:certified|compliant)\b/gi, keywords: ["hipaa"], label: "HIPAA compliance" },
    {
        locale: "en",
        pattern: /\btrusted\s+by\s+[\d,]+(?:\+|k|m)?\+?\s*(?:[a-z-]+\s+){0,2}(?:teams?|companies|users?|customers?|brands?|organizations?)\b/gi,
        keywords: ["trusted by"],
        label: "social-proof scale claim",
    },
    { locale: "en", pattern: /\bfeatured\s+in\s+Forbes\b/gi, keywords: ["forbes"], label: "Forbes press endorsement" },
    { locale: "en", pattern: /\bfeatured\s+in\s+TechCrunch\b/gi, keywords: ["techcrunch"], label: "TechCrunch press endorsement" },
    { locale: "en", pattern: /\bfeatured\s+in\s+Wired\b/gi, keywords: ["wired"], label: "Wired press endorsement" },
    { locale: "en", pattern: /\bfeatured\s+in\s+Bloomberg\b/gi, keywords: ["bloomberg"], label: "Bloomberg press endorsement" },
    { locale: "en", pattern: /\bfeatured\s+in\s+(?:NYT|New\s+York\s+Times)\b/gi, keywords: ["nyt", "new york times"], label: "NYT press endorsement" },
    { locale: "zh", pattern: /临床(?:验证|实测|测试)/g, keywords: ["临床"], label: "临床实测宣称" },
    { locale: "zh", pattern: /三甲医院/g, keywords: ["三甲医院"], label: "医院背书" },
    { locale: "zh", pattern: /(?:皮肤科)?医生(?:推荐|强推|研制|联合研发)/g, keywords: ["医生"], label: "医生背书" },
    { locale: "zh", pattern: /FDA\s*认证/gi, keywords: ["fda"], label: "FDA 认证" },
    { locale: "zh", pattern: /欧盟认证/g, keywords: ["欧盟认证"], label: "欧盟认证" },
    { locale: "zh", pattern: /SGS\s*检测/gi, keywords: ["sgs"], label: "SGS 检测" },
    { locale: "zh", pattern: /国家专利|专利号/g, keywords: ["专利"], label: "国家专利宣称" },
    { locale: "zh", pattern: /质检报告/g, keywords: ["质检报告"], label: "质检报告宣称" },
    { locale: "zh", pattern: /日本\s*COSME\s*(?:大赏)?第一/gi, keywords: ["cosme"], label: "COSME 榜单宣称" },
    { locale: "ja", pattern: /(?:皮膚科医|医師)(?:推奨|監修)/g, keywords: ["医師", "皮膚科医"], label: "医師推奨・監修表記" },
    { locale: "ja", pattern: /臨床試験済み/g, keywords: ["臨床試験"], label: "臨床試験表記" },
    { locale: "ja", pattern: /第三者機関(?:実証|認証)/g, keywords: ["第三者機関"], label: "第三者機関表記" },
    { locale: "ja", pattern: /厚生労働省認可/g, keywords: ["厚生労働省"], label: "厚生労働省認可表記" },
    { locale: "ja", pattern: /特許取得済み?/g, keywords: ["特許"], label: "特許取得表記" },
    { locale: "ja", pattern: /@?cosme\s*(?:第)?1位/gi, keywords: ["cosme"], label: "@cosme ランキング表記" },
];
function cleanNum(raw) {
    const n = Number(raw.replace(/,/g, ""));
    return Number.isFinite(n) ? String(n) : raw.replace(/,/g, "");
}
function normalizeUnit(raw) {
    const lower = raw.toLowerCase().replace(/\s+/g, "");
    if (lower === "h" || lower === "hr" || lower === "hrs" || lower === "hour" || lower === "hours" || lower === "小时" || lower === "時間") {
        return "hours";
    }
    if (lower === "min" || lower === "mins" || lower === "minute" || lower === "minutes" || lower === "分钟" || lower === "分") {
        return "minutes";
    }
    if (lower === "s" || lower === "sec" || lower === "secs" || lower === "second" || lower === "seconds" || lower === "秒") {
        return "seconds";
    }
    if (lower === "day" || lower === "days" || lower === "天" || lower === "日" || lower === "日間")
        return "days";
    if (lower === "℃")
        return "c";
    return lower;
}
function canonicalZhDiscount(raw) {
    const compact = raw.replace(/\s+/g, "");
    const twoDigitNum = compact.match(/^([1-9])([1-9])折$/);
    if (twoDigitNum) {
        return `disc:${twoDigitNum[1]}.${twoDigitNum[2]}`;
    }
    const decNum = compact.match(/^(\d(?:\.\d)?)折$/);
    if (decNum) {
        return `disc:${cleanNum(decNum[1] ?? "")}`;
    }
    const cnTwo = compact.match(/^([一二两三四五六七八九])([一二三四五六七八九])折$/);
    if (cnTwo) {
        return `disc:${CN_DIGIT_MAP[cnTwo[1]] ?? cnTwo[1]}.${CN_DIGIT_MAP[cnTwo[2]] ?? cnTwo[2]}`;
    }
    const cnOne = compact.match(/^([一二两三四五六七八九])(?:点([一二三四五六七八九]))?折$/);
    if (cnOne) {
        const a = CN_DIGIT_MAP[cnOne[1]] ?? cnOne[1];
        const b = cnOne[2] ? `.${CN_DIGIT_MAP[cnOne[2]] ?? cnOne[2]}` : "";
        return `disc:${a}${b}`;
    }
    return `disc:${compact}`;
}
function canonicalScaleNumber(rawNum) {
    const s = rawNum.replace(/[,+\s]/g, "").toLowerCase();
    const m = s.match(/^(\d+(?:\.\d+)?)(k|m|万|億)?$/);
    if (!m)
        return `scale:${s}`;
    let val = Number(m[1]);
    const mult = m[2];
    if (mult === "k")
        val *= 1_000;
    else if (mult === "m")
        val *= 1_000_000;
    else if (mult === "万")
        val *= 10_000;
    else if (mult === "億")
        val *= 100_000_000;
    return `scale:${val}`;
}
function resolvePriceCurrency(token, localeHint) {
    const lower = token.toLowerCase();
    if (lower.includes("$") || lower.includes("usd"))
        return "usd";
    if (lower.includes("€") || lower.includes("eur"))
        return "eur";
    if (lower.includes("£") || lower.includes("gbp"))
        return "gbp";
    if (lower.includes("円") || lower.includes("jpy"))
        return "jpy";
    if (lower.includes("元") || lower.includes("块") || lower.includes("cny"))
        return "cny";
    if (lower.includes("¥") || lower.includes("￥"))
        return localeHint === "ja" ? "jpy" : "cny";
    return "price";
}
const NUM_SCAN_RE = /(?<![\d.])(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?/g;
const PCT_TAIL_RE = /\s*%/y;
const MULT_TAIL_RE = /(?:x\b|倍)/iy;
const PRICE_SUFFIX_TAIL_RE = /\s*(?:元|块钱|円|(?:usd|jpy|cny|eur|gbp)\b)/iy;
const SCALE_TAIL_RE = /(\s*(?:k|K|M|万|億)?\+?)\s*(?:[A-Za-z-]+\s+){0,2}(?:(?:teams?|companies|users?|customers?|brands?|developers?|organizations?)\b|用户|人(?:使用|选择|好评)?|社|名)/y;
const SPEC_TAIL_RE = /(?:\s*|-)(?:(ml|mL|mg|kg|g|Hz|kHz|mAh|ms|MB\/s|GB\/s|MB|GB|TB|W|mm|cm|nm|dB|hours?|hrs?|h|minutes?|mins?|min|seconds?|secs?|sec|s|days?|day)\b|(℃|小时|分钟|天|周|个月|年|時間|日間|分|秒|粒|条|片|颗|张|支(?!持|付|配|架|撑|柱|离|线|出|援|招)|瓶|罐|套|款|节))/y;
function extractNumericClaims(rawText, locale) {
    const text = (0, types_js_1.foldFullWidthAscii)(rawText);
    const claims = [];
    let m;
    NUM_SCAN_RE.lastIndex = 0;
    while ((m = NUM_SCAN_RE.exec(text)) !== null) {
        const rawNum = m[0];
        const start = m.index;
        const end = start + rawNum.length;
        const prevCh = start > 0 ? text[start - 1] : "";
        const hasIdentPrev = /[A-Za-z0-9.]/.test(prevCh);
        PCT_TAIL_RE.lastIndex = end;
        const pctHit = PCT_TAIL_RE.exec(text);
        if (pctHit) {
            const fullEnd = end + pctHit[0].length;
            claims.push({
                raw: rawText.slice(start, fullEnd),
                canonical: `pct:${cleanNum(rawNum)}`,
                start,
                end: fullEnd,
                kind: "percentage",
                highRiskWithoutFacts: true,
            });
        }
        PRICE_SUFFIX_TAIL_RE.lastIndex = end;
        const priceHit = PRICE_SUFFIX_TAIL_RE.exec(text);
        if (priceHit) {
            const fullEnd = end + priceHit[0].length;
            const matchedText = text.slice(start, fullEnd);
            const currency = resolvePriceCurrency(matchedText, locale);
            claims.push({
                raw: rawText.slice(start, fullEnd),
                canonical: `${currency}:${cleanNum(rawNum)}`,
                start,
                end: fullEnd,
                kind: "price",
                highRiskWithoutFacts: false,
            });
        }
        if (!hasIdentPrev) {
            MULT_TAIL_RE.lastIndex = end;
            const multHit = MULT_TAIL_RE.exec(text);
            if (multHit) {
                const num = cleanNum(rawNum);
                if (num !== "1") {
                    const fullEnd = end + multHit[0].length;
                    claims.push({
                        raw: rawText.slice(start, fullEnd),
                        canonical: `mult:${num}`,
                        start,
                        end: fullEnd,
                        kind: "multiplier",
                        highRiskWithoutFacts: true,
                    });
                }
            }
            SCALE_TAIL_RE.lastIndex = end;
            const scaleHit = SCALE_TAIL_RE.exec(text);
            if (scaleHit) {
                const numWithUnit = `${rawNum}${scaleHit[1] ?? ""}`;
                const digitsOnly = Number(numWithUnit.replace(/[^0-9.]/g, ""));
                const hasBigUnit = /[kKmM万億]/.test(numWithUnit);
                if (hasBigUnit || digitsOnly >= 100) {
                    const fullEnd = end + scaleHit[0].length;
                    claims.push({
                        raw: rawText.slice(start, fullEnd),
                        canonical: canonicalScaleNumber(numWithUnit),
                        start,
                        end: fullEnd,
                        kind: "scale",
                        highRiskWithoutFacts: true,
                    });
                }
            }
            SPEC_TAIL_RE.lastIndex = end;
            const specHit = SPEC_TAIL_RE.exec(text);
            if (specHit) {
                const rawUnit = specHit[1] ?? specHit[2] ?? "";
                const fullEnd = end + specHit[0].length;
                const after = text.slice(fullEnd, fullEnd + 16);
                const before = text.slice(Math.max(0, start - 8), start);
                const skipYear = rawUnit === "年" && /^(?:19|20)\d{2}$/.test(rawNum);
                const skipOrdinal = start > 0 && text[start - 1] === "第";
                const skipSingularClf = rawNum === "1" && SINGULAR_ZH_CLASSIFIERS.has(rawUnit);
                const skipStreetW = rawUnit === "W" && /^\s+[A-Z][a-z]+/.test(after);
                const skipSecondHalf = (rawUnit === "second" || rawUnit === "Second") && /^(?:19|20)\d{2}$/.test(rawNum);
                const skipZhFen = rawUnit === "分" && locale === "zh";
                const skipRatingFen = rawUnit === "分" && /(?:评分|得分|满分|打分)/.test(before);
                if (!skipYear && !skipOrdinal && !skipSingularClf && !skipStreetW && !skipSecondHalf && !skipZhFen && !skipRatingFen) {
                    claims.push({
                        raw: rawText.slice(start, fullEnd),
                        canonical: `spec:${cleanNum(rawNum)}${normalizeUnit(rawUnit)}`,
                        start,
                        end: fullEnd,
                        kind: "spec",
                        highRiskWithoutFacts: false,
                    });
                }
            }
        }
    }
    const pricePatterns = [
        /(?:\$|¥|￥|€|£)\s*(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?/g,
        /(?:仅需?|只要|到手|售价|定价|券后|立减|直降|满)\s*(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?\s*块(?![状头地石肉糖砖饼布板])/g,
    ];
    for (const re of pricePatterns) {
        while ((m = re.exec(text)) !== null) {
            const n = m[0].match(/(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?/);
            if (!n)
                continue;
            const currency = resolvePriceCurrency(m[0], locale);
            claims.push({
                raw: rawText.slice(m.index, m.index + m[0].length),
                canonical: `${currency}:${cleanNum(n[0])}`,
                start: m.index,
                end: m.index + m[0].length,
                kind: "price",
                highRiskWithoutFacts: false,
            });
        }
    }
    const zhDiscountRe = /(?<![一二两三四五六七八九十\d])(?:\d(?:\.\d)?|[1-9][1-9]|[二两三四五六七八九](?:点?[一二三四五六七八九])?)\s*折(?!叠|射|光|痕|旧|算|扣|磨|腾|断|服|柳|耳|屏|伞|门|页|窗|椅|床|机|扇|尺|梯|式)/g;
    while ((m = zhDiscountRe.exec(text)) !== null) {
        claims.push({
            raw: rawText.slice(m.index, m.index + m[0].length),
            canonical: canonicalZhDiscount(m[0]),
            start: m.index,
            end: m.index + m[0].length,
            kind: "discount",
            highRiskWithoutFacts: true,
        });
    }
    const zhOneDiscountRe = /(?:(?:打|低至|享|全场|限时|立享|优惠)\s*(一\s*折)|(?<![一二两三四五六七八九十\d])(一\s*折)\s*(?:起|封顶|优惠|购|抢|清仓))/g;
    while ((m = zhOneDiscountRe.exec(text)) !== null) {
        claims.push({
            raw: rawText.slice(m.index, m.index + m[0].length),
            canonical: "disc:1",
            start: m.index,
            end: m.index + m[0].length,
            kind: "discount",
            highRiskWithoutFacts: true,
        });
    }
    const spfRe = /\bSPF\s*\d+\+?|\bPA\+{1,4}/gi;
    while ((m = spfRe.exec(text)) !== null) {
        claims.push({
            raw: rawText.slice(m.index, m.index + m[0].length),
            canonical: `spec:${m[0].toLowerCase().replace(/\s+/g, "")}`,
            start: m.index,
            end: m.index + m[0].length,
            kind: "spec",
            highRiskWithoutFacts: false,
        });
    }
    return claims;
}
function buildFactTokenSet(facts, locale) {
    const combined = facts.join("\n");
    const folded = (0, types_js_1.foldFullWidthAscii)(combined);
    const tokens = new Set();
    for (const item of extractNumericClaims(combined, locale)) {
        tokens.add(item.canonical);
    }
    const rangeRe = /(?<![\d.])((?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?)\s*(?:[-~—–至]|to)\s*((?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?)\s*(?:(ml|mL|mg|kg|g|Hz|kHz|mAh|ms|MB|GB|TB|W|mm|cm|nm|dB|hours?|hrs?|h|minutes?|mins?|seconds?|secs?|s|days?|x)\b|(%|℃|小时|分钟|秒|天|時間|分|日間|倍))/gi;
    let m;
    while ((m = rangeRe.exec(folded)) !== null) {
        const n1 = cleanNum(m[1] ?? "");
        const n2 = cleanNum(m[2] ?? "");
        const rawUnit = m[3] ?? m[4] ?? "";
        if (rawUnit === "%") {
            tokens.add(`pct:${n1}`);
            tokens.add(`pct:${n2}`);
        }
        else if (rawUnit.toLowerCase() === "x" || rawUnit === "倍") {
            tokens.add(`mult:${n1}`);
            tokens.add(`mult:${n2}`);
        }
        else {
            const u = normalizeUnit(rawUnit);
            tokens.add(`spec:${n1}${u}`);
            tokens.add(`spec:${n2}${u}`);
        }
    }
    return tokens;
}
function lineOf(lineStarts, offset) {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if ((lineStarts[mid] ?? 0) <= offset)
            lo = mid + 1;
        else
            hi = mid - 1;
    }
    return Math.max(1, hi + 1);
}
function buildExcerptLocal(text, start, end) {
    return (0, types_js_1.buildSafeExcerpt)(text, start, end, 28);
}
const CLAUSE_BREAKS = [".", "!", "?", ";", ":", ",", "|", "—", "–", "。", "！", "？", "；", "：", "，", "、", "\n"];
const STRICT_DISCLAIMER_RE = {
    en: /\b(?:not|never|cannot|can't|does\s+not|doesn't|do\s+not|don't|won't|will\s+not|no)\s+(?:guarantee(?:s|d|ing)?|promise(?:s|d|ing)?|claim(?:s|ed|ing)?|ensure(?:s|d|ing)?|assure(?:s|d|ing)?)\b/i,
    zh: /(?:不|不能|无法|不会|未|绝不|决不|并不)(?:保证|承诺|宣称|确保|担保)/,
    ja: /(?:保証|約束)(?:しません|しない|いたしません|できません)|とは限りません/,
};
const DISCOUNT_TAIL_RE = /^\s*(?:off\b|discount\b|オフ|割引|引)/i;
function extractClauseBefore(text, start, maxLen) {
    const rawBefore = text.slice(Math.max(0, start - maxLen), start);
    let cut = -1;
    for (const ch of CLAUSE_BREAKS) {
        const idx = rawBefore.lastIndexOf(ch);
        if (idx > cut)
            cut = idx;
    }
    return cut >= 0 ? rawBefore.slice(cut + 1) : rawBefore;
}
function extractClauseAfter(text, end, maxLen) {
    const rawAfter = text.slice(end, Math.min(text.length, end + maxLen));
    let stop = -1;
    for (const ch of CLAUSE_BREAKS) {
        const idx = rawAfter.indexOf(ch);
        if (idx >= 0 && (stop === -1 || idx < stop))
            stop = idx;
    }
    return stop >= 0 ? rawAfter.slice(0, stop) : rawAfter;
}
function hasClaimNegation(text, start, end, locale) {
    const re = NEGATION_RE[locale];
    const maxLen = locale === "en" ? 28 : 8;
    let before = extractClauseBefore(text, start, maxLen);
    if (locale === "zh")
        before = before.replace(ZH_NON_NEGATION_IDIOMS_RE, "");
    else if (locale === "en")
        before = before.replace(EN_NON_NEGATION_IDIOMS_RE, "");
    if (re.test(before))
        return true;
    if (locale === "ja") {
        const after = extractClauseAfter(text, end, 14);
        if (re.test(after))
            return true;
    }
    return false;
}
function isDisclaimerNegatedNumber(text, item, locale) {
    if (item.kind !== "percentage")
        return false;
    const after = extractClauseAfter(text, item.end, 16);
    if (DISCOUNT_TAIL_RE.test(after))
        return false;
    const re = STRICT_DISCLAIMER_RE[locale];
    const before = extractClauseBefore(text, item.start, locale === "en" ? 28 : 10);
    if (re.test(before))
        return true;
    if (locale === "ja" && re.test(after))
        return true;
    return false;
}
function evaluateClaimGrounding(doc, facts = []) {
    const text = doc.text;
    if (!text)
        return { extractedClaimsCount: 0, findings: [] };
    const cleanFacts = facts.map((f) => f.trim()).filter(Boolean);
    const hasFacts = cleanFacts.length > 0;
    const factTokens = hasFacts ? buildFactTokenSet(cleanFacts, doc.locale) : new Set();
    const factsLower = (0, types_js_1.foldFullWidthAscii)(cleanFacts.join("\n")).toLowerCase();
    const shouldMaskMd = doc.sourceKind === "markdown" && doc.channel !== "social" && doc.channel !== "ad";
    const proseText = shouldMaskMd ? (0, types_js_1.maskMarkdownNonProse)(text) : text;
    const scanText = (0, types_js_1.foldFullWidthAscii)(proseText);
    const numericClaims = extractNumericClaims(proseText, doc.locale);
    const findings = [];
    const seen = new Set();
    for (const item of numericClaims) {
        if (hasFacts) {
            if (factTokens.has(item.canonical))
                continue;
            if (isDisclaimerNegatedNumber(scanText, item, doc.locale))
                continue;
            const key = `num::${item.start}::${item.canonical}`;
            if (seen.has(key))
                continue;
            seen.add(key);
            findings.push({
                id: "claim.ungrounded_number",
                dimension: "claim",
                severity: "block",
                locale: doc.locale,
                matched: item.raw,
                start: item.start,
                end: item.end,
                line: lineOf(doc.lineStarts, item.start),
                excerpt: buildExcerptLocal(text, item.start, item.end),
                reason: `Numeric claim "${item.raw}" (${item.canonical}) is not supported by the approved facts whitelist.`,
                suggestion: "Replace with a number verified in --facts, or remove the fabricated figure.",
                basis: "Fact whitelist grounding",
            });
        }
        else if (item.highRiskWithoutFacts) {
            if (hasClaimNegation(scanText, item.start, item.end, doc.locale))
                continue;
            const key = `unv::${item.start}::${item.canonical}`;
            if (seen.has(key))
                continue;
            seen.add(key);
            findings.push({
                id: "claim.unverified_stat",
                dimension: "claim",
                severity: "warn",
                locale: doc.locale,
                matched: item.raw,
                start: item.start,
                end: item.end,
                line: lineOf(doc.lineStarts, item.start),
                excerpt: buildExcerptLocal(text, item.start, item.end),
                reason: `High-impact claim "${item.raw}" has no attached --facts sheet to verify it.`,
                suggestion: "Pass --facts <file> with verified numbers or cite the measurement date and sample size.",
            });
        }
    }
    for (const auth of AUTHORITY_PATTERNS) {
        if (auth.locale !== "any" && auth.locale !== doc.locale)
            continue;
        const flags = auth.pattern.flags.includes("g") ? auth.pattern.flags : `${auth.pattern.flags}g`;
        const re = new RegExp(auth.pattern.source, flags);
        let m;
        while ((m = re.exec(scanText)) !== null) {
            const start = m.index;
            const end = start + m[0].length;
            const matched = text.slice(start, end);
            if (hasClaimNegation(scanText, start, end, doc.locale)) {
                if (matched.length === 0)
                    re.lastIndex++;
                continue;
            }
            if (hasFacts) {
                const supported = auth.keywords.some((kw) => factsLower.includes(kw));
                if (supported) {
                    if (matched.length === 0)
                        re.lastIndex++;
                    continue;
                }
                const key = `auth::${start}::${matched.toLowerCase()}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                        id: "claim.ungrounded_authority",
                        dimension: "claim",
                        severity: "block",
                        locale: doc.locale,
                        matched,
                        start,
                        end,
                        line: lineOf(doc.lineStarts, start),
                        excerpt: buildExcerptLocal(text, start, end),
                        reason: `Authority claim "${matched}" (${auth.label}) is absent from approved --facts.`,
                        suggestion: "Remove unverified authority endorsement or add official proof to --facts.",
                        basis: "Fact whitelist grounding",
                    });
                }
            }
            else {
                const key = `authwarn::${start}::${matched.toLowerCase()}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    findings.push({
                        id: "claim.unverified_authority",
                        dimension: "claim",
                        severity: "warn",
                        locale: doc.locale,
                        matched,
                        start,
                        end,
                        line: lineOf(doc.lineStarts, start),
                        excerpt: buildExcerptLocal(text, start, end),
                        reason: `Authority endorsement "${matched}" (${auth.label}) requires documented proof.`,
                        suggestion: "Verify this endorsement in --facts or link the public certificate/report.",
                    });
                }
            }
            if (matched.length === 0)
                re.lastIndex++;
        }
    }
    return {
        extractedClaimsCount: numericClaims.length,
        findings,
    };
}

  },
  "./engine/audit.js": function (require, exports, module) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.auditCopy = auditCopy;
const types_js_1 = require("../domain/types.js");
const normalize_js_1 = require("../ingest/normalize.js");
const claim_grounding_js_1 = require("../rules/claim-grounding.js");
const compliance_rules_js_1 = require("../rules/compliance-rules.js");
const slop_rules_js_1 = require("../rules/slop-rules.js");
function gradeFromScore(score) {
    if (score >= 90)
        return "A";
    if (score >= 80)
        return "B";
    if (score >= 70)
        return "C";
    if (score >= 55)
        return "D";
    return "F";
}
function deduplicateAndSort(raw) {
    const map = new Map();
    for (const f of raw) {
        const key = `${f.id}::${f.start}::${f.end}::${f.matched}`;
        if (!map.has(key))
            map.set(key, f);
    }
    return [...map.values()].sort((a, b) => {
        const sevDiff = types_js_1.SEVERITY_RANK[a.severity] - types_js_1.SEVERITY_RANK[b.severity];
        if (sevDiff !== 0)
            return sevDiff;
        if (a.start !== b.start)
            return a.start - b.start;
        return a.id.localeCompare(b.id);
    });
}
function auditCopy(input) {
    const doc = (0, normalize_js_1.normalizeInput)(input);
    const facts = (input.facts ?? []).map((f) => f.trim()).filter(Boolean);
    const forbidden = (input.forbidden ?? []).map((f) => f.trim()).filter(Boolean);
    const slopFindings = (0, slop_rules_js_1.evaluateSlopAndStructure)(doc);
    const complianceFindings = (0, compliance_rules_js_1.evaluateCompliance)(doc, forbidden);
    const claimResult = (0, claim_grounding_js_1.evaluateClaimGrounding)(doc, facts);
    const findings = deduplicateAndSort([
        ...slopFindings,
        ...complianceFindings,
        ...claimResult.findings,
    ]);
    const byDimension = {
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
        if (f.severity === "block")
            block += 1;
        else if (f.severity === "warn")
            warn += 1;
        else
            info += 1;
        if (f.dimension === "slop" || f.dimension === "structure") {
            slopWeight += f.weight ?? 1.0;
        }
        else {
            if (f.severity === "block")
                trustPenalty += 22;
            else if (f.severity === "warn")
                trustPenalty += 7;
            else
                trustPenalty += 2;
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

  },
  "./engine/diff.js": function (require, exports, module) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.compareCopy = compareCopy;
const audit_js_1 = require("./audit.js");
function computeLcsDiff(beforeLines, afterLines) {
    const n = beforeLines.length;
    const m = afterLines.length;
    if (n * m > 250_000) {
        const fallback = [];
        for (let i = 0; i < n; i++)
            fallback.push({ kind: "remove", beforeLine: i + 1, text: beforeLines[i] ?? "" });
        for (let j = 0; j < m; j++)
            fallback.push({ kind: "add", afterLine: j + 1, text: afterLines[j] ?? "" });
        return fallback;
    }
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
        const row = dp[i];
        const nextRow = dp[i + 1];
        for (let j = m - 1; j >= 0; j--) {
            if (beforeLines[i] === afterLines[j]) {
                row[j] = (nextRow[j + 1] ?? 0) + 1;
            }
            else {
                const down = nextRow[j] ?? 0;
                const right = row[j + 1] ?? 0;
                row[j] = down >= right ? down : right;
            }
        }
    }
    const diff = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (beforeLines[i] === afterLines[j]) {
            diff.push({ kind: "equal", beforeLine: i + 1, afterLine: j + 1, text: beforeLines[i] ?? "" });
            i += 1;
            j += 1;
        }
        else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
            diff.push({ kind: "remove", beforeLine: i + 1, text: beforeLines[i] ?? "" });
            i += 1;
        }
        else {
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
function multisetDiff(before, after) {
    const sig = (f) => `${f.id}::${f.matched.toLowerCase().trim()}`;
    const beforeCounts = new Map();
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
        }
        else {
            introducedCount += 1;
        }
    }
    let resolvedCount = 0;
    for (const left of beforeCounts.values())
        resolvedCount += left;
    return { resolvedCount, remainingCount, introducedCount };
}
function compareCopy(beforeInput, afterInput, title = "Copy Unslop Redline Diff") {
    const before = (0, audit_js_1.auditCopy)({ ...beforeInput, label: beforeInput.label ?? "Before" });
    const explicitLocale = afterInput.locale && afterInput.locale !== "auto"
        ? afterInput.locale
        : beforeInput.locale && beforeInput.locale !== "auto"
            ? beforeInput.locale
            : "auto";
    const after = (0, audit_js_1.auditCopy)({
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

  },
  "./report/sarif.js": function (require, exports, module) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderAuditSarif = renderAuditSarif;
function toSarifLevel(severity) {
    if (severity === "block")
        return "error";
    if (severity === "warn")
        return "warning";
    return "note";
}
function sanitizeArtifactUri(raw) {
    if (!raw)
        return "copy.txt";
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "-")
        return "stdin";
    const posix = trimmed.replace(/\\/g, "/");
    const hasScheme = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(posix);
    const hasDrive = /^[A-Za-z]:/.test(posix);
    const isAbs = hasScheme || hasDrive || posix.startsWith("/") || posix.startsWith("//");
    const stack = [];
    let escapedRoot = false;
    for (const seg of posix.split("/")) {
        if (!seg || seg === ".")
            continue;
        if (seg === "..") {
            if (stack.length > 0)
                stack.pop();
            else
                escapedRoot = true;
            continue;
        }
        stack.push(seg);
    }
    let kept;
    if (isAbs || escapedRoot) {
        const cleanLeaf = [...stack]
            .reverse()
            .find((seg) => !seg.includes(":") && seg !== "." && seg !== "..");
        kept = cleanLeaf ? [cleanLeaf] : ["copy.txt"];
    }
    else {
        kept = stack.length > 0 ? stack : ["copy.txt"];
    }
    return kept.map((seg) => encodeURIComponent(seg)).join("/");
}
function computeLineStarts(text) {
    const starts = [0];
    for (let i = 0; i < text.length; i += 1) {
        if (text.charCodeAt(i) === 10)
            starts.push(i + 1);
    }
    return starts;
}
function offsetToLineCol(lineStarts, offset, textLen) {
    const clamped = Math.max(0, Math.min(offset, textLen));
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lineStarts[mid] <= clamped)
            lo = mid + 1;
        else
            hi = mid - 1;
    }
    const idx = Math.max(0, hi);
    return {
        line: idx + 1,
        column: clamped - lineStarts[idx] + 1,
    };
}
function fnv1aHex(input) {
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < input.length; i += 1) {
        const c = input.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
        h2 = Math.imul(h2 ^ ((c << 5) | i), 0x85ebca6b) >>> 0;
    }
    return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}
function formatMessage(f) {
    const parts = [`${f.reason}`];
    if (f.basis)
        parts.push(`Basis: ${f.basis}.`);
    if (f.suggestion)
        parts.push(`Suggestion: ${f.suggestion}`);
    return parts.join(" ");
}
function renderAuditSarif(report, options = {}) {
    const uri = sanitizeArtifactUri(options.uri ?? report.label);
    const lineStarts = computeLineStarts(report.normalizedText);
    const textLen = report.normalizedText.length;
    const rulesById = new Map();
    for (const f of report.findings) {
        if (!rulesById.has(f.id))
            rulesById.set(f.id, f);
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
    const mapSourceLine = (normLine) => {
        if (lineMap && normLine >= 1 && normLine <= lineMap.length) {
            return lineMap[normLine - 1];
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

  }
  };
  const __cache = Object.create(null);

  function __resolve(fromId, request) {
    const baseParts = fromId.split("/").slice(0, -1);
    const reqParts = request.split("/");
    const stack = baseParts.slice();
    for (const part of reqParts) {
      if (!part || part === ".") continue;
      if (part === "..") {
        if (stack.length > 1) stack.pop();
        continue;
      }
      stack.push(part);
    }
    return stack.join("/");
  }

  function __require(id) {
    if (__cache[id]) return __cache[id].exports;
    const factory = __modules[id];
    if (!factory) {
      throw new Error("copy-unslop browser bundle missing module: " + id);
    }
    const mod = { exports: {} };
    __cache[id] = mod;
    const localRequire = function (req) {
      return __require(__resolve(id, req));
    };
    factory(localRequire, mod.exports, mod);
    return mod.exports;
  }

  const domain = __require("./domain/types.js");
  const ingest = __require("./ingest/normalize.js");
  const audit = __require("./engine/audit.js");
  const diff = __require("./engine/diff.js");
  const sarif = __require("./report/sarif.js");

  global.CopyUnslop = Object.freeze({
    version: "1.0.0",
    auditCopy: audit.auditCopy,
    compareCopy: diff.compareCopy,
    renderAuditSarif: sarif.renderAuditSarif,
    detectLocale: ingest.detectLocale,
    detectSourceKind: ingest.detectSourceKind,
    normalizeInput: ingest.normalizeInput,
    VALID_LOCALES: domain.VALID_LOCALES,
    VALID_CHANNELS: domain.VALID_CHANNELS,
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
