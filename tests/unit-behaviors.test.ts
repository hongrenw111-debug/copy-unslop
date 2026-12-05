import assert from "node:assert/strict";
import test from "node:test";
import { auditCopy, compareCopy, detectLocale, detectSourceKind, normalizeInput, renderAuditHtml, renderAuditSarif, renderDiffHtml, renderShowcaseIndexHtml } from "../src/index.js";
import type { AuditReport } from "../src/index.js";

test("Ingestion boundaries: frontmatter rejection, entities, <!---> comments, blank compaction, sourceKind, pure kana", () => {
  // norm-01-fm-heading
  const fmWithHeading = normalizeInput({
    text: "---\n# Release Heading\ntitle: Launch\n---\nBody line.",
  });
  assert.ok(fmWithHeading.text.includes("# Release Heading"));
  assert.equal(fmWithHeading.sourceLineOffset, 0);

  // norm-02-fm-require-key
  const fmWithoutKey = normalizeInput({
    text: "---\n- bullet one\n- bullet two\n---\nBody line.",
  });
  assert.ok(fmWithoutKey.text.includes("bullet one"));
  assert.equal(fmWithoutKey.sourceLineOffset, 0);

  // norm-03-dec-entity-zero & norm-04-hex-entity-astral
  const entities = normalizeInput({
    text: "<p>Null&#0;Check and &#x1F680; launch</p>",
  });
  assert.equal(entities.text, "NullCheck and 🚀 launch");
  assert.equal(entities.text.includes("\u0000"), false);

  // norm-05-comment-start-offset: <!---> does not self-close immediately
  const abruptComment = normalizeInput({
    text: "<div>Prefix <!---> suffix</div>",
  });
  assert.ok(abruptComment.text.includes("<!--->") && abruptComment.text.includes("suffix"));

  // norm-06-blank-streak: collapses >=2 consecutive blank lines in HTML down to 1
  const multiBlanks = normalizeInput({
    text: "<p>Para 1</p>\n\n\n\n<p>Para 2</p>",
  });
  assert.equal(multiBlanks.text, "Para 1\n\nPara 2");

  // norm-07-doc-prefix-html
  assert.equal(detectSourceKind("<html><body>Use # not-md **text**</body></html>"), "html");
  assert.equal(detectSourceKind("<!doctype html>Plain # heading"), "html");

  // norm-08-block-tag-count: >=2 block tags mid-text without leading '<'
  assert.equal(detectSourceKind("Intro text <p>Hello</p>"), "html");

  // norm-09-leading-block-tag: single leading block tag
  assert.equal(detectSourceKind("<div>Single leading block tag"), "html");

  // norm-15-pure-kana-ja: 3-4 pure kana characters without kanji
  assert.equal(detectLocale("すごい！"), "ja");
  assert.equal(detectLocale("きれいな"), "ja");
});

test("Slop & Compliance boundaries: social markdown bypass, locale isolation, em-dash boundary, channels & severities", () => {
  // slop-01-social-no-md-mask
  const socialMdSlop = auditCopy({
    text: "# Title\nTry `seamless` workflows today.",
    sourceKind: "markdown",
    channel: "social",
  });
  assert.ok(socialMdSlop.findings.some((f) => f.id === "slop.en.ai_vocab" && f.matched.toLowerCase() === "seamless"));

  // slop-02-locale-filter
  const crossLocaleSlop = auditCopy({
    text: "This English spec documents 赋能 terminology cleanly.",
    locale: "en",
  });
  assert.equal(crossLocaleSlop.counts.warn, 0);
  assert.equal(crossLocaleSlop.counts.block, 0);

  // slop-04-emdash-min-down & slop-12-emdash-weight-cap
  const twoDashes = auditCopy({ text: "Fast builds — clear diffs — reliable checks." });
  assert.equal(twoDashes.findings.some((f) => f.id === "structure.em_dash_overload"), false);
  const sixDashes = auditCopy({ text: "One — two — three — four — five — six — seven." });
  assert.equal(sixDashes.scores.slop, 24);

  // slop-06-emoji-overload & slop-13-emoji-density-threshold
  const eightEmojisLong = auditCopy({
    text: "This is a deliberately long plain product documentation paragraph describing build steps accurately without hype. 🚀🔥✨🎯⚡💡🎉✅",
  });
  assert.ok(eightEmojisLong.findings.some((f) => f.id === "structure.emoji_overload"));

  const midDensityEmoji = auditCopy({
    text: "We launched deterministic copy checking tools today for teams using clean markdown docs across environments. 🚀🔥✨🎯",
  });
  assert.ok(midDensityEmoji.findings.some((f) => f.id === "structure.emoji_overload"));

  // slop-08-bang-density & slop-14-bang-density-threshold (4 bangs / 7 sentences = 57.1% density)
  const midBangDensity = auditCopy({
    text: "Fast tool! Clean diff! Zero lag! Ship now! Works fine. Tests pass. Docs read.",
  });
  assert.ok(midBangDensity.findings.some((f) => f.id === "structure.exclamation_overload"));

  // slop-09-bold-colon-count (exact threshold = 3)
  const threeBoldColon = auditCopy({
    text: "- **Speed:** Fast.\n- **Safety:** Verified.\n- **Price:** $19.",
    facts: ["$19"],
  });
  assert.ok(threeBoldColon.findings.some((f) => f.id === "structure.bold_colon_listicle"));

  // slop-10-md-leak-ad-channel
  const adMdLeak = auditCopy({ text: "Try **bold claim** now.", channel: "ad" });
  assert.ok(adMdLeak.findings.some((f) => f.id === "structure.markdown_leak"));

  // comp-01-zh-idiom-strip (within 8-char ZH lookback window)
  const zhIdiomPositive = auditCopy({ text: "不仅好用还是全国第一", locale: "zh" });
  assert.ok(zhIdiomPositive.findings.some((f) => f.id === "compliance.zh.ad_law_absolute_hard"));

  // comp-02-en-idiom-strip & comp-03-clause-comma-break
  const enIdiomPositive = auditCopy({
    text: "You get without hassle 100% guaranteed results.",
    locale: "en",
  });
  assert.ok(enIdiomPositive.findings.some((f) => f.id === "compliance.en.ftc_guarantee"));

  const enCommaClause = auditCopy({
    text: "We do not exaggerate, it gives 100% guaranteed results.",
    locale: "en",
  });
  assert.ok(enCommaClause.findings.some((f) => f.id === "compliance.en.ftc_guarantee"));

  // comp-07-channel-filter: social/ad-scoped rules must not fire on landing channel
  const zhLandingWechat = auditCopy({
    text: "欢迎访问官网并加微信了解企业部署方案",
    locale: "zh",
    channel: "landing",
  });
  assert.equal(zhLandingWechat.counts.block, 0);

  // comp-15-traffic-ad-channel: ZH traffic_diversion blocks on ad channel
  const zhAdWechat = auditCopy({
    text: "欢迎加微信领取完整方案",
    locale: "zh",
    channel: "ad",
  });
  assert.ok(
    zhAdWechat.findings.some((f) => f.id === "compliance.zh.traffic_diversion" && f.severity === "block")
  );

  // comp-12-ja-no1-severity
  const jaNo1 = auditCopy({ text: "業界No.1の導入実績です。", locale: "ja" });
  const jaNo1Finding = jaNo1.findings.find((f) => f.id === "compliance.ja.keihin_no1");
  assert.ok(jaNo1Finding && jaNo1Finding.severity === "block");

  // comp-14-forbidden-negation
  const negatedForbidden = auditCopy({
    text: "We never claim instant cure in product notes.",
    forbidden: ["instant cure"],
  });
  assert.equal(negatedForbidden.counts.block, 0);

  // comp-16-en-medical-block
  const enMedical = auditCopy({ text: "Our formula cures acne overnight.", locale: "en" });
  const medFinding = enMedical.findings.find((f) => f.id === "compliance.en.medical_cure");
  assert.ok(medFinding && medFinding.severity === "block");
});

test("Claim grounding boundaries: currencies, discounts, scale suffixes, ranges, and disclaimer exclusions", () => {
  // claim-01-currency-usd & claim-02-currency-eur & claim-03-currency-gbp
  const usdReason = auditCopy({ text: "Starter costs $19 monthly.", facts: ["50ms"] });
  const usdFinding = usdReason.findings.find((f) => f.id === "claim.ungrounded_number" && f.matched === "$19");
  assert.ok(usdFinding && usdFinding.reason.includes("(usd:19)"));
  assert.equal(auditCopy({ text: "Starter costs $19 monthly.", facts: ["19 USD"] }).counts.block, 0);

  assert.equal(auditCopy({ text: "Starter costs €19 monthly.", facts: ["$19"] }).counts.block, 1);
  assert.equal(auditCopy({ text: "Starter costs €19 monthly.", facts: ["19 EUR"] }).counts.block, 0);

  assert.equal(auditCopy({ text: "Starter costs £19 monthly.", facts: ["$19"] }).counts.block, 1);
  assert.equal(auditCopy({ text: "Starter costs £19 monthly.", facts: ["19 GBP"] }).counts.block, 0);

  // claim-04-currency-jpy & claim-05-currency-yen-locale
  assert.equal(auditCopy({ text: "月額8900円です。", locale: "ja", facts: ["8900元"] }).counts.block, 1);
  assert.equal(auditCopy({ text: "月額¥8900です。", locale: "ja", facts: ["8900元"] }).counts.block, 1);
  assert.equal(auditCopy({ text: "月額¥8900です。", locale: "ja", facts: ["8900円"] }).counts.block, 0);

  // claim-24-kuai-cny
  assert.equal(auditCopy({ text: "活动到手99块。", locale: "zh", facts: ["99元"] }).counts.block, 0);

  // claim-06-zh-2digit-disc & claim-07-zh-cn2-disc
  assert.equal(auditCopy({ text: "会员享85折优惠", locale: "zh", facts: ["8.5折"] }).counts.block, 0);
  assert.equal(auditCopy({ text: "会员享八五折优惠", locale: "zh", facts: ["8.5折"] }).counts.block, 0);

  // claim-08-scale-k & claim-09-scale-wan & claim-23-scale-m-unit
  assert.equal(auditCopy({ text: "Built for 5k users globally.", facts: ["5,000 users"] }).counts.block, 0);
  assert.equal(auditCopy({ text: "已服务10万用户", locale: "zh", facts: ["100000用户"] }).counts.block, 0);
  assert.equal(auditCopy({ text: "Built for 2M users globally.", facts: ["2,000,000 users"] }).counts.block, 0);

  // claim-10-mult-1x
  const mult1x = auditCopy({ text: "Runs at 1x baseline speed.", facts: ["50ms"] });
  assert.equal(mult1x.counts.block, 0);
  assert.equal(mult1x.stats.extractedClaimsCount, 0);

  // claim-11-scale-min-digits
  assert.equal(auditCopy({ text: "Designed for 50 users per team.", facts: ["40ms"] }).counts.block, 0);
  assert.equal(auditCopy({ text: "Designed for 100 users per team.", facts: ["40ms"] }).counts.block, 1);

  // claim-15-zh-fen-skip
  assert.equal(auditCopy({ text: "实测获得9分体验", locale: "zh", facts: ["50ms"] }).counts.block, 0);

  // claim-16-range-upper-endpoint & 4-backtick inline masking
  assert.equal(auditCopy({ text: "Median latency is 120ms.", facts: ["40-120ms"] }).counts.block, 0);
  assert.equal(auditCopy({ text: "Median latency is 120ms.", facts: ["40to120ms"] }).counts.block, 0);
  assert.equal(auditCopy({ text: "Reduces build duration by 10%.", facts: ["10-25%"] }).counts.block, 0);
  assert.equal(auditCopy({ text: "Reduces build duration by 25%.", facts: ["10-25%"] }).counts.block, 0);
  assert.equal(auditCopy({ text: "Seasonal 10% off promo.", facts: ["10-20% off"] }).counts.block, 0);
  assert.equal(auditCopy({ text: "Use ````100% guaranteed!```` cleanly.", sourceKind: "markdown" }).counts.block, 0);

  // claim-17-disclaimer-pct-only & claim-18-disclaimer-no-discount
  const nonPctDisclaimer = auditCopy({
    text: "We do not guarantee $99 price or 50ms latency.",
    facts: ["10ms"],
  });
  assert.equal(nonPctDisclaimer.counts.block, 2);

  const discountDisclaimer = auditCopy({
    text: "We do not guarantee 50% off for customers.",
    facts: ["10ms"],
  });
  assert.equal(discountDisclaimer.counts.block, 1);
});

test("Audit scoring, sorting, SARIF & HTML reporting boundaries", () => {
  // audit-01-grade-A (overall 92 -> A, vs >=95 would be B)
  const gradeA = auditCopy({ text: "Seamless tapestry workflow." });
  assert.equal(gradeA.scores.overall, 92);
  assert.equal(gradeA.scores.grade, "A");

  // audit-02-grade-B (4 unverified % -> trust=72, overall=83 -> B, vs >=85 would be C)
  const gradeB = auditCopy({ text: "Saves 10%, 20%, 30%, 40% daily." });
  assert.equal(gradeB.scores.overall, 83);
  assert.equal(gradeB.scores.grade, "B");

  // audit-03-grade-C (7 unverified % -> trust=51, overall=71 -> C, vs >=75 would be D)
  const gradeC = auditCopy({ text: "Saves 10%, 20%, 30%, 40%, 50%, 60%, 70% daily." });
  assert.equal(gradeC.scores.overall, 71);
  assert.equal(gradeC.scores.grade, "C");
  assert.equal(gradeC.scores.shippable, true);

  // audit-04-grade-D & audit-08-block-penalty & audit-11-block-overall-cap-59
  const gradeD = auditCopy({ text: "100% guaranteed uptime." });
  assert.equal(gradeD.scores.trust, 71);
  assert.equal(gradeD.scores.overall, 59);
  assert.equal(gradeD.scores.grade, "D");
  assert.equal(gradeD.scores.shippable, false);

  // audit-10-slop-cap (13 ai_vocab hits -> slopWeight=13.0 -> raw 130 capped to 100)
  const heavySlop = auditCopy({
    text: "Seamless delve tapestry testament pivotal paramount vibrant foster underscore realm embark synergy holistic.",
  });
  assert.equal(heavySlop.scores.slop, 100);

  // audit-05-sort-severity
  const sevSort = auditCopy({ text: "Seamless code with 100% guaranteed results." });
  assert.equal(sevSort.findings[0]?.severity, "block");
  assert.equal(sevSort.findings[sevSort.findings.length - 1]?.severity, "warn");

  // audit-06-sort-start
  const startSort = auditCopy({ text: "Seamless platform with tapestry layout." });
  assert.ok(startSort.findings.length >= 2);
  assert.ok(startSort.findings[0]!.start < startSort.findings[1]!.start);

  // audit-07-structure-slop-weight
  const structureOnly = auditCopy({ text: "Works reliably!! Clean release." });
  assert.equal(structureOnly.counts.byDimension.slop, 0);
  assert.equal(structureOnly.counts.byDimension.structure, 1);
  assert.equal(structureOnly.scores.slop, 11);

  // sarif-01-level-block & sarif-02-stdin-uri & sarif-13-warn-level & sarif-12-end-offset-min
  const blockSarif = JSON.parse(renderAuditSarif(gradeD)) as {
    runs: Array<{
      tool: { driver: { rules: Array<{ id: string; defaultConfiguration: { level: string } }> } };
      results: Array<{ ruleId: string; level: string }>;
    }>;
  };
  assert.equal(
    blockSarif.runs[0]!.tool.driver.rules.find((r) => r.id === "compliance.en.ftc_guarantee")?.defaultConfiguration.level,
    "error"
  );
  assert.equal(blockSarif.runs[0]!.results.find((r) => r.ruleId === "compliance.en.ftc_guarantee")?.level, "error");

  const warnOnly = auditCopy({ text: "Seamless tool." });
  const sarifStdin = JSON.parse(renderAuditSarif(warnOnly, { uri: "-" })) as {
    runs: Array<{
      tool: { driver: { rules: Array<{ defaultConfiguration: { level: string } }> } };
      results: Array<{
        level: string;
        locations: Array<{
          physicalLocation: {
            artifactLocation: { uri: string };
            region: { startColumn: number; endColumn: number };
          };
        }>;
      }>;
    }>;
  };
  assert.equal(sarifStdin.runs[0]!.results[0]!.locations[0]!.physicalLocation.artifactLocation.uri, "stdin");
  assert.equal(sarifStdin.runs[0]!.tool.driver.rules[0]!.defaultConfiguration.level, "warning");
  assert.equal(sarifStdin.runs[0]!.results[0]!.level, "warning");

  const zeroWidthReport: AuditReport = {
    ...warnOnly,
    findings: [
      {
        ...warnOnly.findings[0]!,
        start: 2,
        end: 2,
      },
    ],
  };
  const zeroWidthSarif = JSON.parse(renderAuditSarif(zeroWidthReport)) as typeof sarifStdin;
  assert.equal(zeroWidthSarif.runs[0]!.results[0]!.locations[0]!.physicalLocation.region.startColumn, 3);
  assert.equal(zeroWidthSarif.runs[0]!.results[0]!.locations[0]!.physicalLocation.region.endColumn, 4);

  // html-02-esc-quot & html-13-esc-apos & html-11-ship-pill
  const quotedForbidden = auditCopy({
    text: "We claim 'alpha' and \"beta\" here.",
    forbidden: ["'alpha'", "\"beta\""],
  });
  const quotedHtml = renderAuditHtml(quotedForbidden, 'Audit "One" \'Two\'');
  assert.ok(quotedHtml.includes("&quot;"));
  assert.ok(quotedHtml.includes("&#39;"));
  assert.ok(/title="[^"]*&quot;beta&quot;[^"]*"/.test(quotedHtml));
  assert.ok(quotedHtml.includes('<span class="pill pill-fail">HOLD'));
  assert.equal(quotedHtml.includes('<span class="pill pill-pass">SHIPPABLE'), false);

  // html-05-sanitize-href-https
  const showcaseHtml = renderShowcaseIndexHtml([
    {
      slug: "demo",
      title: "Demo",
      summary: "External showcase link",
      href: "https://example.com/report.html",
      diff: compareCopy({ text: "Clean copy." }, { text: "Clean copy." }),
    },
  ]);
  assert.ok(showcaseHtml.includes('href="https://example.com/report.html"'));

  // html-07-hl-same-tier-overlap & html-08-hl-cross-tier-overlap & html-14-longest-tiebreak
  const baseSample: AuditReport = {
    ...warnOnly,
    normalizedText: "0123456789abcdef",
  };
  const baseFinding = warnOnly.findings[0]!;
  const sameTierHtml = renderAuditHtml(
    {
      ...baseSample,
      findings: [
        { ...baseFinding, id: "w.1", start: 0, end: 10, matched: "0123456789" },
        { ...baseFinding, id: "w.2", start: 5, end: 14, matched: "56789abcd" },
      ],
    },
    "SameTier"
  );
  assert.equal((sameTierHtml.match(/<mark /g) ?? []).length, 1);
  assert.ok(sameTierHtml.includes(">0123456789</mark>abcdef"));

  const crossTierHtml = renderAuditHtml(
    {
      ...baseSample,
      findings: [
        { ...baseFinding, id: "w.early", severity: "warn", start: 0, end: 12, matched: "0123456789ab" },
        { ...baseFinding, id: "b.mid", severity: "block", start: 5, end: 10, matched: "56789" },
      ],
    },
    "CrossTier"
  );
  assert.equal((crossTierHtml.match(/<mark /g) ?? []).length, 1);
  assert.ok(crossTierHtml.includes('class="hl hl-block"'));
  assert.equal(crossTierHtml.includes('class="hl hl-warn"'), false);
  assert.ok(crossTierHtml.includes("01234<mark "));

  const longestTieHtml = renderAuditHtml(
    {
      ...baseSample,
      findings: [
        { ...baseFinding, id: "w.short", start: 0, end: 4, matched: "0123" },
        { ...baseFinding, id: "w.long", start: 0, end: 10, matched: "0123456789" },
      ],
    },
    "LongestTie"
  );
  assert.equal((longestTieHtml.match(/<mark /g) ?? []).length, 1);
  assert.ok(longestTieHtml.includes(">0123456789</mark>abcdef"));

  // html-09-empty-cards
  const cleanHtml = renderAuditHtml(auditCopy({ text: "Starter costs $19.", facts: ["$19"] }), "Clean");
  assert.ok(cleanHtml.includes('<div class="empty-state">'));

  // html-10-format-delta-invert & html-12-diff-empty-banner
  const diffImproved = compareCopy(
    { text: "Seamless tapestry!! 100% guaranteed." },
    { text: "Deterministic CLI tool." },
    "DeltaCheck"
  );
  assert.ok(diffImproved.delta.slopDelta < 0);
  const diffHtml = renderDiffHtml(diffImproved);
  assert.ok(diffHtml.includes(`<span class="delta-chip delta-good">${diffImproved.delta.slopDelta}</span>`));
  assert.equal(diffHtml.includes('<div class="empty-state">'), false);
  assert.ok(diffHtml.includes('id="card-before-0"'));

  // diff-03-multiset-sig & diff-04-multiset-remaining & diff-05/06/08 compareCopy inheritance
  const sameRuleDiffMatch = compareCopy({ text: "Seamless design." }, { text: "Tapestry design." });
  assert.equal(sameRuleDiffMatch.delta.resolvedCount, 1);
  assert.equal(sameRuleDiffMatch.delta.remainingCount, 0);
  assert.equal(sameRuleDiffMatch.delta.introducedCount, 1);

  const sameMatchRemaining = compareCopy({ text: "Seamless design." }, { text: "Seamless design." });
  assert.equal(sameMatchRemaining.delta.remainingCount, 1);
  assert.equal(sameMatchRemaining.delta.introducedCount, 0);

  const inheritedLocale = compareCopy({ text: "简洁的上线说明", locale: "zh" }, { text: "Clean release notes." });
  assert.equal(inheritedLocale.after.locale, "zh");

  const inheritedChannel = compareCopy(
    { text: "欢迎访问官网", locale: "zh", channel: "social" },
    { text: "欢迎加微信领取资料" }
  );
  assert.equal(inheritedChannel.after.channel, "social");
  assert.ok(inheritedChannel.after.findings.some((f) => f.id === "compliance.zh.traffic_diversion"));

  const inheritedFacts = compareCopy(
    { text: "Speed jumps 40%.", facts: ["40%"] },
    { text: "Speed holds 40%." }
  );
  assert.deepEqual(inheritedFacts.after.facts, ["40%"]);
  assert.equal(inheritedFacts.after.counts.warn, 0);
  assert.equal(inheritedFacts.after.counts.block, 0);
});
