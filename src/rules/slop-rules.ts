import {
  foldFullWidthAscii,
  maskMarkdownNonProse,
  type Channel,
  type Dimension,
  type Finding,
  type Locale,
  type NormalizedDocument,
  type Severity,
} from "../domain/types.js";

interface PatternRule {
  readonly id: string;
  readonly dimension: Dimension;
  readonly severity: Severity;
  readonly locale: Locale | "any";
  readonly weight: number;
  readonly channels?: readonly Channel[];
  readonly pattern: RegExp;
  readonly allow?: readonly RegExp[];
  readonly reason: string;
  readonly suggestion: string;
}

const SLOP_RULES: readonly PatternRule[] = [
  // ---------- EN: AI vocabulary & hollow SaaS hype ----------
  {
    id: "slop.en.ai_vocab",
    dimension: "slop",
    severity: "warn",
    locale: "en",
    weight: 1.0,
    pattern:
      /\b(?:delve(?:s|d|ing)?|tapestry|testament|pivotal|paramount|vibrant|foster(?:s|ed|ing)?|underscore(?:s|d|ing)?|realm|embark|spearhead(?:s|ed|ing)?|synergy|holistic|robust|transformative|game[- ]chang(?:er|ing)|cutting[- ]edge|next[- ]gen(?:eration)?|state[- ]of[- ]the[- ]art|world[- ]class|frictionless|effortlessly|seamless(?:ly)?|supercharge(?:s|d|ing)?|unleash(?:es|ed|ing)?|elevate(?:s|d|ing)?|revolutionar(?:y|ies)|revolutioniz(?:e|es|ed|ing))\b/gi,
    reason: "Uses generic AI-generated buzzword instead of a concrete product capability.",
    suggestion: "Replace with a literal verb or measurable outcome.",
  },
  {
    id: "slop.en.unlock_empower",
    dimension: "slop",
    severity: "warn",
    locale: "en",
    weight: 1.2,
    pattern:
      /\b(?:unlock(?:s|ed|ing)?\s+the\s+(?:full\s+)?(?:power|potential)|empower(?:s|ed|ing)?\s+(?:your\s+)?(?:team|business|workflow)s?|streamlin(?:e|es|ed|ing)\s+your\s+workflow|all[- ]in[- ]one\s+(?:ai[- ]powered\s+)?solution|ai[- ]powered\s+(?:[a-z0-9-]+\s+){0,2}(?:platform|engine|solution|analytics))\b/gi,
    reason: "Generic SaaS filler phrase that could describe any product on the internet.",
    suggestion: "Name the exact input, mechanism, and output your product delivers.",
  },
  {
    id: "slop.en.not_just_but",
    dimension: "slop",
    severity: "warn",
    locale: "en",
    weight: 1.3,
    pattern:
      /\b(?:not\s+(?:just|only)\s+[^.!?\n]{2,48},?\s+but\s+(?:also\s+)?|(?:isn|doesn|don)['’]t\s+just\s+[^.!?\n]{2,48}[,;—-]\s*it(?:'s|’s|\s+[a-z]+)\b|more\s+than\s+just\s+a\b)/gi,
    reason: "Classic LLM rhetorical contrast ('not just X, but Y') adds cadence without facts.",
    suggestion: "State the single direct claim in one plain sentence.",
  },
  {
    id: "slop.en.era_opener",
    dimension: "slop",
    severity: "warn",
    locale: "en",
    weight: 1.5,
    pattern:
      /\b(?:in\s+today['’]s\s+(?:fast[- ]paced|ever[- ]evolving|rapidly\s+changing|digital)\s+(?:world|landscape|era|market)|in\s+an\s+era\s+(?:of|where)|say\s+goodbye\s+to\s+[^.!?\n]{2,36}\s+and\s+hello\s+to|tired\s+of\s+[^?\n]{3,48}\?\s*(?:meet|introducing)\b)/gi,
    reason: "Template AI intro hook signals generated copy within the first line.",
    suggestion: "Open with the specific user problem or measured before/after result.",
  },
  {
    id: "slop.en.filler_bridge",
    dimension: "slop",
    severity: "info",
    locale: "en",
    weight: 0.7,
    pattern:
      /\b(?:it['’]s\s+important\s+to\s+note\s+that|needless\s+to\s+say|at\s+the\s+end\s+of\s+the\s+day|whether\s+you['’]re\s+a\s+[^,\n]{2,32}\s+or\s+a\b)/gi,
    reason: "Low-information filler phrase dilutes commercial copy.",
    suggestion: "Delete the throat-clearing clause and lead with the concrete point.",
  },

  // ---------- ZH: AI clichés & oily social hype ----------
  {
    id: "slop.zh.ai_cliche",
    dimension: "slop",
    severity: "warn",
    locale: "zh",
    weight: 1.1,
    pattern:
      /值得一提的是|总而言之|综上所述|不言而喻|在这个快节奏的时代|在这个信息爆炸的时代|让我们一起|无疑是|堪称|赋能|重塑|生态闭环|抓手|开启[^，。\n]{1,8}新篇章|焕然一新|告别烦恼|一站式解决方案|重新定义|痛点全解决/g,
    reason: "包含高频 AI 腔或空洞黑话，读起来像模板化生成文案。",
    suggestion: "替换为具体的产品动作、适用场景或可核对参数。",
  },
  {
    id: "slop.zh.not_just_but",
    dimension: "slop",
    severity: "warn",
    locale: "zh",
    weight: 1.0,
    pattern: /不仅[^，。\n]{1,22}[，,]?\s*(?:更是|而且更|更能|更)/g,
    reason: "高频 AI 递进句式（不仅……更……），容易制造空洞堆砌感。",
    suggestion: "直接陈述最核心的单一卖点，拆成短句。",
  },
  {
    id: "slop.zh.oily_hype",
    dimension: "slop",
    severity: "warn",
    locale: "zh",
    weight: 1.5,
    pattern:
      /家人们谁懂啊|姐妹们(?:冲|快冲)?|宝子们|闭眼(?:入|冲)|yyds|绝绝子|救命太好用了|按头安利|恨不得焊在身上|直接封神|天花板|谁用谁知道|人手必备|冲就完了|真的哭死/gi,
    reason: "过度油腻的模板种草黑话，显著拉低品牌信任度。",
    suggestion: "改为真实使用细节、肤质/场景限定与客观体验对比。",
  },

  // ---------- JA: AI translationese & hollow marketing clichés ----------
  {
    id: "slop.ja.translationese",
    dimension: "slop",
    severity: "warn",
    locale: "ja",
    weight: 1.2,
    pattern:
      /革新的なソリューション|次世代のソリューション|オールインワンソリューション|シームレスな(?:体験|連携|ワークフロー)|シームレスに|比類のない|圧倒的なパフォーマンス|劇的に(?:変える|向上|改善)|新(?:しい)?時代を切り(?:拓|開)く|未来を切り(?:拓|開)く|可能性を最大限に引き出す|ポテンシャルを解き放つ|魔法のように|驚くほど簡単に/g,
    reason: "英語直訳調の AI 決まり文句が含まれており、実態のない誇張表現に見えます。",
    suggestion: "具体的な機能、数値、または使用シーンに言い換えてください。",
  },
  {
    id: "slop.ja.not_just_but",
    dimension: "slop",
    severity: "warn",
    locale: "ja",
    weight: 1.1,
    pattern: /だけでなく[、,][^。\n]{1,28}(?:も|さらに)/g,
    reason: "AI 生成文に多い対比構文（〜だけでなく、〜も）が冗長です。",
    suggestion: "最も伝えたい事実を1文で簡潔に述べてください。",
  },
  {
    id: "slop.ja.era_opener",
    dimension: "slop",
    severity: "warn",
    locale: "ja",
    weight: 1.4,
    pattern:
      /今日の急速に変化する|めまぐるしく変化する時代|現代の忙しい[^、。\n]{1,16}に|もう悩む必要はありません|[^、。\n]{1,14}にさようなら/g,
    reason: "AI テンプレートの導入句であり、読者の離脱を招きます。",
    suggestion: "具体的な課題や使用前後の違いから書き始めてください。",
  },
];

const EM_DASH_RE = /——|—/g;
const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const EXCLAMATION_RE = /[!！]/g;
const REPEATED_EXCLAMATION_RE = /[!！]{2,}/;
const BOLD_COLON_BULLET_RE = /(?:^|\n)\s*[-*•]\s+\*\*[^*\n]{2,40}[:：]\*\*/g;
const MARKDOWN_SYNTAX_RE = /\*\*[^*\n]{2,40}\*\*|(?:^|\n)#{1,4}\s+\S/;

function buildExcerptLocal(text: string, start: number, end: number): string {
  const from = Math.max(0, start - 28);
  const to = Math.min(text.length, end + 28);
  const snippet = text.slice(from, to).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "..." : ""}${snippet}${to < text.length ? "..." : ""}`;
}

function lineOf(lineStarts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((lineStarts[mid] ?? 0) <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(1, hi + 1);
}

export function evaluateSlopAndStructure(doc: NormalizedDocument): Finding[] {
  const findings: Finding[] = [];
  const text = doc.text;
  if (!text) return findings;
  const shouldMaskMd = doc.sourceKind === "markdown" && doc.channel !== "social" && doc.channel !== "ad";
  const proseText = shouldMaskMd ? maskMarkdownNonProse(text) : text;
  const scanText = foldFullWidthAscii(proseText);

  for (const rule of SLOP_RULES) {
    if (rule.locale !== "any" && rule.locale !== doc.locale) continue;
    if (rule.channels && !rule.channels.includes(doc.channel)) continue;

    const flags = rule.pattern.flags.includes("g") ? rule.pattern.flags : `${rule.pattern.flags}g`;
    const re = new RegExp(rule.pattern.source, flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(scanText)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      const matched = text.slice(start, end);
      if (rule.allow?.some((a) => a.test(scanText.slice(Math.max(0, start - 10), Math.min(scanText.length, end + 10))))) {
        if (matched.length === 0) re.lastIndex++;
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
      if (matched.length === 0) re.lastIndex++;
    }
  }

  // Structural tell 1: Em-dash spam (>= 3 prose em-dashes, excluding Markdown table empty-cell "| — |")
  const proseForDash = shouldMaskMd ? proseText.replace(/\|\s*(?:——|—)\s*(?=\|)/g, (m) => " ".repeat(m.length)) : proseText;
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

  // Structural tell 2: Emoji overload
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

  // Structural tell 3: Exclamation overload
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

  // Structural tell 4: Repeated "**Bold Label:** ..." LLM bullet formula
  const boldColonBullets = [...text.matchAll(BOLD_COLON_BULLET_RE)];
  if (boldColonBullets.length >= 3) {
    const first = boldColonBullets[0];
    let start = first?.index ?? 0;
    while (start < text.length && (text[start] === "\n" || text[start] === " ")) start += 1;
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

  // Structural tell 5: Raw Markdown leaked into social/ad copy
  if (doc.channel === "social" || doc.channel === "ad") {
    const mdHit = MARKDOWN_SYNTAX_RE.exec(text);
    if (mdHit) {
      let start = mdHit.index;
      while (start < text.length && text[start] === "\n") start += 1;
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
