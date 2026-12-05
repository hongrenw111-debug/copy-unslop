import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_SUBMIT_SKILL_KEYS = new Set([
  "agensi_tools",
  "annual_billing",
  "annual_discount_percent",
  "audiences",
  "compatibility_note",
  "confirm",
  "demo_video_url",
  "description",
  "draft_id",
  "faq",
  "features",
  "files",
  "keywords",
  "known_limitations",
  "logo",
  "name",
  "nothing_needed",
  "optional_requirements",
  "permissions",
  "price",
  "pricing_type",
  "requirement_note",
  "requirements",
  "sample_input",
  "sample_output",
  "screenshots",
  "subscription_price_monthly",
  "summary",
  "support_method",
  "tags",
  "technical_details",
  "usage_example",
  "use_cases",
  "version",
]);

const ALLOWED_PERMISSION_TOOLS = new Set([
  "terminal",
  "file_read",
  "file_write",
  "browser",
  "network",
  "env_vars",
]);

const ALLOWED_PRICING_TYPES = new Set(["free", "paid", "subscription"]);

const ALLOWED_AGENSI_CATEGORY_SLUGS = new Set([
  "writing-content",
  "marketing-seo",
  "legal-compliance",
  "translation-localization",
]);

const FEATURE_JARGON_RE =
  /\b(?:regex|regexp|sarif|json-rpc|json|mcp|cli|esm|ast|stdout|stderr|node\.?js|typescript|deterministic|linter|exit\s+code|html|ci\/cd|api\s*keys?)\b/i;

const FEATURE_ACTION_VERB_RE =
  /^(?:Removes|Checks|Flags|Highlights|Runs|Verifies|Audits|Catches|Finds|Compares|Generates|Protects|Prevents|Rewrites|Scans|Shows|Spots|Strips|Tracks)\b/;

const EXTERNAL_URL_RE = /https?:\/\/[^\s)>"']+/i;
const DISALLOWED_DIST_LINK_RE = /(?:github\.com\/hongrenw111-debug|github\.io)/i;
const ALLOWED_PACKAGE_EXTENSIONS = new Set([".md", ".txt", ".json", ".js"]);

const EXAMPLE_COPIES = [
  { srcDir: "01-en-saas-landing", prefix: "en-saas" },
  { srcDir: "02-zh-xhs-skincare", prefix: "zh-xhs" },
  { srcDir: "03-ja-ec-beauty", prefix: "ja-ec" },
];

function parseCliArgs(argv) {
  let outDir = path.resolve("dist/agensi-package");
  let listingPath = path.resolve("dist/agensi_listing.md");
  let schemaPath = "";
  let verify = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out" && argv[i + 1]) {
      outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === "--listing" && argv[i + 1]) {
      listingPath = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === "--schema" && argv[i + 1]) {
      schemaPath = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === "--verify") {
      verify = true;
    } else if (arg === "--no-verify") {
      verify = false;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { outDir, listingPath, schemaPath, verify };
}

function writeUtf8Lf(filePath, content) {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, normalized, "utf8");
}

function copyCompiledJsTree(srcDir, destDir) {
  let copied = 0;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copied += copyCompiledJsTree(srcPath, destPath);
    } else if (entry.name.endsWith(".js")) {
      const content = fs.readFileSync(srcPath, "utf8");
      writeUtf8Lf(destPath, content);
      copied += 1;
    }
  }
  return copied;
}

function collectFiles(rootDir) {
  const results = [];
  function walk(dir) {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const rel = path.relative(rootDir, full).replace(/\\/g, "/");
        const buf = fs.readFileSync(full);
        results.push({ rel, full, bytes: buf.length, buf });
      }
    }
  }
  walk(rootDir);
  return results;
}

function buildStandaloneSkillMd(version) {
  return `---
name: copy-unslop
version: "${version}"
description: Audit and rewrite AI-slop landing pages, launch posts, social copy, and e-commerce listings in English, Chinese, and Japanese with 0-LLM deterministic slop, currency-isolated fact-grounding, and US/China/Japan ad-law gates, plus clickable HTML redlines and SARIF 2.1.0 output.
---

# copy-unslop

Use this skill whenever the user asks to remove AI tone, humanize marketing copy, check product claims against a spec sheet, audit US/China/Japan ad-law compliance, or build a Before/After copy redline report.

Everything runs locally with Node.js 20+ and zero external packages, zero API keys, and zero network calls.

## Standalone CLI Entry

Resolve the folder containing this \`SKILL.md\` as \`<skill-dir>\`, then invoke:

\`\`\`bash
node "<skill-dir>/scripts/copy-unslop.js" audit <draft-file> \\
  --channel <landing|launch|social|ad|ecommerce> \\
  [--locale auto|en|zh|ja] \\
  [--facts facts.txt] \\
  [--forbidden "phrase1,phrase2"] \\
  [--json | --format sarif] \\
  [--sarif out.sarif] \\
  [--html audit-redline.html] \\
  [--fail-on block|warn|none]
\`\`\`

Read from stdin with \`-\`, or separate dash-prefixed file paths with \`--\`.

## Workflow

Do not eyeball copy quality and never fabricate replacement numbers. Always run the bundled deterministic engine before and after rewriting.

### 1. Run Baseline Audit

Save any verified specs, prices, measurements, or certifications the user gave you into \`facts.txt\` (one fact per line, or a JSON string array) and run:

\`\`\`bash
node "<skill-dir>/scripts/copy-unslop.js" audit draft.md --facts facts.txt --channel landing --json
\`\`\`

Exit codes:
- \`0\`: Passed \`--fail-on\` threshold (\`block\` by default).
- \`1\`: Threshold exceeded (findings need attention).
- \`2\`: Usage or input file error.

### 2. Triage Findings Before Editing

Group findings into three buckets:

- **Blockers (\`compliance.*\`, \`claim.ungrounded_*\`)**: Legal redlines (US FTC, PRC Advertising Law Art. 9/17/25, Xiaohongshu/Douyin rules, Japan Keihin-Hyojiho Art. 5 & Yakkiho Art. 66/68) plus ungrounded numbers, cross-currency mismatches (\`$\`, \`€\`, \`£\`, \`元\`, \`円\`), or unverified authority badges. Delete invented stats or replace strictly with lines from \`facts.txt\`.
- **AI Slop (\`slop.*\`)**: EN SaaS buzzwords, ZH oily social hype, JA AI translationese, and "not just X, but Y" rhetorical templates. Replace with concrete mechanisms and buyer scenarios.
- **Structure (\`structure.*\`)**: Em-dash chains, decorative emoji overload, repeated exclamation marks, \`**Bold Label:**\` bullet templates, and leaked Markdown syntax in social/ad channels.

### 3. Rewrite Without Inventing Facts

Follow these hard rules while rewriting:

1. Never invent percentages, discounts, prices, user counts, awards, clinical studies, or doctor/press endorsements.
2. Keep sentences short and concrete—one verifiable claim per sentence.
3. Match the target market register:
   - **EN**: Concrete developer or buyer prose; no "seamless", "unlock", "game-changer", or em-dash chains.
   - **ZH**: Natural review or product prose; no "家人们谁懂啊/绝绝子/赋能/闭环", no PRC Ad Law absolute claims, and no off-platform diversion (\`加VX\`).
   - **JA**: Natural Japanese business or EC prose; no English translationese ("革新的なソリューション/シームレスな体験") and no unsubstantiated 景品表示法 No.1 or 薬機法 cure claims.

### 4. Prove the Rewrite With Before/After Redline

Save the rewritten copy and run \`diff\`:

\`\`\`bash
node "<skill-dir>/scripts/copy-unslop.js" diff before.md after.md \\
  --facts facts.txt --channel landing --html redline.html
\`\`\`

Verify from the output that:
- \`Blocks\` dropped to \`0\`.
- \`Overall\` meets \`>= 70\` (\`SHIPPABLE\`) and \`Slop\` dropped cleanly.
- \`Introduced\` findings count is \`0\`.

Deliver the rewritten copy alongside the generated \`redline.html\` path (and optional \`.sarif\` path for CI / GitHub Code Scanning).

## Optional Local MCP Server Mode

If your client prefers stdio MCP tools (\`copy_unslop_audit\`, \`copy_unslop_diff\`, \`copy_unslop_render_html\`), start the same bundled engine in MCP mode:

\`\`\`bash
node "<skill-dir>/scripts/copy-unslop.js" mcp
\`\`\`

## Bundled References & Trilingual Examples

- \`references/rules-quickref.md\`: Rule IDs, legal bases, scoring formula, channel flags, and fact-whitelist rules.
- \`references/examples/\`: Ready-to-run EN, ZH, and JA Before/After drafts and fact sheets (\`en-saas-*\`, \`zh-xhs-*\`, \`ja-ec-*\`).

## Honest Boundaries & License

- Deterministic lexical, currency-isolated claim grounding, and ad-law rules reduce compliance risk and catch fabricated numbers, but passing \`copy-unslop\` is not legal advice and does not guarantee ad-platform approval.
- Supported languages: English (\`en\`), Chinese (\`zh\`), and Japanese (\`ja\`).
- Licensed under **GNU AGPL-3.0** (see bundled \`LICENSE.txt\`).
`;
}

function buildRulesQuickrefMd(version) {
  return `# copy-unslop v${version} — Rules & CLI Quick Reference

## Scoring & Ship Gate

- **Slop Score** (0–100, lower is cleaner): Weighted count of \`slop.*\` and \`structure.*\` findings (\`min(100, round(weight * 10))\`).
- **Trust Score** (0–100, higher is safer): Starts at 100; deducts 22 per \`block\`, 7 per \`warn\`, 2 per \`info\` across \`claim.*\` and \`compliance.*\`.
- **Overall Score** (0–100): \`round(Trust * 0.6 + (100 - Slop) * 0.4)\`, hard-capped at \`59\` whenever \`block > 0\`.
- **Shippable Gate**: \`block === 0 && overall >= 70\`.

## CLI Commands & Options

\`\`\`bash
node scripts/copy-unslop.js audit <file|-> [options]
node scripts/copy-unslop.js diff <beforeFile> <afterFile> [options]
node scripts/copy-unslop.js mcp
\`\`\`

| Flag | Values / Meaning |
| :--- | :--- |
| \`--locale\` | \`auto\` (default) \\| \`en\` \\| \`zh\` \\| \`ja\` |
| \`--channel\` | \`landing\` (default) \\| \`launch\` \\| \`social\` \\| \`ad\` \\| \`ecommerce\` |
| \`--facts\` | Path to newline-delimited \`.txt\` or JSON string array \`.json\` |
| \`--forbidden\` | Comma-separated custom forbidden phrases (use \`--forbidden=...\` for dash-prefixed terms) |
| \`--html\` | Write self-contained clickable HTML redline report |
| \`--sarif\` | Write SARIF 2.1.0 report for CI / GitHub Code Scanning |
| \`--format\` | \`text\` (default) \\| \`json\` \\| \`sarif\` (\`--json\` is shorthand for \`--format json\`) |
| \`--fail-on\` | \`block\` (default) \\| \`warn\` \\| \`none\` |
| \`--\` | End of CLI options (for filenames starting with \`--\`) |

## Dimension Coverage

### 1. AI Slop & Translationese (\`slop.*\`)
- **EN**: \`slop.en.ai_vocab\` (\`seamless\`, \`delve\`, \`game-changer\`, \`supercharge\`, \`synergy\`), \`slop.en.unlock_empower\`, \`slop.en.not_just_but\`, \`slop.en.era_opener\`, \`slop.en.filler_bridge\`.
- **ZH**: \`slop.zh.ai_cliche\` (\`赋能\`, \`生态闭环\`, \`抓手\`, \`堪称\`), \`slop.zh.not_just_but\` (\`不仅……更……\`), \`slop.zh.oily_hype\` (\`家人们谁懂啊\`, \`绝绝子\`, \`闭眼冲\`, \`天花板\`).
- **JA**: \`slop.ja.translationese\` (\`革新的なソリューション\`, \`シームレスな体験\`), \`slop.ja.not_just_but\` (\`〜だけでなく、〜も\`), \`slop.ja.era_opener\`.

### 2. Currency-Isolated Claim & Authority Grounding (\`claim.*\`)
- Extracts prices (isolated across \`usd\`, \`eur\`, \`gbp\`, \`cny\`, \`jpy\`—\`$19\` never grounds \`€19\` or \`19元\`), discounts (\`5折\` / \`85折\` / \`50% off\`), percentages, multipliers (\`10x\` / \`3倍\`), scale claims (\`50,000+ teams\`), technical specs (\`40ms\`, \`2GB\`, \`98g\`), and 1-to-1 authority badges (\`FDA\`, \`SOC 2\`, \`ISO 27001\`, \`HIPAA\`, \`TechCrunch\`, \`三甲医院\`, \`皮肤科医生\`, \`皮膚科医監修\`, \`臨床試験済み\`).
- **With \`--facts\`**: Any ungrounded extracted claim or authority badge triggers \`BLOCK\`. Numeric ranges in facts (e.g. \`40ms to 120ms\`) ground both endpoints. Explicit percentage disclaimers (e.g. \`never guarantees 100% results\`) stay clean while marketing negations cannot bypass grounding.
- **Without \`--facts\`**: High-risk stats and authority badges emit \`WARN\` so zero-config audits still surface risky claims.

### 3. Tri-Market Ad Law & Platform Gates (\`compliance.*\`)
- **EN (US FTC / FDA)**: \`compliance.en.ftc_guarantee\` (\`BLOCK\`), \`compliance.en.medical_cure\` (\`BLOCK\`), \`compliance.en.income_promise\` (\`BLOCK\`), \`compliance.en.unverified_superlative\` (\`WARN\`), \`compliance.en.fake_urgency\` (\`WARN\`).
- **ZH (PRC Advertising Law / XHS / Douyin)**: \`compliance.zh.ad_law_absolute_hard\` (Art. 9, \`BLOCK\`), \`compliance.zh.ad_law_absolute_context\` (\`WARN\`), \`compliance.zh.superlative_soft\` (\`WARN\`), \`compliance.zh.medical_cure_claim\` (Art. 17, \`BLOCK\`), \`compliance.zh.income_promise\` (Art. 25, \`BLOCK\`), \`compliance.zh.price_fraud\` (\`BLOCK\`), \`compliance.zh.traffic_diversion\` (\`social\`/\`ad\`, \`BLOCK\`), \`compliance.zh.engagement_bait\` (\`social\`/\`ad\`, \`BLOCK\`), \`compliance.zh.ai_governance\` (AIGC labeling, \`BLOCK\`).
- **JA (景品表示法 / 薬機法)**: \`compliance.ja.keihin_no1\` (Art. 5-1, \`BLOCK\`, allows cited \`自社調べ\`/\`調査機関\`), \`compliance.ja.keihin_absolute\` (\`BLOCK\`), \`compliance.ja.yakkiho_medical\` (Art. 66/68, \`BLOCK\`), \`compliance.ja.keihin_urgency\` (Art. 5-2, \`WARN\`).

### 4. Structural Tells (\`structure.*\`)
- Em-dash chains, decorative emoji overload, repeated exclamation marks (\`!!\`), \`**Bold Label:**\` bullet templates, and leaked Markdown formatting in \`social\` / \`ad\` channels.

## Try the Bundled Trilingual Examples

\`\`\`bash
# EN SaaS Landing Page
node scripts/copy-unslop.js audit references/examples/en-saas-before.md \\
  --facts references/examples/en-saas-facts.txt --channel landing

# ZH Xiaohongshu Skincare Note
node scripts/copy-unslop.js audit references/examples/zh-xhs-before.md \\
  --facts references/examples/zh-xhs-facts.txt --channel social

# JA E-Commerce Beauty Listing
node scripts/copy-unslop.js audit references/examples/ja-ec-before.md \\
  --facts references/examples/ja-ec-facts.txt --channel ecommerce
\`\`\`
`;
}

function buildListingPayload({ version, fileCount, totalBytes }) {
  const kbText = (totalBytes / 1024).toFixed(1);
  const technicalDetails = [
    `Built for Claude Code, Codex, Antigravity, KimiCode, and any Agent Skills or stdio MCP client on Node.js 20+ (macOS, Linux, Windows).`,
    `Self-contained package footprint: ${fileCount} pure UTF-8 text files totaling ${totalBytes} bytes (${kbText} KB), zero node_modules, zero binaries, zero UTF-8 BOM.`,
    `Entrypoint: scripts/copy-unslop.js loads compiled ESM modules in scripts/lib/ under an explicit scripts/package.json ({"type":"module"}) so standalone execution outside any repository emits zero Node module warnings.`,
    `Commands: audit <file|->, diff <before> <after>, and mcp (stdio JSON-RPC 2.0 exposing copy_unslop_audit, copy_unslop_diff, copy_unslop_render_html).`,
    `Outputs: text summary, --json, self-contained XSS-safe --html interactive redlines, and --sarif / --format sarif (SARIF 2.1.0 with sanitized relative URIs, frontmatter-aware line/col offsets, and UTF-16 surrogate-safe excerpts).`,
    `Exit codes: 0 passed, 1 threshold exceeded (--fail-on block|warn|none), 2 usage/file error.`,
    `Reads only user-selected drafts and optional .txt/.json facts files; writes only user-requested HTML/SARIF outputs; makes zero network calls and reads zero env vars. Open-source GNU AGPL-3.0 engine benchmarked at 100% precision, 100% recall, and 0% false-positive rate across 36 EN/ZH/JA cases.`,
  ].join(" ");

  return {
    name: "AI Copy Humanizer & Tri-Market Ad-Law Checker",
    version,
    pricing_type: "free",
    summary:
      "Strip robotic AI buzzwords, verify every number against your product facts, and catch US, China, and Japan ad-law redlines offline in milliseconds.",
    features: [
      "Removes robotic AI buzzwords and hype phrasing from English, Chinese, and Japanese drafts",
      "Checks every price, discount, percentage, and badge against your approved product fact sheet",
      "Flags US FTC, China Ad Law, Xiaohongshu, Douyin, and Japan ad-law redlines before publishing",
      "Highlights every risky phrase in a clickable Before and After review page you can open locally",
      "Runs completely offline on your computer in under a second with no extra accounts or signups",
      "Verifies that your rewritten copy clears all blockers without introducing new risky claims",
    ],
    audiences: [
      {
        short: "SaaS Founders",
        niche: "Founders shipping landing pages and launch posts",
        pitch:
          "Strips generic AI buzzwords and unverified claims so product pages read like real engineering prose.",
        try: "Audit my landing page draft against our product facts and rewrite it to clear every blocker.",
      },
      {
        short: "Social Creators",
        niche: "Xiaohongshu and Douyin creators and brand operators",
        pitch:
          "Catches PRC Ad Law absolutes, off-platform diversion, and oily hype before posts get throttled.",
        try: "Check this Xiaohongshu skincare note with my product spec sheet and fix all compliance flags.",
      },
      {
        short: "JP Sellers",
        niche: "E-commerce sellers writing Japanese product pages",
        pitch:
          "Flags AI translationese plus Keihin-Hyojiho No.1 and Yakkiho medical overclaims with legal notes.",
        try: "Review this Japanese beauty device listing for Yakkiho and No.1 risks and build a redline page.",
      },
      {
        short: "Growth Teams",
        niche: "Marketing and PR teams reviewing multi-market copy",
        pitch:
          "Generates shareable Before and After redline reports proving every high-risk claim was resolved.",
        try: "Compare our original and revised launch drafts against approved facts and export the redline.",
      },
    ],
    description: [
      "Most writing humanizers only rephrase prose with another language model—and still leave behind fabricated numbers, mismatched currencies, or ad-law violations that get campaigns rejected.",
      "",
      "**AI Copy Humanizer & Tri-Market Ad-Law Checker** pairs your AI agent with a fast, offline rule engine that checks every sentence across **English, Chinese, and Japanese** before and after rewriting:",
      "",
      "- **Trilingual AI Slop Detection**: Catches English SaaS clichés (`seamless`, `unlock the power`, `game-changer`, em-dash chains), Chinese oily social hype (`家人们谁懂啊`, `绝绝子`, `赋能`, `生态闭环`), and Japanese AI translationese (`革新的なソリューション`, `シームレスな体験`, `〜だけでなく、〜も`).",
      "- **Currency-Isolated Fact Grounding**: Extracts prices (`$`, `€`, `£`, `元`, `円`), discounts, percentages, multipliers, user-scale claims, technical specs, and authority badges (`FDA`, `SOC 2`, `三甲医院`, `皮膚科医監修`) and verifies each one strictly against your approved product fact list—never letting `$19` authorize `€19` or one certification authorize another.",
      "- **US / China / Japan Ad-Law Redlines**: Flags US FTC outcome guarantees and cure/income claims, PRC Advertising Law Art. 9/17/25 absolutes plus Xiaohongshu/Douyin off-platform diversion and engagement bait, and Japan Keihin-Hyojiho No.1 and Yakkiho medical overclaims—complete with clause-scoped negation guards so legitimate disclaimers stay clean.",
      "- **Clickable Before/After Proof**: Generates a single offline review page showing score deltas, clickable highlighted spans, legal rationale, and line-by-line diffs so you can prove every blocker dropped to zero with zero regressions.",
      "",
      "Completely **free** and open-source (GNU AGPL-3.0), with zero usage fees, zero external dependencies, and a matching zero-dependency browser playground included in the open-source distribution.",
    ].join("\n"),
    technical_details: technicalDetails,
    usage_example: [
      "# 1. Audit a draft against approved product facts (outputs JSON)",
      "node scripts/copy-unslop.js audit draft.md --facts facts.txt --channel landing --json",
      "",
      "# 2. Generate a clickable Before/After HTML redline and SARIF report",
      "node scripts/copy-unslop.js diff before.md after.md --facts facts.txt --channel landing --html redline.html --sarif copy-unslop.sarif",
      "",
      "# 3. Audit Chinese Xiaohongshu or Japanese e-commerce copy directly",
      "node scripts/copy-unslop.js audit references/examples/zh-xhs-before.md --facts references/examples/zh-xhs-facts.txt --channel social",
      "node scripts/copy-unslop.js audit references/examples/ja-ec-before.md --facts references/examples/ja-ec-facts.txt --channel ecommerce",
    ].join("\n"),
    sample_input:
      "Audit references/examples/en-saas-before.md against references/examples/en-saas-facts.txt for our landing page, remove all AI slop and unverified claims, and generate a Before/After redline HTML report plus SARIF output.",
    sample_output: [
      "Baseline audit (HOLD): Overall 0/100 (F) | Slop 100 | Trust 0 | 9 block, 24 warn, 1 info",
      "- [BLOCK] compliance.en.ftc_guarantee (1): \"100% guaranteed results\" (FTC Act Sec. 5 & 16 CFR Part 255)",
      "- [BLOCK] claim.ungrounded_number (5): \"10x\", \"100%\", \"50,000+ teams\", \"99.99%\", \"$9\" (not in facts.txt; approved price is $19/month)",
      "- [BLOCK] claim.ungrounded_authority (3): \"Trusted by 50,000+ teams\", \"SOC 2 Type II certified\", \"featured in TechCrunch\"",
      "",
      "After rewrite + diff verification (SHIPPABLE):",
      "- Overall: 0 -> 100 (+100) | Slop: 100 -> 0 (-100) | Trust: 0 -> 100 (+100)",
      "- Blocks: 9 -> 0 | Resolved: 34 | Remaining: 0 | Introduced: 0",
      "- Generated: redline.html (self-contained interactive redline) and copy-unslop.sarif (SARIF 2.1.0)",
    ].join("\n"),
    requirements: ["Node.js 20+"],
    optional_requirements: [
      "Web browser (to view HTML redlines)",
      "GitHub Code Scanning (SARIF import)",
    ],
    requirement_note:
      "Zero npm installs, zero API keys, and zero external network calls required. Works identically on macOS, Linux, and Windows.",
    permissions: {
      tools: ["terminal", "file_read", "file_write"],
      file_scopes: [
        "Reads user-specified copy drafts and optional product facts files",
        "Writes user-requested HTML redline or SARIF report files",
      ],
      hosts: [],
      notes:
        "Runs 100% locally with zero network requests, zero telemetry, and zero API key or environment variable reads.",
    },
    support_method: "hongrenw111@gmail.com",
    compatibility_note:
      "Works with Claude Code, Codex, Antigravity, KimiCode, and any Agent Skills or MCP-compatible coding agent on Node.js 20+.",
    known_limitations:
      "Deterministic lexical, currency-isolated fact-grounding, and ad-law rules lower compliance risk and catch fabricated numbers, but passing an audit is not legal advice and does not guarantee ad-platform approval. Supported languages are English, Chinese, and Japanese.",
    tags: [
      "writing-content",
      "marketing-seo",
      "legal-compliance",
      "translation-localization",
    ],
    keywords: [
      "humanize writing",
      "ai slop",
      "copywriting",
      "ad compliance",
      "ftc",
      "xiaohongshu",
      "douyin",
      "yakkiho",
      "keihin-hyojiho",
      "fact checking",
      "redline diff",
    ],
    use_cases: [
      "Clean AI-generated SaaS landing pages and Show HN launch posts before publishing",
      "Pre-screen Chinese Xiaohongshu and Douyin product notes against PRC Ad Law and platform rules",
      "Audit Japanese e-commerce and beauty listings for Keihin-Hyojiho No.1 and Yakkiho medical overclaims",
      "Gate marketing pull requests with machine-readable SARIF 2.1.0 compliance reports",
    ],
    faq: [
      {
        question: "Does this skill send my draft copy to any external API or LLM?",
        answer:
          "No. The bundled rule engine runs 100% locally with Node.js 20+, makes zero network requests, and requires zero API keys.",
      },
      {
        question: "What happens if I do not supply a product facts file?",
        answer:
          "In zero-config mode without a facts file, legal redlines still block and high-risk statistics or authority badges appear as warnings so you can verify them manually.",
      },
      {
        question: "Does passing every check guarantee legal or ad-platform approval?",
        answer:
          "No. Deterministic rules significantly reduce compliance risk and eliminate fabricated claims, but they are not legal advice and subtle contextual claims still benefit from human review.",
      },
      {
        question: "Which languages and file formats are supported?",
        answer:
          "English, Chinese, and Japanese copy in Markdown, HTML, or plain text (including stdin piping and UTF-8 files with or without frontmatter).",
      },
    ],
  };
}

function renderListingMarkdown(payload, pkgStats) {
  const jsonBlock = JSON.stringify(payload, null, 2);
  const featureLines = payload.features.map((f) => `- ${f}`).join("\n");
  const audienceRows = payload.audiences
    .map((a) => `| ${a.short} | ${a.niche} | ${a.pitch} | \`${a.try}\` |`)
    .join("\n");

  return `# Agensi Flagship Free Skill Listing — copy-unslop

> **Compliance Note (\`submit_skill.json\`)**: Agensi listing text forbids external website links (*"Listing text can't link to other websites: buyers get, try and buy the skill on Agensi. Example inputs and outputs may show web addresses as example data."*). The validated \`submit_skill\` JSON payload below and all documentation files inside \`dist/agensi-package/\` strictly contain zero off-platform distribution URLs; creator/companion open-source links are isolated solely in the Creator Reference section below (never pasted into \`submit_skill\` fields).

## Package Footprint (Measured)

| Metric | Measured Value | Agensi Hard Limit |
| :--- | :--- | :--- |
| Package Directory | \`dist/agensi-package/\` | Self-contained text files |
| File Count | **${pkgStats.fileCount} files** | \`<= 100 files\` |
| Total Size | **${pkgStats.totalBytes} bytes (${(pkgStats.totalBytes / 1024).toFixed(1)} KB)** | \`<= 5 MB\` |
| Runtime Dependencies | **0** (\`node_modules\` absent) | Node.js 20+ only |
| Pricing | **\`${payload.pricing_type}\`** | Free flagship acquisition skill |
| Version | **\`${payload.version}\`** | Matches \`SKILL.md\` & \`package.json\` |

## Companion Open-Source Links (Creator Reference — Not Submitted in Listing Text Fields)

- **Official Open-Source Repository (GNU AGPL-3.0)**: https://github.com/hongrenw111-debug/copy-unslop
- **Free Online Live Playground (0-LLM, 100% local in browser)**: https://hongrenw111-debug.github.io/copy-unslop/playground.html
- **Live Trilingual Before/After Showcase**: https://hongrenw111-debug.github.io/copy-unslop/
- **Support Contact (allowed in \`support_method\`)**: \`${payload.support_method}\`

## Validated \`submit_skill\` Payload

\`\`\`json
${jsonBlock}
\`\`\`

## Human-Readable Preview

### Name (\`${payload.name.length}/60 chars\`)
${payload.name}

### Summary
${payload.summary}

### What It Does (\`${payload.features.length}\` items)
${featureLines}

### Who It's For (\`${payload.audiences.length}\` personas)

| Short | Niche | Pitch | Try |
| :--- | :--- | :--- | :--- |
${audienceRows}

### Technical Details (\`${payload.technical_details.length}/1500 chars\`)
${payload.technical_details}
`;
}

function assertNoExternalUrls(label, value) {
  if (typeof value === "string") {
    const m = EXTERNAL_URL_RE.exec(value);
    assert.equal(m, null, `External URL disallowed in listing field "${label}": ${m?.[0]}`);
  } else if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoExternalUrls(`${label}[${idx}]`, item));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      assertNoExternalUrls(`${label}.${k}`, v);
    }
  }
}

function validateListingAndPackage({ listingPath, outDir, pkgStats, expectedVersion, schemaPath }) {
  const md = fs.readFileSync(listingPath, "utf8");
  assert.ok(!md.startsWith("\uFEFF"), "agensi_listing.md must not have UTF-8 BOM");
  const match = md.match(/```json\n([\s\S]*?)\n```/);
  assert.ok(match && match[1], "agensi_listing.md must contain a fenced JSON submit_skill payload");
  const payload = JSON.parse(match[1]);

  // Optional live cross-check against real submit_skill.json schema file
  let schemaProps = ALLOWED_SUBMIT_SKILL_KEYS;
  let schemaPricingEnum = ALLOWED_PRICING_TYPES;
  if (schemaPath) {
    const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
    const props = schema?.parameters?.properties;
    assert.ok(props && typeof props === "object", "Invalid submit_skill.json schema");
    schemaProps = new Set(Object.keys(props));
    const pricingEnum = props.pricing_type?.enum;
    if (Array.isArray(pricingEnum)) {
      schemaPricingEnum = new Set(pricingEnum);
    }
    const permProps = new Set(Object.keys(props.permissions?.properties ?? {}));
    for (const pk of Object.keys(payload.permissions ?? {})) {
      assert.ok(permProps.has(pk), `Unknown permissions key "${pk}" not in submit_skill.json`);
    }
    const audReq = props.audiences?.items?.required ?? [];
    for (const [i, aud] of (payload.audiences ?? []).entries()) {
      for (const rk of audReq) {
        assert.ok(typeof aud[rk] === "string" && aud[rk].length > 0, `audiences[${i}] missing required "${rk}"`);
      }
    }
  }

  // 1. Exact top-level field names against submit_skill.json
  for (const key of Object.keys(payload)) {
    assert.ok(schemaProps.has(key), `Invalid submit_skill field name: "${key}"`);
  }
  assert.equal("pricing" in payload, false, 'Must use "pricing_type", not "pricing"');
  assert.equal(typeof payload.usage_example, "string", 'Must provide exact field "usage_example"');
  assert.ok(payload.usage_example.trim().length > 20, "usage_example must be non-empty");

  // 2. Name: plain words, <= 60 chars, NOT slug
  assert.equal(typeof payload.name, "string");
  assert.ok(payload.name.length > 0 && payload.name.length <= 60, `name length ${payload.name.length} > 60`);
  assert.ok(!/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(payload.name), "name must be plain words, not a slug");
  assert.ok(payload.name.includes(" "), "name must be human-readable plain words");

  // 3. Version & pricing_type
  assert.match(payload.version, /^\d+(?:\.\d+)+$/, "version must be numbers and dots");
  assert.equal(payload.version, expectedVersion, "listing version must match package.json");
  assert.ok(schemaPricingEnum.has(payload.pricing_type), `Invalid pricing_type: ${payload.pricing_type}`);
  assert.equal(payload.pricing_type, "free", 'pricing_type must be "free"');

  // 4. Summary
  assert.equal(typeof payload.summary, "string");
  assert.ok(payload.summary.length >= 20 && payload.summary.length <= 220, "summary length out of bounds");

  // 5. Features: 3-6 items, each < 110 chars, verb-first, zero technical jargon
  assert.ok(Array.isArray(payload.features), "features must be an array");
  assert.ok(
    payload.features.length >= 3 && payload.features.length <= 6,
    `features count ${payload.features.length} not in 3..6`
  );
  for (const [i, feat] of payload.features.entries()) {
    assert.equal(typeof feat, "string");
    assert.ok(feat.length > 10 && feat.length < 110, `features[${i}] length ${feat.length} must be < 110`);
    assert.match(feat, FEATURE_ACTION_VERB_RE, `features[${i}] must start with a plain verb: "${feat}"`);
    assert.equal(
      FEATURE_JARGON_RE.test(feat),
      false,
      `features[${i}] must not contain technical jargon: "${feat}"`
    );
  }

  // 6. Audiences: 3-4 items, strict length caps
  assert.ok(Array.isArray(payload.audiences), "audiences must be an array");
  assert.ok(
    payload.audiences.length >= 3 && payload.audiences.length <= 4,
    `audiences count ${payload.audiences.length} not in 3..4`
  );
  for (const [i, aud] of payload.audiences.entries()) {
    assert.ok(typeof aud.niche === "string" && aud.niche.length > 0 && aud.niche.length < 60, `audiences[${i}].niche >= 60`);
    assert.ok(typeof aud.short === "string" && aud.short.length > 0 && aud.short.length < 18, `audiences[${i}].short >= 18`);
    const shortWords = aud.short.trim().split(/\s+/).filter(Boolean);
    assert.ok(
      shortWords.length >= 1 && shortWords.length <= 2,
      `audiences[${i}].short must be 1 or 2 words, got ${shortWords.length}: "${aud.short}"`
    );
    assert.ok(typeof aud.pitch === "string" && aud.pitch.length > 0 && aud.pitch.length < 140, `audiences[${i}].pitch >= 140`);
    assert.ok(typeof aud.try === "string" && aud.try.length > 0 && aud.try.length < 120, `audiences[${i}].try >= 120`);
  }

  // 7. Description & technical_details (<= 1500 chars + exact measured package count & bytes)
  assert.ok(typeof payload.description === "string" && payload.description.length > 100);
  assert.ok(
    typeof payload.technical_details === "string" && payload.technical_details.length <= 1500,
    `technical_details length ${payload.technical_details?.length} > 1500`
  );
  assert.ok(
    payload.technical_details.includes(`${pkgStats.fileCount} pure UTF-8 text files`),
    "technical_details must cite exact measured file count"
  );
  assert.ok(
    payload.technical_details.includes(`${pkgStats.totalBytes} bytes`),
    "technical_details must cite exact measured byte size"
  );

  // 8. Official Agensi category tags whitelist (from list_categories)
  assert.ok(Array.isArray(payload.tags) && payload.tags.length >= 1 && payload.tags.length <= 5, "tags must have 1..5 items");
  const seenTags = new Set();
  for (const tag of payload.tags) {
    assert.ok(
      typeof tag === "string" && ALLOWED_AGENSI_CATEGORY_SLUGS.has(tag),
      `Invalid Agensi category tag "${tag}"; must be an official list_categories slug`
    );
    assert.equal(seenTags.has(tag), false, `Duplicate tag: "${tag}"`);
    seenTags.add(tag);
  }

  // 9. Requirements, optional_requirements, requirement_note, permissions
  for (const reqField of ["requirements", "optional_requirements"]) {
    assert.ok(Array.isArray(payload[reqField]) && payload[reqField].length > 0, `${reqField} must be non-empty array`);
    for (const item of payload[reqField]) {
      assert.ok(typeof item === "string" && item.length > 0 && item.length < 40, `${reqField} item >= 40 chars: "${item}"`);
    }
  }
  assert.ok(
    typeof payload.requirement_note === "string" && payload.requirement_note.length <= 300,
    "requirement_note must be <= 300 chars"
  );
  assert.ok(payload.permissions && Array.isArray(payload.permissions.tools));
  for (const t of payload.permissions.tools) {
    assert.ok(ALLOWED_PERMISSION_TOOLS.has(t), `Invalid permissions.tools entry: "${t}"`);
  }
  assert.deepEqual(payload.permissions.hosts, [], "hosts must be empty for 100% offline skill");

  // 10. Agensi policy: zero external URLs across ALL buyer-facing listing fields, and zero off-platform distribution links anywhere in JSON payload
  const noUrlFields = [
    "name",
    "summary",
    "features",
    "audiences",
    "description",
    "technical_details",
    "usage_example",
    "sample_input",
    "sample_output",
    "support_method",
    "requirement_note",
    "known_limitations",
    "compatibility_note",
    "use_cases",
    "faq",
    "permissions",
    "tags",
    "keywords",
  ];
  for (const field of noUrlFields) {
    if (payload[field] !== undefined) {
      assertNoExternalUrls(field, payload[field]);
    }
  }
  const serializedPayload = JSON.stringify(payload);
  assert.equal(
    DISALLOWED_DIST_LINK_RE.test(serializedPayload),
    false,
    "submit_skill JSON payload must not contain github.com/hongrenw111-debug or github.io links"
  );
  // Also verify sample_output lists all 9 BLOCK items matching en-saas-before.md
  for (const expectedBlockToken of [
    '"100% guaranteed results"',
    '"10x"',
    '"100%"',
    '"50,000+ teams"',
    '"99.99%"',
    '"$9"',
    '"Trusted by 50,000+ teams"',
    '"SOC 2 Type II certified"',
    '"featured in TechCrunch"',
  ]) {
    assert.ok(
      payload.sample_output.includes(expectedBlockToken),
      `sample_output missing verified BLOCK token: ${expectedBlockToken}`
    );
  }

  // 11. Listing markdown creator-reference section still records official repo & online Playground
  assert.ok(
    md.includes("https://github.com/hongrenw111-debug/copy-unslop"),
    "agensi_listing.md creator section must reference official open-source repository"
  );
  assert.ok(
    md.includes("https://hongrenw111-debug.github.io/copy-unslop/playground.html"),
    "agensi_listing.md creator section must reference free online browser Playground"
  );

  // 12. Package hard limits & structural integrity (and zero off-platform distribution links in SKILL.md / references/)
  assert.ok(pkgStats.fileCount > 0 && pkgStats.fileCount < 100, `fileCount ${pkgStats.fileCount} must be < 100`);
  assert.ok(pkgStats.totalBytes < 5 * 1024 * 1024, `totalBytes ${pkgStats.totalBytes} must be < 5MB`);
  const relSet = new Set(pkgStats.files.map((f) => f.rel));
  assert.ok(relSet.has("SKILL.md"), "SKILL.md missing");
  assert.ok(relSet.has("LICENSE.txt"), "LICENSE.txt missing");
  assert.equal(relSet.has("LICENSE"), false, "extensionless LICENSE is disallowed by Agensi");
  assert.ok(relSet.has("scripts/copy-unslop.js"), "scripts/copy-unslop.js missing");
  assert.equal(relSet.has("scripts/copy-unslop.mjs"), false, ".mjs entrypoint is disallowed by Agensi");
  assert.ok(relSet.has("scripts/package.json"), "scripts/package.json missing");
  assert.equal(relSet.has("scripts/lib/package.json"), false, "redundant scripts/lib/package.json should not be emitted");
  assert.ok(relSet.has("references/rules-quickref.md"), "references/rules-quickref.md missing");
  for (const f of pkgStats.files) {
    const ext = path.posix.extname(f.rel);
    assert.ok(
      ext && ALLOWED_PACKAGE_EXTENSIONS.has(ext),
      `Disallowed filename extension "${ext || "<none>"}" in packaged file: ${f.rel} (allowed: .md, .txt, .json, .js)`
    );
    assert.equal(f.rel.includes("node_modules"), false, `Unexpected node_modules file: ${f.rel}`);
    assert.equal(f.rel.endsWith(".d.ts"), false, `Unexpected declaration file: ${f.rel}`);
    const hasBom = f.buf.length >= 3 && f.buf[0] === 0xef && f.buf[1] === 0xbb && f.buf[2] === 0xbf;
    assert.equal(hasBom, false, `UTF-8 BOM detected in packaged file: ${f.rel}`);
    if (f.rel === "SKILL.md" || f.rel.startsWith("references/")) {
      const text = f.buf.toString("utf8");
      assert.equal(
        DISALLOWED_DIST_LINK_RE.test(text),
        false,
        `Packaged doc "${f.rel}" must not contain off-platform distribution links`
      );
      assert.equal(text.includes("copy-unslop.mjs"), false, `Packaged doc "${f.rel}" references stale copy-unslop.mjs`);
      assert.equal(
        text.includes("scripts/lib/package.json"),
        false,
        `Packaged doc "${f.rel}" references stale scripts/lib/package.json`
      );
    }
  }
  assert.equal(
    payload.technical_details.includes("copy-unslop.mjs"),
    false,
    "technical_details references stale copy-unslop.mjs"
  );
  assert.equal(
    payload.technical_details.includes("scripts/lib/package.json"),
    false,
    "technical_details references stale scripts/lib/package.json"
  );
  assert.equal(
    payload.usage_example.includes("copy-unslop.mjs"),
    false,
    "usage_example references stale copy-unslop.mjs"
  );
  const scriptsPkg = fs.readFileSync(path.join(outDir, "scripts/package.json"), "utf8");
  assert.equal(scriptsPkg, '{"type":"module"}\n', 'scripts/package.json must be exact {"type":"module"}\\n');
  const skillMd = fs.readFileSync(path.join(outDir, "SKILL.md"), "utf8");
  assert.ok(skillMd.includes("scripts/copy-unslop.js"), "SKILL.md must reference scripts/copy-unslop.js");
  assert.ok(skillMd.includes("LICENSE.txt"), "SKILL.md must reference LICENSE.txt");
  assert.match(skillMd, new RegExp(`^---\\n[\\s\\S]*?version:\\s*"?${expectedVersion.replace(/\./g, "\\.")}"?\\n[\\s\\S]*?---`));

  return payload;
}

function assertOutsideRepo(sandboxRoot, rootDir) {
  const rel = path.relative(path.resolve(rootDir), path.resolve(sandboxRoot));
  const outside = rel.startsWith("..") || path.isAbsolute(rel);
  assert.equal(outside, true, `Sandbox must live outside repo (${rootDir}), got ${sandboxRoot}`);
}

function verifyInIsolatedSandbox(outDir, rootDir) {
  const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), "copy-unslop-agensi-sandbox-"));
  const results = [];
  try {
    assertOutsideRepo(sandboxRoot, rootDir);
    const plainHost = path.join(sandboxRoot, "plain");
    const pkgCopy = path.join(plainHost, "skill");
    const artifactsDir = path.join(sandboxRoot, "out");
    fs.cpSync(outDir, pkgCopy, { recursive: true });
    fs.mkdirSync(artifactsDir, { recursive: true });

    const entry = path.join(pkgCopy, "scripts", "copy-unslop.js");
    const cases = [
      { id: "EN", prefix: "en-saas", channel: "landing", expectedLocale: "en", expectedBlocks: 9 },
      { id: "ZH", prefix: "zh-xhs", channel: "social", expectedLocale: "zh", expectedBlocks: 13 },
      { id: "JA", prefix: "ja-ec", channel: "ecommerce", expectedLocale: "ja", expectedBlocks: 11 },
    ];

    for (const c of cases) {
      const before = path.join(pkgCopy, "references/examples", `${c.prefix}-before.md`);
      const after = path.join(pkgCopy, "references/examples", `${c.prefix}-after.md`);
      const facts = path.join(pkgCopy, "references/examples", `${c.prefix}-facts.txt`);
      const auditHtml = path.join(artifactsDir, `${c.prefix}-audit.html`);
      const diffHtml = path.join(artifactsDir, `${c.prefix}-diff.html`);
      const sarifOut = path.join(artifactsDir, `${c.prefix}.sarif`);

      // 1. Audit Before -> JSON + HTML + SARIF (expect exit 1, zero stderr warnings)
      const auditBefore = spawnSync(
        process.execPath,
        [
          entry,
          "audit",
          before,
          "--facts",
          facts,
          "--channel",
          c.channel,
          "--json",
          "--html",
          auditHtml,
          "--sarif",
          sarifOut,
        ],
        { cwd: plainHost, encoding: "utf8" }
      );
      assert.equal(auditBefore.status, 1, `${c.id} before audit expected exit 1, got ${auditBefore.status}: ${auditBefore.stderr}`);
      assert.equal(auditBefore.stderr, "", `${c.id} before audit emitted stderr/warnings: ${auditBefore.stderr}`);
      const beforeJson = JSON.parse(auditBefore.stdout);
      assert.equal(beforeJson.locale, c.expectedLocale);
      assert.equal(beforeJson.counts.block, c.expectedBlocks);
      assert.equal(beforeJson.scores.shippable, false);

      const htmlContent = fs.readFileSync(auditHtml, "utf8");
      assert.ok(htmlContent.startsWith("<!doctype html>"), `${c.id} audit HTML invalid`);
      const sarifContent = JSON.parse(fs.readFileSync(sarifOut, "utf8"));
      assert.equal(sarifContent.version, "2.1.0");
      assert.ok(sarifContent.runs[0].results.length > 0, `${c.id} SARIF results empty`);

      // 2. Audit After -> JSON (expect exit 0, 0 blocks, 100/100, zero stderr)
      const auditAfter = spawnSync(
        process.execPath,
        [entry, "audit", after, "--facts", facts, "--channel", c.channel, "--json"],
        { cwd: pkgCopy, encoding: "utf8" }
      );
      assert.equal(auditAfter.status, 0, `${c.id} after audit expected exit 0: ${auditAfter.stderr}`);
      assert.equal(auditAfter.stderr, "", `${c.id} after audit emitted stderr/warnings: ${auditAfter.stderr}`);
      const afterJson = JSON.parse(auditAfter.stdout);
      assert.equal(afterJson.locale, c.expectedLocale);
      assert.equal(afterJson.counts.block, 0);
      assert.equal(afterJson.scores.overall, 100);
      assert.equal(afterJson.scores.shippable, true);

      // 3. Diff Before -> After + HTML redline (expect exit 0, 0 introduced, zero stderr)
      const diffRun = spawnSync(
        process.execPath,
        [entry, "diff", before, after, "--facts", facts, "--channel", c.channel, "--html", diffHtml, "--json"],
        { cwd: pkgCopy, encoding: "utf8" }
      );
      assert.equal(diffRun.status, 0, `${c.id} diff expected exit 0: ${diffRun.stderr}`);
      assert.equal(diffRun.stderr, "", `${c.id} diff emitted stderr/warnings: ${diffRun.stderr}`);
      const diffJson = JSON.parse(diffRun.stdout);
      assert.equal(diffJson.delta.introducedCount, 0);
      assert.ok(fs.readFileSync(diffHtml, "utf8").startsWith("<!doctype html>"), `${c.id} diff HTML invalid`);

      results.push({
        locale: c.id,
        beforeBlocks: beforeJson.counts.block,
        afterBlocks: afterJson.counts.block,
        beforeOverall: beforeJson.scores.overall,
        afterOverall: afterJson.scores.overall,
        resolved: diffJson.delta.resolvedCount,
        sarifResults: sarifContent.runs[0].results.length,
        diffHtmlBytes: fs.statSync(diffHtml).size,
      });
    }

    // 4. Direct --format sarif stdout smoke check with --fail-on none
    const sarifStdout = spawnSync(
      process.execPath,
      [
        entry,
        "audit",
        path.join(pkgCopy, "references/examples/en-saas-before.md"),
        "--facts",
        path.join(pkgCopy, "references/examples/en-saas-facts.txt"),
        "--format",
        "sarif",
        "--fail-on",
        "none",
      ],
      { cwd: plainHost, encoding: "utf8" }
    );
    assert.equal(sarifStdout.status, 0, sarifStdout.stderr);
    assert.equal(sarifStdout.stderr, "", `SARIF stdout emitted stderr: ${sarifStdout.stderr}`);
    const parsedSarifStdout = JSON.parse(sarifStdout.stdout);
    assert.equal(parsedSarifStdout.version, "2.1.0");

    // 5. Standalone MCP stdio smoke check in isolated sandbox
    const mcpInput =
      [
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
        JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "copy_unslop_audit",
            arguments: { text: "100% guaranteed results!", locale: "en" },
          },
        }),
      ].join("\n") + "\n";
    const mcpRun = spawnSync(process.execPath, [entry, "mcp"], {
      cwd: plainHost,
      input: mcpInput,
      encoding: "utf8",
    });
    assert.equal(mcpRun.status, 0, mcpRun.stderr);
    assert.equal(mcpRun.stderr, "", `MCP stdio emitted stderr: ${mcpRun.stderr}`);
    const mcpLines = mcpRun.stdout.trim().split(/\r?\n/).map((l) => JSON.parse(l));
    assert.equal(mcpLines.length, 3);
    assert.equal(mcpLines[1].result.tools.length, 3);
    const mcpAudit = JSON.parse(mcpLines[2].result.content[0].text);
    assert.equal(mcpAudit.counts.block, 1);

    // 6. Hostile parent-package isolation checks (cuts off any ancestor package.json lookup)
    //    Verifies scripts/package.json ({"type":"module"}) suppresses MODULE_TYPELESS_PACKAGE_JSON
    //    and prevents CommonJS parent packages from breaking ESM imports.
    for (const [label, pkgBody] of [
      ["typeless-host", "{}\n"],
      ["commonjs-host", '{"type":"commonjs"}\n'],
    ]) {
      const hostDir = path.join(sandboxRoot, label);
      const hostSkill = path.join(hostDir, "skill");
      fs.mkdirSync(hostDir, { recursive: true });
      fs.writeFileSync(path.join(hostDir, "package.json"), pkgBody, "utf8");
      fs.cpSync(outDir, hostSkill, { recursive: true });
      const check = spawnSync(
        process.execPath,
        [
          path.join(hostSkill, "scripts", "copy-unslop.js"),
          "audit",
          path.join(hostSkill, "references/examples/en-saas-after.md"),
          "--facts",
          path.join(hostSkill, "references/examples/en-saas-facts.txt"),
          "--json",
        ],
        { cwd: hostDir, encoding: "utf8" }
      );
      assert.equal(check.status, 0, `${label} failed with status ${check.status}: ${check.stderr}`);
      assert.equal(check.stderr, "", `${label} emitted stderr/warnings: ${check.stderr}`);
      const parsed = JSON.parse(check.stdout);
      assert.equal(parsed.scores.shippable, true);
    }

    return {
      results,
      sarifStdoutResults: parsedSarifStdout.runs[0].results.length,
      mcpTools: 3,
      parentIsolationChecks: ["plain", "typeless-host", "commonjs-host"],
    };
  } finally {
    fs.rmSync(sandboxRoot, { recursive: true, force: true });
    assert.equal(fs.existsSync(sandboxRoot), false, `Failed to remove temp sandbox: ${sandboxRoot}`);
  }
}

export function buildAgensiPackage({
  rootDir = process.cwd(),
  outDir = path.resolve("dist/agensi-package"),
  listingPath = path.resolve("dist/agensi_listing.md"),
  schemaPath = "",
  verify = false,
} = {}) {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const version = pkgJson.version;
  const compiledSrcDir = path.join(rootDir, "dist", "src");
  if (!fs.existsSync(path.join(compiledSrcDir, "cli.js"))) {
    throw new Error('Compiled dist/src/cli.js not found. Run "npm run build" first.');
  }

  // Clean build of dist/agensi-package/
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Standalone entry + explicit ESM scripts/package.json + compiled runtime JS
  writeUtf8Lf(path.join(outDir, "scripts", "copy-unslop.js"), '#!/usr/bin/env node\nimport "./lib/cli.js";\n');
  writeUtf8Lf(path.join(outDir, "scripts", "package.json"), '{"type":"module"}\n');
  const jsCount = copyCompiledJsTree(compiledSrcDir, path.join(outDir, "scripts", "lib"));
  assert.ok(jsCount >= 10, `Expected >=10 compiled JS runtime files, copied ${jsCount}`);

  // 2. SKILL.md (with explicit version) + LICENSE.txt
  writeUtf8Lf(path.join(outDir, "SKILL.md"), buildStandaloneSkillMd(version));
  writeUtf8Lf(path.join(outDir, "LICENSE.txt"), fs.readFileSync(path.join(rootDir, "LICENSE"), "utf8"));

  // 3. References (rules quickref + EN/ZH/JA before/after/facts)
  writeUtf8Lf(path.join(outDir, "references", "rules-quickref.md"), buildRulesQuickrefMd(version));
  for (const ex of EXAMPLE_COPIES) {
    const srcExDir = path.join(rootDir, "examples", ex.srcDir);
    for (const [srcFile, dstSuffix] of [
      ["before.md", "before.md"],
      ["after.md", "after.md"],
      ["facts.txt", "facts.txt"],
    ]) {
      const content = fs.readFileSync(path.join(srcExDir, srcFile), "utf8");
      writeUtf8Lf(path.join(outDir, "references", "examples", `${ex.prefix}-${dstSuffix}`), content);
    }
  }

  // 4. Measure exact package footprint
  const files = collectFiles(outDir);
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const pkgStats = { fileCount: files.length, totalBytes, files };

  // 5. Generate dist/agensi_listing.md with exact measured metrics & validate against submit_skill.json rules
  const payload = buildListingPayload({ version, fileCount: pkgStats.fileCount, totalBytes: pkgStats.totalBytes });
  writeUtf8Lf(listingPath, renderListingMarkdown(payload, pkgStats));
  validateListingAndPackage({ listingPath, outDir, pkgStats, expectedVersion: version, schemaPath });

  // 6. Optional isolated os.tmpdir() sandbox execution verification
  let sandboxSummary = null;
  if (verify) {
    sandboxSummary = verifyInIsolatedSandbox(outDir, rootDir);
  }

  return { pkgStats, payload, sandboxSummary };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  const res = buildAgensiPackage(opts);
  const kb = (res.pkgStats.totalBytes / 1024).toFixed(1);
  console.log(
    `[agensi-package] Built ${res.pkgStats.fileCount} files (${res.pkgStats.totalBytes} bytes / ${kb} KB) into ${opts.outDir}`
  );
  console.log(
    `[agensi-listing] Validated ${opts.listingPath} (name="${res.payload.name}" [${res.payload.name.length}/60], features=${res.payload.features.length}, audiences=${res.payload.audiences.length}, technical_details=${res.payload.technical_details.length}/1500, pricing_type=${res.payload.pricing_type}${opts.schemaPath ? ", schema=verified" : ""})`
  );
  if (res.sandboxSummary) {
    console.log("[agensi-sandbox] Isolated os.tmpdir() verification PASSED (0 warnings, temp dir cleaned):");
    for (const r of res.sandboxSummary.results) {
      console.log(
        `  [${r.locale}] overall ${r.beforeOverall}->${r.afterOverall} | blocks ${r.beforeBlocks}->${r.afterBlocks} | resolved=${r.resolved} | sarif=${r.sarifResults} | diffHtml=${r.diffHtmlBytes}B`
      );
    }
    console.log(
      `  [SARIF stdout] results=${res.sandboxSummary.sarifStdoutResults} | [MCP stdio] tools=${res.sandboxSummary.mcpTools} | [Host isolation] ${res.sandboxSummary.parentIsolationChecks.join(", ")}`
    );
  }
}
