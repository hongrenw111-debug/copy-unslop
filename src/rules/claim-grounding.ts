import {
  buildSafeExcerpt,
  foldFullWidthAscii,
  maskMarkdownNonProse,
  type Finding,
  type Locale,
  type NormalizedDocument,
} from "../domain/types.js";

const CN_DIGIT_MAP: Readonly<Record<string, string>> = {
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

const ZH_NON_NEGATION_IDIOMS_RE =
  /(?:不仅|不但|不止|不只|不光|无添加|无香精|无酒精|无防腐|告别|特别|非常|不要错过|别错过)/g;
const EN_NON_NEGATION_IDIOMS_RE =
  /\b(?:no\s+matter|without\s+(?:lifting|waiting|hassle|effort|fail|compromise|coding)|not\s+(?:only|just))\b/gi;

const NEGATION_RE: Readonly<Record<Locale, RegExp>> = {
  zh: /(?:不(?:会|能|可|含|承诺|保证|宣称|根治|治疗)?|非|无(?:法|需)?|没(?:有)?|勿|未|别|拒绝|禁止|避免|切勿|无需)/,
  en: /\b(?:not|never|no|without|unverified|non)\b/i,
  ja: /(?:しない|ではない|ではなく|ありません|限りません|ません|未取得|非対応)/,
};

const SINGULAR_ZH_CLASSIFIERS = new Set(["张", "条", "瓶", "罐", "支", "粒", "片", "颗", "套", "款", "节"]);

interface ExtractedClaim {
  readonly raw: string;
  readonly canonical: string;
  readonly start: number;
  readonly end: number;
  readonly kind: "price" | "discount" | "percentage" | "multiplier" | "spec" | "scale";
  readonly highRiskWithoutFacts: boolean;
}

interface AuthorityPattern {
  readonly locale: Locale | "any";
  readonly pattern: RegExp;
  readonly keywords: readonly string[];
  readonly label: string;
}

// One dedicated rule per certification/endorsement so a real fact never authorizes a different badge
const AUTHORITY_PATTERNS: readonly AuthorityPattern[] = [
  // EN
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

  // ZH
  { locale: "zh", pattern: /临床(?:验证|实测|测试)/g, keywords: ["临床"], label: "临床实测宣称" },
  { locale: "zh", pattern: /三甲医院/g, keywords: ["三甲医院"], label: "医院背书" },
  { locale: "zh", pattern: /(?:皮肤科)?医生(?:推荐|强推|研制|联合研发)/g, keywords: ["医生"], label: "医生背书" },
  { locale: "zh", pattern: /FDA\s*认证/gi, keywords: ["fda"], label: "FDA 认证" },
  { locale: "zh", pattern: /欧盟认证/g, keywords: ["欧盟认证"], label: "欧盟认证" },
  { locale: "zh", pattern: /SGS\s*检测/gi, keywords: ["sgs"], label: "SGS 检测" },
  { locale: "zh", pattern: /国家专利|专利号/g, keywords: ["专利"], label: "国家专利宣称" },
  { locale: "zh", pattern: /质检报告/g, keywords: ["质检报告"], label: "质检报告宣称" },
  { locale: "zh", pattern: /日本\s*COSME\s*(?:大赏)?第一/gi, keywords: ["cosme"], label: "COSME 榜单宣称" },

  // JA
  { locale: "ja", pattern: /(?:皮膚科医|医師)(?:推奨|監修)/g, keywords: ["医師", "皮膚科医"], label: "医師推奨・監修表記" },
  { locale: "ja", pattern: /臨床試験済み/g, keywords: ["臨床試験"], label: "臨床試験表記" },
  { locale: "ja", pattern: /第三者機関(?:実証|認証)/g, keywords: ["第三者機関"], label: "第三者機関表記" },
  { locale: "ja", pattern: /厚生労働省認可/g, keywords: ["厚生労働省"], label: "厚生労働省認可表記" },
  { locale: "ja", pattern: /特許取得済み?/g, keywords: ["特許"], label: "特許取得表記" },
  { locale: "ja", pattern: /@?cosme\s*(?:第)?1位/gi, keywords: ["cosme"], label: "@cosme ランキング表記" },
];

function cleanNum(raw: string): string {
  const n = Number(raw.replace(/,/g, ""));
  return Number.isFinite(n) ? String(n) : raw.replace(/,/g, "");
}

function normalizeUnit(raw: string): string {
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
  if (lower === "day" || lower === "days" || lower === "天" || lower === "日" || lower === "日間") return "days";
  if (lower === "℃") return "c";
  return lower;
}

function canonicalZhDiscount(raw: string): string {
  const compact = raw.replace(/\s+/g, "");
  // 2-digit Arabic discount: 85折 -> 8.5折
  const twoDigitNum = compact.match(/^([1-9])([1-9])折$/);
  if (twoDigitNum) {
    return `disc:${twoDigitNum[1]}.${twoDigitNum[2]}`;
  }
  const decNum = compact.match(/^(\d(?:\.\d)?)折$/);
  if (decNum) {
    return `disc:${cleanNum(decNum[1] ?? "")}`;
  }
  // Chinese numeral 2-char: 八五折 -> 8.5
  const cnTwo = compact.match(/^([一二两三四五六七八九])([一二三四五六七八九])折$/);
  if (cnTwo) {
    return `disc:${CN_DIGIT_MAP[cnTwo[1]!] ?? cnTwo[1]}.${CN_DIGIT_MAP[cnTwo[2]!] ?? cnTwo[2]}`;
  }
  const cnOne = compact.match(/^([一二两三四五六七八九])(?:点([一二三四五六七八九]))?折$/);
  if (cnOne) {
    const a = CN_DIGIT_MAP[cnOne[1]!] ?? cnOne[1]!;
    const b = cnOne[2] ? `.${CN_DIGIT_MAP[cnOne[2]] ?? cnOne[2]}` : "";
    return `disc:${a}${b}`;
  }
  return `disc:${compact}`;
}

function canonicalScaleNumber(rawNum: string): string {
  const s = rawNum.replace(/[,+\s]/g, "").toLowerCase();
  const m = s.match(/^(\d+(?:\.\d+)?)(k|m|万|億)?$/);
  if (!m) return `scale:${s}`;
  let val = Number(m[1]);
  const mult = m[2];
  if (mult === "k") val *= 1_000;
  else if (mult === "m") val *= 1_000_000;
  else if (mult === "万") val *= 10_000;
  else if (mult === "億") val *= 100_000_000;
  return `scale:${val}`;
}

function resolvePriceCurrency(token: string, localeHint: Locale): string {
  const lower = token.toLowerCase();
  if (lower.includes("$") || lower.includes("usd")) return "usd";
  if (lower.includes("€") || lower.includes("eur")) return "eur";
  if (lower.includes("£") || lower.includes("gbp")) return "gbp";
  if (lower.includes("円") || lower.includes("jpy")) return "jpy";
  if (lower.includes("元") || lower.includes("块") || lower.includes("cny")) return "cny";
  if (lower.includes("¥") || lower.includes("￥")) return localeHint === "ja" ? "jpy" : "cny";
  return "price";
}

const NUM_SCAN_RE = /(?<![\d.])(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?/g;
const PCT_TAIL_RE = /\s*%/y;
const MULT_TAIL_RE = /(?:x\b|倍)/iy;
const PRICE_SUFFIX_TAIL_RE = /\s*(?:元|块钱|円|(?:usd|jpy|cny|eur|gbp)\b)/iy;
const SCALE_TAIL_RE =
  /(\s*(?:k|K|M|万|億)?\+?)\s*(?:[A-Za-z-]+\s+){0,2}(?:(?:teams?|companies|users?|customers?|brands?|developers?|organizations?)\b|用户|人(?:使用|选择|好评)?|社|名)/y;
const SPEC_TAIL_RE =
  /(?:\s*|-)(?:(ml|mL|mg|kg|g|Hz|kHz|mAh|ms|MB\/s|GB\/s|MB|GB|TB|W|mm|cm|nm|dB|hours?|hrs?|h|minutes?|mins?|min|seconds?|secs?|sec|s|days?|day)\b|(℃|小时|分钟|天|周|个月|年|時間|日間|分|秒|粒|条|片|颗|张|支(?!持|付|配|架|撑|柱|离|线|出|援|招)|瓶|罐|套|款|节))/y;

function extractNumericClaims(rawText: string, locale: Locale): ExtractedClaim[] {
  const text = foldFullWidthAscii(rawText);
  const claims: ExtractedClaim[] = [];
  let m: RegExpExecArray | null;

  // 1-2 & 3b & 5 & 6: Single-pass O(N) number scan with strict 3-digit comma grouping
  // prevents "$19.99,50%" / "Step 1,50%" / "1.5,20ms" fusion and quadratic backtracking.
  NUM_SCAN_RE.lastIndex = 0;
  while ((m = NUM_SCAN_RE.exec(text)) !== null) {
    const rawNum = m[0];
    const start = m.index;
    const end = start + rawNum.length;
    const prevCh = start > 0 ? text[start - 1]! : "";
    const hasIdentPrev = /[A-Za-z0-9.]/.test(prevCh);

    // 1. Percentages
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

    // 3b. Suffix Prices (159元, 8,900円, 19 USD)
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
      // 2. Multipliers (3x, 10x, 3倍) — avoid spaced dimension "1920 x 1080" or "2 x USB-C"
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

      // 5. Large customer/user scale claims (50,000+ engineering teams, 500 users, 10万+用户)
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

      // 6. Technical & duration spec units with hyphenated compound support (30-day, 24-hour)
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

  // 3a. Prefix & cue Prices with distinct currency identity
  const pricePatterns = [
    /(?:\$|¥|￥|€|£)\s*(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?/g,
    /(?:仅需?|只要|到手|售价|定价|券后|立减|直降|满)\s*(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?\s*块(?![状头地石肉糖砖饼布板])/g,
  ];
  for (const re of pricePatterns) {
    while ((m = re.exec(text)) !== null) {
      const n = m[0].match(/(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?/);
      if (!n) continue;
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

  // 4. ZH Discounts: 5折, 7.5折, 85折, 八折, 八五折 (exclude physical folding nouns like 三折屏/三折伞/头梁一折)
  const zhDiscountRe =
    /(?<![一二两三四五六七八九十\d])(?:\d(?:\.\d)?|[1-9][1-9]|[二两三四五六七八九](?:点?[一二三四五六七八九])?)\s*折(?!叠|射|光|痕|旧|算|扣|磨|腾|断|服|柳|耳|屏|伞|门|页|窗|椅|床|机|扇|尺|梯|式)/g;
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

  const zhOneDiscountRe =
    /(?:(?:打|低至|享|全场|限时|立享|优惠)\s*(一\s*折)|(?<![一二两三四五六七八九十\d])(一\s*折)\s*(?:起|封顶|优惠|购|抢|清仓))/g;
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

  // 7. SPF / PA sunscreen ratings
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

/**
 * Extract exact canonical tokens from approved facts whitelist.
 * Using exact token membership (never substring `.includes()`) prevents
 * "$199" from grounding "$19" or "120 hours" from grounding "20 hours".
 */
function buildFactTokenSet(facts: readonly string[], locale: Locale): Set<string> {
  const combined = facts.join("\n");
  const folded = foldFullWidthAscii(combined);
  const tokens = new Set<string>();

  for (const item of extractNumericClaims(combined, locale)) {
    tokens.add(item.canonical);
  }

  // Expand explicit numeric ranges like "40ms to 120ms", "6-8 hours", "2-3滴"
  const rangeRe =
    /(?<![\d.])((?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?)\s*(?:[-~—–至]|to)\s*((?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?)\s*(?:(ml|mL|mg|kg|g|Hz|kHz|mAh|ms|MB|GB|TB|W|mm|cm|nm|dB|hours?|hrs?|h|minutes?|mins?|seconds?|secs?|s|days?|x)\b|(%|℃|小时|分钟|秒|天|時間|分|日間|倍))/gi;
  let m: RegExpExecArray | null;
  while ((m = rangeRe.exec(folded)) !== null) {
    const n1 = cleanNum(m[1] ?? "");
    const n2 = cleanNum(m[2] ?? "");
    const rawUnit = m[3] ?? m[4] ?? "";
    if (rawUnit === "%") {
      tokens.add(`pct:${n1}`);
      tokens.add(`pct:${n2}`);
    } else if (rawUnit.toLowerCase() === "x" || rawUnit === "倍") {
      tokens.add(`mult:${n1}`);
      tokens.add(`mult:${n2}`);
    } else {
      const u = normalizeUnit(rawUnit);
      tokens.add(`spec:${n1}${u}`);
      tokens.add(`spec:${n2}${u}`);
    }
  }

  // Also expand "40ms to 120ms" where both endpoints already carry the unit (handled by extractNumericClaims above)
  return tokens;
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

function buildExcerptLocal(text: string, start: number, end: number): string {
  return buildSafeExcerpt(text, start, end, 28);
}

const CLAUSE_BREAKS = [".", "!", "?", ";", ":", ",", "|", "—", "–", "。", "！", "？", "；", "：", "，", "、", "\n"];

const STRICT_DISCLAIMER_RE: Readonly<Record<Locale, RegExp>> = {
  en: /\b(?:not|never|cannot|can't|does\s+not|doesn't|do\s+not|don't|won't|will\s+not|no)\s+(?:guarantee(?:s|d|ing)?|promise(?:s|d|ing)?|claim(?:s|ed|ing)?|ensure(?:s|d|ing)?|assure(?:s|d|ing)?)\b/i,
  zh: /(?:不|不能|无法|不会|未|绝不|决不|并不)(?:保证|承诺|宣称|确保|担保)/,
  ja: /(?:保証|約束)(?:しません|しない|いたしません|できません)|とは限りません/,
};

const DISCOUNT_TAIL_RE = /^\s*(?:off\b|discount\b|オフ|割引|引)/i;

function extractClauseBefore(text: string, start: number, maxLen: number): string {
  const rawBefore = text.slice(Math.max(0, start - maxLen), start);
  let cut = -1;
  for (const ch of CLAUSE_BREAKS) {
    const idx = rawBefore.lastIndexOf(ch);
    if (idx > cut) cut = idx;
  }
  return cut >= 0 ? rawBefore.slice(cut + 1) : rawBefore;
}

function extractClauseAfter(text: string, end: number, maxLen: number): string {
  const rawAfter = text.slice(end, Math.min(text.length, end + maxLen));
  let stop = -1;
  for (const ch of CLAUSE_BREAKS) {
    const idx = rawAfter.indexOf(ch);
    if (idx >= 0 && (stop === -1 || idx < stop)) stop = idx;
  }
  return stop >= 0 ? rawAfter.slice(0, stop) : rawAfter;
}

function hasClaimNegation(text: string, start: number, end: number, locale: Locale): boolean {
  const re = NEGATION_RE[locale];
  const maxLen = locale === "en" ? 28 : 8;
  let before = extractClauseBefore(text, start, maxLen);
  if (locale === "zh") before = before.replace(ZH_NON_NEGATION_IDIOMS_RE, "");
  else if (locale === "en") before = before.replace(EN_NON_NEGATION_IDIOMS_RE, "");
  if (re.test(before)) return true;

  if (locale === "ja") {
    const after = extractClauseAfter(text, end, 14);
    if (re.test(after)) return true;
  }
  return false;
}

function isDisclaimerNegatedNumber(text: string, item: ExtractedClaim, locale: Locale): boolean {
  if (item.kind !== "percentage") return false;
  const after = extractClauseAfter(text, item.end, 16);
  if (DISCOUNT_TAIL_RE.test(after)) return false;

  const re = STRICT_DISCLAIMER_RE[locale];
  const before = extractClauseBefore(text, item.start, locale === "en" ? 28 : 10);
  if (re.test(before)) return true;
  if (locale === "ja" && re.test(after)) return true;
  return false;
}

export interface ClaimGroundingOutput {
  readonly extractedClaimsCount: number;
  readonly findings: readonly Finding[];
}

export function evaluateClaimGrounding(
  doc: NormalizedDocument,
  facts: readonly string[] = []
): ClaimGroundingOutput {
  const text = doc.text;
  if (!text) return { extractedClaimsCount: 0, findings: [] };

  const cleanFacts = facts.map((f) => f.trim()).filter(Boolean);
  const hasFacts = cleanFacts.length > 0;
  const factTokens = hasFacts ? buildFactTokenSet(cleanFacts, doc.locale) : new Set<string>();
  const factsLower = foldFullWidthAscii(cleanFacts.join("\n")).toLowerCase();
  const shouldMaskMd = doc.sourceKind === "markdown" && doc.channel !== "social" && doc.channel !== "ad";
  const proseText = shouldMaskMd ? maskMarkdownNonProse(text) : text;
  const scanText = foldFullWidthAscii(proseText);

  const numericClaims = extractNumericClaims(proseText, doc.locale);
  const findings: Finding[] = [];
  const seen = new Set<string>();

  for (const item of numericClaims) {
    if (hasFacts) {
      if (factTokens.has(item.canonical)) continue;
      if (isDisclaimerNegatedNumber(scanText, item, doc.locale)) continue;
      const key = `num::${item.start}::${item.canonical}`;
      if (seen.has(key)) continue;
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
    } else if (item.highRiskWithoutFacts) {
      if (hasClaimNegation(scanText, item.start, item.end, doc.locale)) continue;
      const key = `unv::${item.start}::${item.canonical}`;
      if (seen.has(key)) continue;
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
    if (auth.locale !== "any" && auth.locale !== doc.locale) continue;
    const flags = auth.pattern.flags.includes("g") ? auth.pattern.flags : `${auth.pattern.flags}g`;
    const re = new RegExp(auth.pattern.source, flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(scanText)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      const matched = text.slice(start, end);
      if (hasClaimNegation(scanText, start, end, doc.locale)) {
        if (matched.length === 0) re.lastIndex++;
        continue;
      }
      if (hasFacts) {
        const supported = auth.keywords.some((kw) => factsLower.includes(kw));
        if (supported) {
          if (matched.length === 0) re.lastIndex++;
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
      } else {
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
      if (matched.length === 0) re.lastIndex++;
    }
  }

  return {
    extractedClaimsCount: numericClaims.length,
    findings,
  };
}
