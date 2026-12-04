import {
  foldFullWidthAscii,
  maskMarkdownNonProse,
  type Channel,
  type Finding,
  type Locale,
  type NormalizedDocument,
  type Severity,
} from "../domain/types.js";

export interface ComplianceRule {
  readonly id: string;
  readonly locale: Locale | "any";
  readonly severity: Severity;
  readonly basis: string;
  readonly channels?: readonly Channel[];
  readonly negationAware?: boolean;
  readonly patterns: readonly RegExp[];
  readonly allow?: readonly RegExp[];
  readonly reason: string;
  readonly suggestion: string;
}

const ZH_NON_NEGATION_IDIOMS_RE =
  /(?:不仅|不但|不止|不只|不光|不愧|不妨|不错|不用说|无添加|无香精|无酒精|无防腐|无刺激|无负担|告别|特别|分别|区别|非常|非凡|非同|不要错过|别错过)/g;
const EN_NON_NEGATION_IDIOMS_RE =
  /\b(?:no\s+matter|without\s+(?:lifting|waiting|hassle|effort|fail|compromise|coding|leaving|breaking)|not\s+(?:only|just)|no\s+longer|no\s+wonder)\b/gi;

const NEGATION_RE: Readonly<Record<Locale, RegExp>> = {
  zh: /(?:不(?:会|能|可|做|含|承诺|保证|宣称|根治|治疗|构成|属于|提供)?|非|无(?:法|需)?|没(?:有)?|勿|未|别|拒绝|禁止|避免|切勿|无需|不用)/,
  en: /\b(?:not|never|no|without|avoid|cannot|can't|won't|don't|doesn't|neither|nor)\b/i,
  ja: /(?:しない|ではない|ではなく|ありません|限りません|ません|禁止|避ける|不要|非対応|保証しません|できません)/,
};

export const COMPLIANCE_RULES: readonly ComplianceRule[] = [
  // ================= ZH (PRC Ad Law + Platform Rules) =================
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
      /(?:最多|最少)\s*(?:花|用|要|需|只|也就|不过|停留|等|耗时|支持|容纳|可)?[^，。？！\n]{0,6}[\d一二三四五六七八九十百千万]/,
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
      /评论区\s*(?:留|扣|回复|打)\s*[【\[]?[^\s，。！？]{1,8}[】\]]?[，,、]?\s*(?:我|就|即可|帮你|发你|送你|分享|给|私信)/g,
      /(?:点赞|收藏|关注|转发)[^\n。！？]{0,8}(?:私信|评论|留言|找|联系)?[^\n。！？]{0,4}(?:领取|获取|发你|送你|拿)/g,
      /互关|互赞|互粉|关必回|赞必回/g,
    ],
    allow: [/(?:收藏|点赞)[^\n。！？]{0,6}(?:免得|以免|以防|方便|以后|随时|下次)/],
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

  // ================= EN (FTC / Meta / Google Ads) =================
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

  // ================= JA (景品表示法 / 薬機法) =================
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

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
  const from = Math.max(0, start - 28);
  const to = Math.min(text.length, end + 28);
  const snippet = text.slice(from, to).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "..." : ""}${snippet}${to < text.length ? "..." : ""}`;
}

function extractCurrentClauseBefore(text: string, start: number, maxLen: number): string {
  const raw = text.slice(Math.max(0, start - maxLen), start);
  const breaks = [".", "!", "?", ";", ":", ",", "。", "！", "？", "；", "，", "、", "\n"];
  let cut = -1;
  for (const ch of breaks) {
    const idx = raw.lastIndexOf(ch);
    if (idx > cut) cut = idx;
  }
  return cut >= 0 ? raw.slice(cut + 1) : raw;
}

function hasNegationContext(text: string, start: number, end: number, locale: Locale): boolean {
  const re = NEGATION_RE[locale];
  const beforeLen = locale === "en" ? 36 : 8;
  let before = extractCurrentClauseBefore(text, start, beforeLen);
  if (locale === "zh") {
    before = before.replace(ZH_NON_NEGATION_IDIOMS_RE, "");
  } else if (locale === "en") {
    before = before.replace(EN_NON_NEGATION_IDIOMS_RE, "");
  }
  if (re.test(before)) return true;

  if (locale === "ja") {
    const rawAfter = text.slice(end, Math.min(text.length, end + 14));
    const afterStop = rawAfter.search(/[。！？、,\n]/);
    const after = afterStop >= 0 ? rawAfter.slice(0, afterStop) : rawAfter;
    if (re.test(after)) return true;
  }
  return false;
}

export function evaluateCompliance(
  doc: NormalizedDocument,
  forbidden: readonly string[] = []
): Finding[] {
  const findings: Finding[] = [];
  const text = doc.text;
  if (!text) return findings;
  const shouldMaskMd = doc.sourceKind === "markdown" && doc.channel !== "social" && doc.channel !== "ad";
  const scanText = foldFullWidthAscii(shouldMaskMd ? maskMarkdownNonProse(text) : text);

  for (const rule of COMPLIANCE_RULES) {
    if (rule.locale !== "any" && rule.locale !== doc.locale) continue;
    if (rule.channels && !rule.channels.includes(doc.channel)) continue;

    for (const pattern of rule.patterns) {
      const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
      const re = new RegExp(pattern.source, flags);
      let m: RegExpExecArray | null;
      while ((m = re.exec(scanText)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        const matched = text.slice(start, end);
        if (rule.negationAware && hasNegationContext(scanText, start, end, doc.locale)) {
          if (matched.length === 0) re.lastIndex++;
          continue;
        }
        if (
          rule.allow?.some((a) =>
            a.test(scanText.slice(Math.max(0, start - 14), Math.min(scanText.length, end + 18)))
          )
        ) {
          if (matched.length === 0) re.lastIndex++;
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
        if (matched.length === 0) re.lastIndex++;
      }
    }
  }

  for (const rawForbidden of forbidden) {
    const term = foldFullWidthAscii(rawForbidden.trim());
    if (!term) continue;
    const re = new RegExp(escapeRegExp(term), "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(scanText)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      const matched = text.slice(start, end);
      if (hasNegationContext(scanText, start, end, doc.locale)) {
        if (matched.length === 0) re.lastIndex++;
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
      if (matched.length === 0) re.lastIndex++;
    }
  }

  return findings;
}
