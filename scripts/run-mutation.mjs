import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import ts from "typescript";

const ROOT = process.cwd();
const EQUIV_PATH = path.join(ROOT, "scripts", "mutation-equiv.json");

const MUTANTS = [
  // ==================== 1. src/ingest/normalize.ts (14) ====================
  {
    id: "norm-01-fm-heading",
    file: "src/ingest/normalize.ts",
    find: "if (MD_HEADING_LINE_RE.test(line)) return null;",
    replace: "if (false && MD_HEADING_LINE_RE.test(line)) return null;",
    desc: "YAML frontmatter rejects Markdown heading lines",
  },
  {
    id: "norm-02-fm-require-key",
    file: "src/ingest/normalize.ts",
    find: "return hasYamlKey ? nonEmpty[0] : null;",
    replace: "return nonEmpty[0];",
    desc: "YAML frontmatter requires at least one key:value line",
  },
  {
    id: "norm-03-dec-entity-zero",
    file: "src/ingest/normalize.ts",
    find: "return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : \"\";",
    replace: "return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : \"\";",
    occurrence: 1,
    desc: "Decimal HTML entity rejects &#0; NUL codepoint",
  },
  {
    id: "norm-04-hex-entity-astral",
    file: "src/ingest/normalize.ts",
    find: "return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : \"\";",
    replace: "return Number.isFinite(code) && code > 0 && code <= 0xffff ? String.fromCodePoint(code) : \"\";",
    occurrence: 2,
    desc: "Hex HTML entity supports astral plane up to 0x10ffff",
  },
  {
    id: "norm-05-comment-start-offset",
    file: "src/ingest/normalize.ts",
    find: "const end = raw.indexOf(\"-->\", lt + 4);",
    replace: "const end = raw.indexOf(\"-->\", lt + 3);",
    desc: "HTML comment close search skips <!-- prefix (rejects <!--->)",
  },
  {
    id: "norm-06-blank-streak",
    file: "src/ingest/normalize.ts",
    find: "if (blankStreak <= 1 && compact.length > 0) {",
    replace: "if (blankStreak <= 2 && compact.length > 0) {",
    desc: "HTML compaction collapses >=2 blank lines to 1",
  },
  {
    id: "norm-07-doc-prefix-html",
    file: "src/ingest/normalize.ts",
    find: "if (HTML_DOC_PREFIX_RE.test(cleaned)) return \"html\";",
    replace: "if (false && HTML_DOC_PREFIX_RE.test(cleaned)) return \"html\";",
    desc: "detectSourceKind recognizes <!doctype/<html> prefix",
  },
  {
    id: "norm-08-block-tag-count",
    file: "src/ingest/normalize.ts",
    find: "if (blockTagMatches.length >= 2 && !hasMdHeadingOrList) return \"html\";",
    replace: "if (blockTagMatches.length >= 3 && !hasMdHeadingOrList) return \"html\";",
    desc: "detectSourceKind treats >=2 block tags as html",
  },
  {
    id: "norm-09-leading-block-tag",
    file: "src/ingest/normalize.ts",
    find: "if (blockTagMatches.length >= 1 && !hasMdHeadingOrList && /^\\s*</.test(cleaned)) return \"html\";",
    replace: "if (blockTagMatches.length >= 2 && !hasMdHeadingOrList && /^\\s*</.test(cleaned)) return \"html\";",
    desc: "detectSourceKind treats leading single block tag as html",
  },
  {
    id: "norm-10-ja-kana-ratio",
    file: "src/ingest/normalize.ts",
    find: "if (kanaCount >= 2 && cjkTotal > 0 && kanaCount / cjkTotal >= 0.15 && cjkTotal >= latinCount * 0.12) {",
    replace: "if (kanaCount >= 2 && cjkTotal > 0 && kanaCount / cjkTotal >= 0.5 && cjkTotal >= latinCount * 0.12) {",
    desc: "detectLocale JA kana ratio boundary 0.15",
  },
  {
    id: "norm-11-ja-latin-guard",
    file: "src/ingest/normalize.ts",
    find: "if (kanaCount >= 2 && cjkTotal > 0 && kanaCount / cjkTotal >= 0.15 && cjkTotal >= latinCount * 0.12) {",
    replace: "if (kanaCount >= 2 && cjkTotal > 0 && kanaCount / cjkTotal >= 0.15) {",
    desc: "detectLocale prevents short JA quote from hijacking EN doc",
  },
  {
    id: "norm-12-zh-han-min",
    file: "src/ingest/normalize.ts",
    find: "if (hanCount >= 2 && (hanCount >= latinCount * 0.15 || latinCount === 0)) {",
    replace: "if (hanCount >= 5 && (hanCount >= latinCount * 0.15 || latinCount === 0)) {",
    desc: "detectLocale detects short >=2 Han-char ZH copy",
  },
  {
    id: "norm-13-strip-bom",
    file: "src/ingest/normalize.ts",
    find: "const raw = input.text.replace(/^\\uFEFF/, \"\").replace(/\\r\\n?/g, \"\\n\");",
    replace: "const raw = input.text.replace(/\\r\\n?/g, \"\\n\");",
    desc: "normalizeInput strips leading UTF-8 BOM",
  },
  {
    id: "norm-14-fm-line-offset",
    file: "src/ingest/normalize.ts",
    find: "sourceLineOffset += (fm.match(/\\n/g) ?? []).length;",
    replace: "sourceLineOffset += 0;",
    desc: "normalizeInput tracks YAML frontmatter line offset for SARIF",
  },
  {
    id: "norm-15-pure-kana-ja",
    file: "src/ingest/normalize.ts",
    find: "if (kanaCount >= 3 && hanCount === 0 && kanaCount >= latinCount * 0.12) {",
    replace: "if (kanaCount >= 5 && hanCount === 0 && kanaCount >= latinCount * 0.12) {",
    desc: "detectLocale catches short 3-4 pure-kana JA copy",
  },
  {
    id: "norm-16-lead-col-after-nl",
    file: "src/ingest/normalize.ts",
    find: "firstLineColOffset = lead.length - lastNl - 1;",
    replace: "firstLineColOffset = lead.length - lastNl;",
    desc: "normalizeInput computes exact firstLineColOffset after leading newline+spaces",
  },

  // ==================== 2. src/rules/slop-rules.ts (12) ====================
  {
    id: "slop-01-social-no-md-mask",
    file: "src/rules/slop-rules.ts",
    find: "const shouldMaskMd = doc.sourceKind === \"markdown\" && doc.channel !== \"social\" && doc.channel !== \"ad\";",
    replace: "const shouldMaskMd = doc.sourceKind === \"markdown\";",
    desc: "social/ad channels do not mask Markdown non-prose",
  },
  {
    id: "slop-02-locale-filter",
    file: "src/rules/slop-rules.ts",
    find: "if (rule.locale !== \"any\" && rule.locale !== doc.locale) continue;",
    replace: "if (false && rule.locale !== \"any\" && rule.locale !== doc.locale) continue;",
    desc: "slop rules filter strictly by document locale",
  },
  {
    id: "slop-03-emdash-min-up",
    file: "src/rules/slop-rules.ts",
    find: "if (emDashes.length >= 3) {",
    replace: "if (emDashes.length >= 4) {",
    desc: "em-dash overload triggers at >= 3 dashes",
  },
  {
    id: "slop-04-emdash-min-down",
    file: "src/rules/slop-rules.ts",
    find: "if (emDashes.length >= 3) {",
    replace: "if (emDashes.length >= 2) {",
    desc: "em-dash overload allows up to 2 dashes",
  },
  {
    id: "slop-05-table-pipe-dash",
    file: "src/rules/slop-rules.ts",
    find: "const proseForDash = shouldMaskMd\n    ? proseText.replace(/\\|[ \\t]*(?:——|—)[ \\t]*(?=\\|)/g, (m) => \" \".repeat(m.length))\n    : proseText;",
    replace: "const proseForDash = proseText;",
    desc: "Markdown table empty-cell | — | excluded from em-dash count",
  },
  {
    id: "slop-06-emoji-overload",
    file: "src/rules/slop-rules.ts",
    find: "if (emojis.length >= 8 || (emojis.length >= 4 && emojiDensity > 2.4)) {",
    replace: "if (emojis.length >= 12) {",
    desc: "emoji overload checks count >= 8 or density > 2.4",
  },
  {
    id: "slop-07-repeated-bang",
    file: "src/rules/slop-rules.ts",
    find: "const REPEATED_EXCLAMATION_RE = /[!！]{2,}/;",
    replace: "const REPEATED_EXCLAMATION_RE = /[!！]{3,}/;",
    desc: "repeated exclamation triggers on >= 2 bangs (!!)",
  },
  {
    id: "slop-08-bang-density",
    file: "src/rules/slop-rules.ts",
    find: "if (repeatedBang || (exclamations.length >= 4 && bangDensity >= 45)) {",
    replace: "if (repeatedBang || (exclamations.length >= 6 && bangDensity >= 45)) {",
    desc: "single-exclamation overload triggers at >= 4 bangs & >=45% density",
  },
  {
    id: "slop-09-bold-colon-count",
    file: "src/rules/slop-rules.ts",
    find: "if (boldColonBullets.length >= 3) {",
    replace: "if (boldColonBullets.length >= 4) {",
    desc: "bold-colon listicle triggers at >= 3 bullets",
  },
  {
    id: "slop-10-md-leak-ad-channel",
    file: "src/rules/slop-rules.ts",
    find: "if (doc.channel === \"social\" || doc.channel === \"ad\") {",
    replace: "if (doc.channel === \"social\") {",
    desc: "ad channel also checks leaked raw Markdown",
  },
  {
    id: "slop-11-md-leak-landing-skip",
    file: "src/rules/slop-rules.ts",
    find: "if (doc.channel === \"social\" || doc.channel === \"ad\") {",
    replace: "if (true) {",
    desc: "landing/launch channels allow Markdown without markdown_leak",
  },
  {
    id: "slop-12-emdash-weight-cap",
    file: "src/rules/slop-rules.ts",
    find: "weight: Math.min(2.4, 0.5 * emDashes.length),",
    replace: "weight: 0.5 * emDashes.length,",
    desc: "em-dash overload caps weight at 2.4",
  },
  {
    id: "slop-13-emoji-density-threshold",
    file: "src/rules/slop-rules.ts",
    find: "if (emojis.length >= 8 || (emojis.length >= 4 && emojiDensity > 2.4)) {",
    replace: "if (emojis.length >= 8 || (emojis.length >= 4 && emojiDensity > 5.0)) {",
    desc: "emoji density gate triggers between 2.4 and 5.0 per 100 chars",
  },
  {
    id: "slop-14-bang-density-threshold",
    file: "src/rules/slop-rules.ts",
    find: "if (repeatedBang || (exclamations.length >= 4 && bangDensity >= 45)) {",
    replace: "if (repeatedBang || (exclamations.length >= 4 && bangDensity >= 80)) {",
    desc: "bang density gate triggers >= 45% of sentences",
  },

  // ==================== 3. src/rules/compliance-rules.ts (14) ====================
  {
    id: "comp-01-zh-idiom-strip",
    file: "src/rules/compliance-rules.ts",
    find: "before = before.replace(ZH_NON_NEGATION_IDIOMS_RE, \"\");",
    replace: "before = before;",
    desc: "strips ZH positive idioms (不仅/无添加/告别) before negation check",
  },
  {
    id: "comp-02-en-idiom-strip",
    file: "src/rules/compliance-rules.ts",
    find: "before = before.replace(EN_NON_NEGATION_IDIOMS_RE, \"\");",
    replace: "before = before;",
    desc: "strips EN positive idioms (without hassle/not only) before negation check",
  },
  {
    id: "comp-03-clause-comma-break",
    file: "src/rules/compliance-rules.ts",
    find: "const breaks = [\".\", \"!\", \"?\", \";\", \":\", \",\", \"。\", \"！\", \"？\", \"；\", \"，\", \"、\", \"\\n\"];",
    replace: "const breaks = [\".\", \"!\", \"?\", \";\", \":\", \"。\", \"！\", \"？\", \"；\", \"、\", \"\\n\"];",
    desc: "comma breaks negation scope across subclauses",
  },
  {
    id: "comp-04-clause-period-break",
    file: "src/rules/compliance-rules.ts",
    find: "const breaks = [\".\", \"!\", \"?\", \";\", \":\", \",\", \"。\", \"！\", \"？\", \"；\", \"，\", \"、\", \"\\n\"];",
    replace: "const breaks = [\"!\", \"?\", \";\", \":\", \",\", \"！\", \"？\", \"；\", \"，\", \"、\", \"\\n\"];",
    desc: "period breaks negation scope across sentences",
  },
  {
    id: "comp-05-ja-post-negation",
    file: "src/rules/compliance-rules.ts",
    find: "if (locale === \"ja\") {",
    replace: "if (false && locale === \"ja\") {",
    desc: "JA post-negation window detects とは限りません/保証しません",
  },
  {
    id: "comp-06-en-negation-window",
    file: "src/rules/compliance-rules.ts",
    find: "const beforeLen = locale === \"en\" ? 36 : 8;",
    replace: "const beforeLen = locale === \"en\" ? 4 : 8;",
    desc: "EN negation lookback window covers 36 chars",
  },
  {
    id: "comp-07-channel-filter",
    file: "src/rules/compliance-rules.ts",
    find: "if (rule.channels && !rule.channels.includes(doc.channel)) continue;",
    replace: "if (false && rule.channels && !rule.channels.includes(doc.channel)) continue;",
    desc: "channel-scoped rules only run on matching channels",
  },
  {
    id: "comp-08-negation-aware",
    file: "src/rules/compliance-rules.ts",
    find: "if (rule.negationAware && hasNegationContext(scanText, start, end, doc.locale)) {",
    replace: "if (false && rule.negationAware && hasNegationContext(scanText, start, end, doc.locale)) {",
    desc: "negationAware rules honor genuine disclaimers",
  },
  {
    id: "comp-09-allow-window",
    file: "src/rules/compliance-rules.ts",
    find: "        if (\n          rule.allow?.some((a) =>\n            a.test(scanText.slice(Math.max(0, start - 14), Math.min(scanText.length, end + 18)))\n          )\n        ) {",
    replace: "        if (false) {",
    desc: "allow patterns exclude ordinal/survey citations",
  },
  {
    id: "comp-10-zh-abs-severity",
    file: "src/rules/compliance-rules.ts",
    find: "id: \"compliance.zh.ad_law_absolute_hard\",\n    locale: \"zh\",\n    severity: \"block\",",
    replace: "id: \"compliance.zh.ad_law_absolute_hard\",\n    locale: \"zh\",\n    severity: \"warn\",",
    desc: "ZH Ad Law Art. 9 hard absolutes emit block",
  },
  {
    id: "comp-11-en-ftc-severity",
    file: "src/rules/compliance-rules.ts",
    find: "id: \"compliance.en.ftc_guarantee\",\n    locale: \"en\",\n    severity: \"block\",",
    replace: "id: \"compliance.en.ftc_guarantee\",\n    locale: \"en\",\n    severity: \"warn\",",
    desc: "EN FTC guarantee emits block",
  },
  {
    id: "comp-12-ja-no1-severity",
    file: "src/rules/compliance-rules.ts",
    find: "id: \"compliance.ja.keihin_no1\",\n    locale: \"ja\",\n    severity: \"block\",",
    replace: "id: \"compliance.ja.keihin_no1\",\n    locale: \"ja\",\n    severity: \"warn\",",
    desc: "JA Keihin No.1 emits block",
  },
  {
    id: "comp-13-ja-yakkiho-severity",
    file: "src/rules/compliance-rules.ts",
    find: "id: \"compliance.ja.yakkiho_medical\",\n    locale: \"ja\",\n    severity: \"block\",",
    replace: "id: \"compliance.ja.yakkiho_medical\",\n    locale: \"ja\",\n    severity: \"warn\",",
    desc: "JA Yakkiho medical cure emits block",
  },
  {
    id: "comp-14-forbidden-negation",
    file: "src/rules/compliance-rules.ts",
    find: "if (hasNegationContext(scanText, start, end, doc.locale)) {",
    replace: "if (false && hasNegationContext(scanText, start, end, doc.locale)) {",
    desc: "custom forbidden honors negation context",
  },
  {
    id: "comp-15-traffic-ad-channel",
    file: "src/rules/compliance-rules.ts",
    find: "id: \"compliance.zh.traffic_diversion\",\n    locale: \"zh\",\n    severity: \"block\",\n    basis: \"小红书/抖音《社区规范》站外导流治理规则\",\n    channels: [\"social\", \"ad\"],",
    replace: "id: \"compliance.zh.traffic_diversion\",\n    locale: \"zh\",\n    severity: \"block\",\n    basis: \"小红书/抖音《社区规范》站外导流治理规则\",\n    channels: [\"social\"],",
    desc: "ZH traffic diversion blocks on ad channel as well as social",
  },
  {
    id: "comp-16-en-medical-block",
    file: "src/rules/compliance-rules.ts",
    find: "id: \"compliance.en.medical_cure\",\n    locale: \"en\",\n    severity: \"block\",",
    replace: "id: \"compliance.en.medical_cure\",\n    locale: \"en\",\n    severity: \"warn\",",
    desc: "EN medical cure claims emit block",
  },

  // ==================== 4. src/rules/claim-grounding.ts (22) ====================
  {
    id: "claim-01-currency-usd",
    file: "src/rules/claim-grounding.ts",
    find: "if (lower.includes(\"$\") || lower.includes(\"usd\")) return \"usd\";",
    replace: "if (lower.includes(\"$\") || lower.includes(\"usd\")) return \"price\";",
    desc: "USD currency isolated from generic price",
  },
  {
    id: "claim-02-currency-eur",
    file: "src/rules/claim-grounding.ts",
    find: "if (lower.includes(\"€\") || lower.includes(\"eur\")) return \"eur\";",
    replace: "if (lower.includes(\"€\") || lower.includes(\"eur\")) return \"usd\";",
    desc: "EUR isolated from USD ($19 cannot ground €19)",
  },
  {
    id: "claim-03-currency-gbp",
    file: "src/rules/claim-grounding.ts",
    find: "if (lower.includes(\"£\") || lower.includes(\"gbp\")) return \"gbp\";",
    replace: "if (lower.includes(\"£\") || lower.includes(\"gbp\")) return \"usd\";",
    desc: "GBP isolated from USD ($19 cannot ground £19)",
  },
  {
    id: "claim-04-currency-jpy",
    file: "src/rules/claim-grounding.ts",
    find: "if (lower.includes(\"円\") || lower.includes(\"jpy\")) return \"jpy\";",
    replace: "if (lower.includes(\"円\") || lower.includes(\"jpy\")) return \"cny\";",
    desc: "JPY isolated from CNY (円 vs 元)",
  },
  {
    id: "claim-05-currency-yen-locale",
    file: "src/rules/claim-grounding.ts",
    find: "if (lower.includes(\"¥\") || lower.includes(\"￥\")) return localeHint === \"ja\" ? \"jpy\" : \"cny\";",
    replace: "if (lower.includes(\"¥\") || lower.includes(\"￥\")) return \"cny\";",
    desc: "¥ disambiguates jpy vs cny using localeHint",
  },
  {
    id: "claim-06-zh-2digit-disc",
    file: "src/rules/claim-grounding.ts",
    find: "if (twoDigitNum) {\n    return `disc:${twoDigitNum[1]}.${twoDigitNum[2]}`;\n  }",
    replace: "if (false && twoDigitNum) {\n    return `disc:${twoDigitNum[1]}.${twoDigitNum[2]}`;\n  }",
    desc: "2-digit Arabic discount 85折 canonicalizes to 8.5",
  },
  {
    id: "claim-07-zh-cn2-disc",
    file: "src/rules/claim-grounding.ts",
    find: "if (cnTwo) {\n    return `disc:${CN_DIGIT_MAP[cnTwo[1]!] ?? cnTwo[1]}.${CN_DIGIT_MAP[cnTwo[2]!] ?? cnTwo[2]}`;\n  }",
    replace: "if (false && cnTwo) {\n    return `disc:${CN_DIGIT_MAP[cnTwo[1]!] ?? cnTwo[1]}.${CN_DIGIT_MAP[cnTwo[2]!] ?? cnTwo[2]}`;\n  }",
    desc: "2-char Chinese numeral discount 八五折 canonicalizes to 8.5",
  },
  {
    id: "claim-08-scale-k",
    file: "src/rules/claim-grounding.ts",
    find: "if (mult === \"k\") val *= 1_000;",
    replace: "if (mult === \"k\") val *= 100;",
    desc: "scale k suffix multiplies by 1000",
  },
  {
    id: "claim-09-scale-wan",
    file: "src/rules/claim-grounding.ts",
    find: "else if (mult === \"万\") val *= 10_000;",
    replace: "else if (mult === \"万\") val *= 1_000;",
    desc: "scale 万 suffix multiplies by 10000",
  },
  {
    id: "claim-10-mult-1x",
    file: "src/rules/claim-grounding.ts",
    find: "if (num !== \"1\") {",
    replace: "if (true) {",
    desc: "ignores trivial 1x multiplier",
  },
  {
    id: "claim-11-scale-min-digits",
    file: "src/rules/claim-grounding.ts",
    find: "if (hasBigUnit || digitsOnly >= 100) {",
    replace: "if (hasBigUnit || digitsOnly >= 10) {",
    desc: "small user counts < 100 without k/M/万 are not scale claims",
  },
  {
    id: "claim-12-year-skip",
    file: "src/rules/claim-grounding.ts",
    find: "const skipYear = rawUnit === \"年\" && /^(?:19|20)\\d{2}$/.test(rawNum);",
    replace: "const skipYear = false;",
    desc: "calendar years 19xx/20xx年 are excluded from duration specs",
  },
  {
    id: "claim-13-ordinal-di-skip",
    file: "src/rules/claim-grounding.ts",
    find: "const skipOrdinal = start > 0 && text[start - 1] === \"第\";",
    replace: "const skipOrdinal = false;",
    desc: "ordinal 第N天/第N步 excluded from duration specs",
  },
  {
    id: "claim-14-singular-zh-clf",
    file: "src/rules/claim-grounding.ts",
    find: "const skipSingularClf = rawNum === \"1\" && SINGULAR_ZH_CLASSIFIERS.has(rawUnit);",
    replace: "const skipSingularClf = false;",
    desc: "singular ZH classifier 1支/1张 excluded",
  },
  {
    id: "claim-15-zh-fen-skip",
    file: "src/rules/claim-grounding.ts",
    find: "const skipZhFen = rawUnit === \"分\" && locale === \"zh\";",
    replace: "const skipZhFen = false;",
    desc: "standalone 分 in ZH is not treated as minutes",
  },
  {
    id: "claim-16-range-upper-endpoint",
    file: "src/rules/claim-grounding.ts",
    find: "tokens.add(`spec:${n2}${u}`);",
    replace: "tokens.add(`spec:${n1}${u}`);",
    desc: "range expansion grounds upper endpoint n2",
  },
  {
    id: "claim-17-disclaimer-pct-only",
    file: "src/rules/claim-grounding.ts",
    find: "if (item.kind !== \"percentage\") return false;",
    replace: "if (false) return false;",
    desc: "disclaimer bypass only applies to percentage claims",
  },
  {
    id: "claim-18-disclaimer-no-discount",
    file: "src/rules/claim-grounding.ts",
    find: "if (DISCOUNT_TAIL_RE.test(after)) return false;",
    replace: "if (false && DISCOUNT_TAIL_RE.test(after)) return false;",
    desc: "50% off discount cannot use disclaimer negation",
  },
  {
    id: "claim-19-disclaimer-ja-post",
    file: "src/rules/claim-grounding.ts",
    find: "if (locale === \"ja\" && re.test(after)) return true;",
    replace: "if (false && locale === \"ja\" && re.test(after)) return true;",
    desc: "JA post-disclaimer 保証しません grounds percentage disclaimer",
  },
  {
    id: "claim-20-facts-ground-match",
    file: "src/rules/claim-grounding.ts",
    find: "if (factTokens.has(item.canonical)) continue;",
    replace: "if (false) continue;",
    desc: "grounded numeric claim in factTokens passes",
  },
  {
    id: "claim-21-facts-disclaimer-pass",
    file: "src/rules/claim-grounding.ts",
    find: "if (isDisclaimerNegatedNumber(scanText, item, doc.locale)) continue;",
    replace: "if (false) continue;",
    desc: "legitimate percentage disclaimer passes under --facts",
  },
  {
    id: "claim-22-auth-grounding",
    file: "src/rules/claim-grounding.ts",
    find: "const supported = auth.keywords.some((kw) => factsLower.includes(kw));",
    replace: "const supported = true;",
    desc: "ungrounded authority endorsements are blocked under --facts",
  },
  {
    id: "claim-23-scale-m-unit",
    file: "src/rules/claim-grounding.ts",
    find: "else if (mult === \"m\") val *= 1_000_000;",
    replace: "else if (mult === \"m\") val *= 1_000;",
    desc: "scale M suffix multiplies by 1,000,000",
  },
  {
    id: "claim-24-kuai-cny",
    file: "src/rules/claim-grounding.ts",
    find: "if (lower.includes(\"元\") || lower.includes(\"块\") || lower.includes(\"cny\")) return \"cny\";",
    replace: "if (lower.includes(\"元\") || lower.includes(\"cny\")) return \"cny\";",
    desc: "price with 块 maps to cny",
  },
  {
    id: "claim-25-pct-range-expand",
    file: "src/rules/claim-grounding.ts",
    find: "tokens.add(`pct:${n1}`);\n      tokens.add(`pct:${n2}`);",
    replace: "tokens.add(`pct:${n1}`);",
    desc: "percentage range expands upper endpoint n2",
  },
  {
    id: "claim-26-address-w-skip",
    file: "src/rules/claim-grounding.ts",
    find: "const skipStreetW = rawUnit === \"W\" && /^\\s+[A-Z][a-z]+/.test(after);",
    replace: "const skipStreetW = false;",
    desc: "100 W Main St excluded from watts spec",
  },

  // ==================== 5. src/engine/audit.ts (12) ====================
  {
    id: "audit-01-grade-A",
    file: "src/engine/audit.ts",
    find: "if (score >= 90) return \"A\";",
    replace: "if (score >= 95) return \"A\";",
    desc: "grade A cutoff is >= 90",
  },
  {
    id: "audit-02-grade-B",
    file: "src/engine/audit.ts",
    find: "if (score >= 80) return \"B\";",
    replace: "if (score >= 85) return \"B\";",
    desc: "grade B cutoff is >= 80",
  },
  {
    id: "audit-03-grade-C",
    file: "src/engine/audit.ts",
    find: "if (score >= 70) return \"C\";",
    replace: "if (score >= 75) return \"C\";",
    desc: "grade C cutoff is >= 70",
  },
  {
    id: "audit-04-grade-D",
    file: "src/engine/audit.ts",
    find: "if (score >= 55) return \"D\";",
    replace: "if (score >= 60) return \"D\";",
    desc: "grade D cutoff is >= 55",
  },
  {
    id: "audit-05-sort-severity",
    file: "src/engine/audit.ts",
    find: "if (sevDiff !== 0) return sevDiff;",
    replace: "if (sevDiff !== 0) return -sevDiff;",
    desc: "findings sorted by severity rank (block before warn/info)",
  },
  {
    id: "audit-06-sort-start",
    file: "src/engine/audit.ts",
    find: "if (a.start !== b.start) return a.start - b.start;",
    replace: "if (a.start !== b.start) return b.start - a.start;",
    desc: "equal-severity findings sorted ascending by start offset",
  },
  {
    id: "audit-07-structure-slop-weight",
    file: "src/engine/audit.ts",
    find: "if (f.dimension === \"slop\" || f.dimension === \"structure\") {",
    replace: "if (f.dimension === \"slop\") {",
    desc: "structure findings contribute to slopWeight",
  },
  {
    id: "audit-08-block-penalty",
    file: "src/engine/audit.ts",
    find: "if (f.severity === \"block\") trustPenalty += 22;",
    replace: "if (f.severity === \"block\") trustPenalty += 10;",
    desc: "each block finding deducts 22 from trust score",
  },
  {
    id: "audit-09-warn-penalty",
    file: "src/engine/audit.ts",
    find: "else if (f.severity === \"warn\") trustPenalty += 7;",
    replace: "else if (f.severity === \"warn\") trustPenalty += 0;",
    desc: "each warn finding deducts 7 from trust score",
  },
  {
    id: "audit-10-slop-cap",
    file: "src/engine/audit.ts",
    find: "const slopScore = Math.min(100, Math.round(slopWeight * 10));",
    replace: "const slopScore = Math.round(slopWeight * 10);",
    desc: "slopScore capped at 100",
  },
  {
    id: "audit-11-block-overall-cap-59",
    file: "src/engine/audit.ts",
    find: "if (block > 0) {\n    overall = Math.min(overall, 59);\n  }",
    replace: "if (block > 0) {\n    overall = Math.min(overall, 69);\n  }",
    desc: "any block caps overall score at 59",
  },
  {
    id: "audit-12-shippable-gate",
    file: "src/engine/audit.ts",
    find: "shippable: block === 0 && overall >= 70,",
    replace: "shippable: overall >= 70,",
    desc: "shippable requires block === 0 as well as overall >= 70",
  },

  // ==================== 6. src/engine/diff.ts (10) ====================
  {
    id: "diff-01-lcs-threshold",
    file: "src/engine/diff.ts",
    find: "if (n * m > 250_000) {",
    replace: "if (n * m >= 0) {",
    desc: "LCS runs normally below 250k cells instead of remove+add fallback",
  },
  {
    id: "diff-02-lcs-equal",
    file: "src/engine/diff.ts",
    find: "if (beforeLines[i] === afterLines[j]) {\n      diff.push({ kind: \"equal\", beforeLine: i + 1, afterLine: j + 1, text: beforeLines[i] ?? \"\" });",
    replace: "if (false && beforeLines[i] === afterLines[j]) {\n      diff.push({ kind: \"equal\", beforeLine: i + 1, afterLine: j + 1, text: beforeLines[i] ?? \"\" });",
    desc: "LCS emits equal lines when beforeLines[i] === afterLines[j]",
  },
  {
    id: "diff-03-multiset-sig",
    file: "src/engine/diff.ts",
    find: "const sig = (f: Finding) => `${f.id}::${f.matched.toLowerCase().trim()}`;",
    replace: "const sig = (f: Finding) => `${f.id}`;",
    desc: "multiset diff keys by rule id + normalized matched text",
  },
  {
    id: "diff-04-multiset-remaining",
    file: "src/engine/diff.ts",
    find: "if (prev > 0) {\n      beforeCounts.set(k, prev - 1);\n      remainingCount += 1;\n    }",
    replace: "if (prev > 0) {\n      beforeCounts.set(k, prev - 1);\n      introducedCount += 1;\n    }",
    desc: "matched before finding counts as remaining not introduced",
  },
  {
    id: "diff-05-inherit-locale",
    file: "src/engine/diff.ts",
    find: ": beforeInput.locale && beforeInput.locale !== \"auto\"\n        ? beforeInput.locale\n        : \"auto\";",
    replace: ": \"auto\";",
    desc: "compareCopy inherits explicit beforeInput.locale when afterInput.locale is omitted",
  },
  {
    id: "diff-06-inherit-channel",
    file: "src/engine/diff.ts",
    find: "channel: afterInput.channel ?? before.channel,",
    replace: "channel: afterInput.channel ?? \"landing\",",
    desc: "compareCopy inherits before.channel",
  },
  {
    id: "diff-07-inherit-sourcekind",
    file: "src/engine/diff.ts",
    find: "sourceKind: afterInput.sourceKind ?? beforeInput.sourceKind,",
    replace: "sourceKind: afterInput.sourceKind,",
    desc: "compareCopy inherits beforeInput.sourceKind (Regression #20)",
  },
  {
    id: "diff-08-inherit-facts",
    file: "src/engine/diff.ts",
    find: "facts: afterInput.facts ?? beforeInput.facts,",
    replace: "facts: afterInput.facts,",
    desc: "compareCopy inherits beforeInput.facts",
  },
  {
    id: "diff-09-overall-delta-sign",
    file: "src/engine/diff.ts",
    find: "overallDelta: after.scores.overall - before.scores.overall,",
    replace: "overallDelta: before.scores.overall - after.scores.overall,",
    desc: "overallDelta computes after minus before",
  },
  {
    id: "diff-10-slop-delta-sign",
    file: "src/engine/diff.ts",
    find: "slopDelta: after.scores.slop - before.scores.slop,",
    replace: "slopDelta: before.scores.slop - after.scores.slop,",
    desc: "slopDelta computes after minus before",
  },

  // ==================== 7. src/report/sarif.ts (12) ====================
  {
    id: "sarif-01-level-block",
    file: "src/report/sarif.ts",
    find: "if (severity === \"block\") return \"error\";",
    replace: "if (severity === \"block\") return \"warning\";",
    desc: "SARIF maps block severity to error level",
  },
  {
    id: "sarif-02-stdin-uri",
    file: "src/report/sarif.ts",
    find: "if (!trimmed || trimmed === \"-\") return \"stdin\";",
    replace: "if (!trimmed || trimmed === \"-\") return \"copy.txt\";",
    desc: "SARIF maps '-' input to stdin artifact URI",
  },
  {
    id: "sarif-03-scheme-detect",
    file: "src/report/sarif.ts",
    find: "const hasScheme = /^[A-Za-z][A-Za-z0-9+.-]*:\\/\\//.test(posix);",
    replace: "const hasScheme = false;",
    desc: "SARIF strips file:// and URL schemes from artifact URI",
  },
  {
    id: "sarif-04-drive-detect",
    file: "src/report/sarif.ts",
    find: "const hasDrive = /^[A-Za-z]:/.test(posix);",
    replace: "const hasDrive = false;",
    desc: "SARIF strips Windows drive-relative C: prefixes",
  },
  {
    id: "sarif-05-parent-escape",
    file: "src/report/sarif.ts",
    find: "if (stack.length > 0) stack.pop();\n      else escapedRoot = true;",
    replace: "if (stack.length > 0) stack.pop();\n      else escapedRoot = false;",
    desc: "SARIF detects root-escaping ../ traversal",
  },
  {
    id: "sarif-06-colon-leaf",
    file: "src/report/sarif.ts",
    find: ".find((seg) => !seg.includes(\":\") && seg !== \".\" && seg !== \"..\");",
    replace: ".find((seg) => seg !== \".\" && seg !== \"..\");",
    desc: "SARIF rejects drive/colon segment as fallback leaf",
  },
  {
    id: "sarif-07-encode-uri",
    file: "src/report/sarif.ts",
    find: "return kept.map((seg) => encodeURIComponent(seg)).join(\"/\");",
    replace: "return kept.join(\"/\");",
    desc: "SARIF percent-encodes segments per RFC 3986",
  },
  {
    id: "sarif-08-line-bsearch",
    file: "src/report/sarif.ts",
    find: "if (lineStarts[mid]! <= clamped) lo = mid + 1;",
    replace: "if (lineStarts[mid]! < clamped) lo = mid + 1;",
    desc: "SARIF binary search handles exact line-start offsets",
  },
  {
    id: "sarif-09-start-col-offset",
    file: "src/report/sarif.ts",
    find: "const startColumn = !lineMap && rawStart.line === 1 ? rawStart.column + colOffset : rawStart.column;",
    replace: "const startColumn = rawStart.column;",
    desc: "SARIF applies firstLineColOffset on line 1",
  },
  {
    id: "sarif-10-source-line-map",
    file: "src/report/sarif.ts",
    find: "const startLine = mapSourceLine(rawStart.line);",
    replace: "const startLine = rawStart.line;",
    desc: "SARIF maps normalized lines back to raw source lines",
  },
  {
    id: "sarif-11-fingerprint-col",
    file: "src/report/sarif.ts",
    find: "const fingerprint = fnv1aHex(`${uri}|${f.id}|${startLine}:${startColumn}|${f.matched}`);",
    replace: "const fingerprint = fnv1aHex(`${uri}|${f.id}|${startLine}|${f.matched}`);",
    desc: "SARIF fingerprint includes startColumn to avoid same-line collisions",
  },
  {
    id: "sarif-12-end-offset-min",
    file: "src/report/sarif.ts",
    find: "const endOffset = Math.max(f.end, Math.min(textLen, f.start + 1));",
    replace: "const endOffset = f.end;",
    desc: "SARIF ensures non-empty endOffset when start < textLen",
  },
  {
    id: "sarif-13-warn-level",
    file: "src/report/sarif.ts",
    find: "if (severity === \"warn\") return \"warning\";",
    replace: "if (severity === \"warn\") return \"note\";",
    desc: "SARIF maps warn severity to warning level",
  },
  {
    id: "sarif-14-html-linemap",
    file: "src/report/sarif.ts",
    find: "if (lineMap && normLine >= 1 && normLine <= lineMap.length) {\n      return lineMap[normLine - 1]!;\n    }",
    replace: "if (false && lineMap && normLine >= 1 && normLine <= lineMap.length) {\n      return lineMap[normLine - 1]!;\n    }",
    desc: "SARIF maps HTML sourceLineMap lines accurately",
  },

  // ==================== 8. src/report/html.ts (12) ====================
  {
    id: "html-01-esc-lt",
    file: "src/report/html.ts",
    find: ".replace(/</g, \"&lt;\")",
    replace: "",
    desc: "HTML esc escapes < to prevent tag injection",
  },
  {
    id: "html-02-esc-quot",
    file: "src/report/html.ts",
    find: ".replace(/\"/g, \"&quot;\")",
    replace: "",
    desc: "HTML esc escapes quotes to prevent attribute breakout",
  },
  {
    id: "html-03-script-json-lt",
    file: "src/report/html.ts",
    find: ".replace(/</g, \"\\\\u003c\")",
    replace: "",
    desc: "escScriptJson escapes < to prevent </script> breakout",
  },
  {
    id: "html-04-sanitize-href-scheme",
    file: "src/report/html.ts",
    find: "if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.startsWith(\"//\")) return \"#\";",
    replace: "if (false) return \"#\";",
    desc: "sanitizeHref blocks javascript:/data: schemes",
  },
  {
    id: "html-05-sanitize-href-https",
    file: "src/report/html.ts",
    find: "if (/^https?:\\/\\//i.test(trimmed)) return trimmed;",
    replace: "if (false) return trimmed;",
    desc: "sanitizeHref permits https:// showcase links",
  },
  {
    id: "html-06-hl-severity-rank",
    file: "src/report/html.ts",
    find: "for (const tier of byTier) {",
    replace: "for (const tier of [...byTier].reverse()) {",
    occurrence: 2,
    desc: "HTML highlights prioritize BLOCK > WARN > INFO tier order",
  },
  {
    id: "html-07-hl-same-tier-overlap",
    file: "src/report/html.ts",
    find: "if (item.start < prevTierEnd) continue;",
    replace: "if (false) continue;",
    desc: "HTML highlight sweep skips overlapping same-tier spans",
  },
  {
    id: "html-08-hl-cross-tier-overlap",
    file: "src/report/html.ts",
    find: "if (aIdx < accepted.length && accepted[aIdx]!.start < item.end) continue;",
    replace: "if (false) continue;",
    desc: "HTML highlight sweep skips lower-tier spans overlapping higher-tier spans",
  },
  {
    id: "html-09-empty-cards",
    file: "src/report/html.ts",
    find: "if (findings.length === 0) {",
    replace: "if (false) {",
    desc: "renderFindingCards shows empty-state banner when 0 findings",
  },
  {
    id: "html-10-format-delta-invert",
    file: "src/report/html.ts",
    find: "const isGood = invertGood ? n < 0 : n > 0;",
    replace: "const isGood = n > 0;",
    desc: "formatDelta inverts green/red polarity for slop/blocks",
  },
  {
    id: "html-11-ship-pill",
    file: "src/report/html.ts",
    find: "const shipPill = report.scores.shippable",
    replace: "const shipPill = true",
    desc: "renderAuditHtml reflects actual shippable status",
  },
  {
    id: "html-12-diff-empty-banner",
    file: "src/report/html.ts",
    find: "diff.before.findings.length === 0 && diff.after.findings.length === 0",
    replace: "diff.after.findings.length === 0",
    desc: "renderDiffHtml checks both before and after before showing zero-issues banner (Regression #12)",
  },
  {
    id: "html-13-esc-apos",
    file: "src/report/html.ts",
    find: ".replace(/'/g, \"&#39;\");",
    replace: ";",
    desc: "HTML esc escapes single quotes",
  },
  {
    id: "html-14-longest-tiebreak",
    file: "src/report/html.ts",
    find: "return (b.end - b.start) - (a.end - a.start);",
    replace: "return (a.end - a.start) - (b.end - b.start);",
    desc: "HTML highlight tie-breaker prefers longer span at equal severity and start",
  },
];

function applyMutantToSource(source, m) {
  const targetOcc = m.occurrence ?? 1;
  let idx = -1;
  let count = 0;
  let searchFrom = 0;
  while (true) {
    const hit = source.indexOf(m.find, searchFrom);
    if (hit === -1) break;
    count += 1;
    if (count === targetOcc) idx = hit;
    searchFrom = hit + m.find.length;
  }
  if (idx === -1) {
    throw new Error(`Mutant ${m.id}: target not found (occurrence=${targetOcc}, found=${count}) in ${m.file}`);
  }
  if (m.occurrence === undefined && count > 1) {
    throw new Error(`Mutant ${m.id}: ambiguous target (${count} occurrences) in ${m.file}; specify occurrence`);
  }
  return source.slice(0, idx) + m.replace + source.slice(idx + m.find.length);
}

function transpileTs(tsSource, fileName) {
  const res = ts.transpileModule(tsSource, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      esModuleInterop: true,
      skipLibCheck: true,
    },
  });
  if (res.diagnostics && res.diagnostics.length > 0) {
    const msg = res.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")).join("; ");
    throw new Error(`Transpile diagnostics for ${fileName}: ${msg}`);
  }
  if (/\bObject\.defineProperty\s*\(\s*exports\b/.test(res.outputText) || /\bexports\./.test(res.outputText)) {
    throw new Error(`Transpile emitted CommonJS for ESM file ${fileName}`);
  }
  return res.outputText;
}

function createWorkerSandbox(tmpRoot, workerId) {
  const dir = path.join(tmpRoot, `w${workerId}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, "package.json"), path.join(dir, "package.json"));
  fs.copyFileSync(path.join(ROOT, "action.yml"), path.join(dir, "action.yml"));
  fs.cpSync(path.join(ROOT, "examples"), path.join(dir, "examples"), { recursive: true });
  fs.cpSync(path.join(ROOT, "dist", "src"), path.join(dir, "dist", "src"), { recursive: true });
  fs.cpSync(path.join(ROOT, "dist", "tests"), path.join(dir, "dist", "tests"), { recursive: true });
  return dir;
}

function runTestStage(workerDir, relTests) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--test", ...relTests], {
      cwd: workerDir,
      stdio: "ignore",
    });
    const timer = setTimeout(() => {
      child.kill();
      resolve("timeout");
    }, 45_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? "pass" : "fail");
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve("fail");
    });
  });
}

async function testMutantInWorker(workerDir, mutant, sourceCache, pristineJsCache) {
  const origTs = sourceCache.get(mutant.file);
  const mutatedTs = applyMutantToSource(origTs, mutant);
  const mutatedJs = transpileTs(mutatedTs, mutant.file);
  const relJs = path.join("dist", mutant.file.replace(/\.ts$/, ".js"));
  const targetJsPath = path.join(workerDir, relJs);
  const pristineJs = pristineJsCache.get(relJs);

  assert.notEqual(mutatedJs, pristineJs, `Mutant ${mutant.id} produced identical JS output!`);

  fs.writeFileSync(targetJsPath, mutatedJs, "utf8");
  try {
    // Fail-fast staged test execution: fastest unit suites first (<200ms)
    const s1 = await runTestStage(workerDir, [
      "dist/tests/engine.test.js",
      "dist/tests/unit-behaviors.test.js",
      "dist/tests/showcase-regression.test.js",
    ]);
    if (s1 === "fail") return { killedBy: "engine+unit+showcase" };
    if (s1 === "timeout") return { killedBy: null, timedOut: true };

    const s2 = await runTestStage(workerDir, ["dist/tests/report-cli-mcp.test.js"]);
    if (s2 === "fail") return { killedBy: "report-cli-mcp" };
    if (s2 === "timeout") return { killedBy: null, timedOut: true };

    const s3 = await runTestStage(workerDir, ["dist/tests/interrogate-regression.test.js"]);
    if (s3 === "fail") return { killedBy: "interrogate-regression" };
    if (s3 === "timeout") return { killedBy: null, timedOut: true };

    return { killedBy: null, timedOut: false };
  } finally {
    fs.writeFileSync(targetJsPath, pristineJs, "utf8");
  }
}

async function main() {
  const t0 = performance.now();
  const jsonMode = process.argv.includes("--json");

  if (!fs.existsSync(path.join(ROOT, "dist", "src", "index.js")) || !fs.existsSync(path.join(ROOT, "dist", "tests", "engine.test.js"))) {
    throw new Error('Compiled dist/ not found. Run "npm run build" first.');
  }

  let equivMap = {};
  if (fs.existsSync(EQUIV_PATH)) {
    equivMap = JSON.parse(fs.readFileSync(EQUIV_PATH, "utf8"));
  }

  // Pre-load source & pristine transpiled JS (using the same transpileModule pipeline for baseline parity)
  const sourceCache = new Map();
  const pristineJsCache = new Map();
  for (const m of MUTANTS) {
    if (!sourceCache.has(m.file)) {
      const tsSrc = fs.readFileSync(path.join(ROOT, m.file), "utf8");
      sourceCache.set(m.file, tsSrc);
      const relJs = path.join("dist", m.file.replace(/\.ts$/, ".js"));
      const diskJs = fs.readFileSync(path.join(ROOT, relJs), "utf8");
      pristineJsCache.set(relJs, diskJs);
    }
    // Validate every mutant applies & transpiles cleanly before spawning workers
    const mutatedTs = applyMutantToSource(sourceCache.get(m.file), m);
    const mutatedJs = transpileTs(mutatedTs, m.file);
    assert.ok(mutatedJs.length > 0);
  }

  const workerCount = Math.min(6, Math.max(2, os.cpus().length - 1), MUTANTS.length);
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-mut-"));

  try {
    const workerDirs = Array.from({ length: workerCount }, (_, idx) => createWorkerSandbox(tmpRoot, idx));

    // Baseline sanity check in worker 0 (must pass 100% unmutated)
    const b1 = await runTestStage(workerDirs[0], [
      "dist/tests/engine.test.js",
      "dist/tests/unit-behaviors.test.js",
      "dist/tests/showcase-regression.test.js",
    ]);
    const b2 = b1 === "pass" ? await runTestStage(workerDirs[0], ["dist/tests/report-cli-mcp.test.js"]) : b1;
    const b3 = b2 === "pass" ? await runTestStage(workerDirs[0], ["dist/tests/interrogate-regression.test.js"]) : b2;
    assert.equal(b3, "pass", `Unmutated baseline failed (${b3}) in isolated tmpdir sandbox!`);

    // Mandatory NO-OP sanity gate across every mutated module (proves ESM transpilation works drop-in)
    for (const [relTs, tsSrc] of sourceCache.entries()) {
      const noopTs = `${tsSrc}\n/* noop sanity */\n`;
      const noopJs = transpileTs(noopTs, relTs);
      const relJs = path.join("dist", relTs.replace(/\.ts$/, ".js"));
      const targetJsPath = path.join(workerDirs[0], relJs);
      const pristineJs = pristineJsCache.get(relJs);
      fs.writeFileSync(targetJsPath, noopJs, "utf8");
      try {
        const n1 = await runTestStage(workerDirs[0], [
          "dist/tests/engine.test.js",
          "dist/tests/unit-behaviors.test.js",
          "dist/tests/showcase-regression.test.js",
        ]);
        const n2 = n1 === "pass" ? await runTestStage(workerDirs[0], ["dist/tests/report-cli-mcp.test.js"]) : n1;
        const n3 = n2 === "pass" ? await runTestStage(workerDirs[0], ["dist/tests/interrogate-regression.test.js"]) : n2;
        if (n3 !== "pass") {
          throw new Error(`FATAL: NO-OP sanity mutant failed (${n3}) for ${relTs} (ESM/module transpilation mismatch)!`);
        }
      } finally {
        fs.writeFileSync(targetJsPath, pristineJs, "utf8");
      }
    }
    if (!jsonMode) {
      console.log(`[copy-unslop mutation] NO-OP ESM sanity gate passed (${sourceCache.size}/${sourceCache.size} modules).`);
    }

    let nextIdx = 0;
    const outcomes = new Array(MUTANTS.length);

    async function workerLoop(workerDir) {
      while (true) {
        const idx = nextIdx;
        nextIdx += 1;
        if (idx >= MUTANTS.length) return;
        const mutant = MUTANTS[idx];
        const res = await testMutantInWorker(workerDir, mutant, sourceCache, pristineJsCache);
        const equivProof = equivMap[mutant.id] ?? null;
        outcomes[idx] = {
          id: mutant.id,
          file: mutant.file,
          desc: mutant.desc,
          killed: res.killedBy !== null,
          killedBy: res.killedBy,
          timedOut: Boolean(res.timedOut),
          equivalent: res.killedBy === null && !res.timedOut && typeof equivProof === "string" && equivProof.length > 0,
          equivProof,
        };
        // Yield to event loop so timers/IO stay responsive
        await new Promise((r) => setImmediate(r));
      }
    }

    await Promise.all(workerDirs.map((dir) => workerLoop(dir)));

    const total = outcomes.length;
    const killed = outcomes.filter((o) => o.killed).length;
    const equiv = outcomes.filter((o) => !o.killed && o.equivalent).length;
    const timedOutCount = outcomes.filter((o) => o.timedOut).length;
    const survived = outcomes.filter((o) => !o.killed && !o.equivalent);
    const effectiveTotal = total - equiv;
    const effectiveRate = effectiveTotal > 0 ? (killed / effectiveTotal) * 100 : 100;
    const rawRate = (killed / total) * 100;
    const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);

    const byFile = {};
    for (const o of outcomes) {
      byFile[o.file] ??= { total: 0, killed: 0, equiv: 0, survived: 0 };
      byFile[o.file].total += 1;
      if (o.killed) byFile[o.file].killed += 1;
      else if (o.equivalent) byFile[o.file].equiv += 1;
      else byFile[o.file].survived += 1;
    }

    const report = {
      total,
      killed,
      equiv,
      timedOutCount,
      survivedCount: survived.length,
      rawKillRatePct: Number(rawRate.toFixed(2)),
      effectiveKillRatePct: Number(effectiveRate.toFixed(2)),
      elapsedSec: Number(elapsedSec),
      workers: workerCount,
      byFile,
      survived,
    };

    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        `[copy-unslop mutation] total=${total} killed=${killed} equiv=${equiv} survived=${survived.length} | raw=${report.rawKillRatePct}% effective=${report.effectiveKillRatePct}% (${elapsedSec}s, ${workerCount} workers)`
      );
      for (const [f, st] of Object.entries(byFile)) {
        console.log(`  ${f}: ${st.killed}/${st.total - st.equiv} killed (equiv=${st.equiv}, survived=${st.survived})`);
      }
      if (survived.length > 0) {
        console.log("\nSurviving non-equivalent mutants:");
        for (const s of survived) {
          console.log(`  - ${s.id} (${s.file}): ${s.desc}`);
        }
      }
    }

    if (effectiveRate < 95 || timedOutCount > 0) {
      process.exit(1);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    assert.equal(fs.existsSync(tmpRoot), false, `Failed to remove mutation tmpdir: ${tmpRoot}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
