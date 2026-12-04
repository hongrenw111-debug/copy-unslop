# copy-unslop

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

**Deterministic AI-slop, claim-grounding, and tri-market ad-law linter (EN / ZH / JA) with Before/After interactive HTML redlines, MCP server, and Agent Skill.**

`copy-unslop` audits landing pages, launch posts, social copy, and e-commerce listings in under 50ms with zero runtime dependencies and zero LLM calls. It catches AI buzzwords, em-dash spam, fabricated numbers, unverified endorsements, and legal redlines across US FTC, PRC Advertising Law / Xiaohongshu / Douyin, and Japan Keihin-Hyojiho / Yakkiho. Then it emits a self-contained HTML redline report so humans and agents verify every rewrite before publishing.

## Measured Before / After Showcase

Generated directly from `examples/` via `npm run showcase`:

| Case | Locale & Channel | Overall | AI Slop | Trust | Blocks | Resolved |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| [TraceBox Log Search](examples/rendered/01-en-saas-landing.html) | `en` / `landing` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `9 -> 0` | `34` |
| [Ceramide Soothing Cream](examples/rendered/02-zh-xhs-skincare.html) | `zh` / `social` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `13 -> 0` | `26` |
| [Lumina Mini Beauty Device](examples/rendered/03-ja-ec-beauty.html) | `ja` / `ecommerce` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `11 -> 0` | `22` |
| [CronDiff Show HN Post](examples/rendered/04-en-hn-launch.html) | `en` / `launch` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `7 -> 0` | `28` |

Open [`examples/rendered/index.html`](examples/rendered/index.html) locally in any browser, explore the **[Live Interactive Showcase](https://hongrenw111-debug.github.io/copy-unslop/)**, or paste your own EN / ZH / JA copy directly in the **[Zero-Dependency Browser Playground](https://hongrenw111-debug.github.io/copy-unslop/playground.html)** (100% local in-browser execution, zero external CDN, zero API keys).

## Measured 36-Case Trilingual Benchmark

Run `npm run bench` to reproduce against [`bench/corpus.json`](bench/corpus.json) (18 hard-violation positive cases + 18 boundary-trap compliant negative cases across EN / ZH / JA):

- **Precision / Recall / F1**: `100%` / `100%` / `100%` (`0%` false-positive rate, `100%` locale auto-detection accuracy)
- **Latency (360 runs)**: `p50 = 0.043ms`, `p95 = 0.104ms`, `p99 = 0.253ms`

## What It Checks (0-LLM Pure Engine)

1. **AI Slop & Translationese (`slop.*`)**: EN SaaS buzzwords (`seamless`, `unlock the power`, `game-changer`, `not just X, but Y`), ZH oily hype (`家人们谁懂啊`, `绝绝子`, `赋能`, `闭环`), and JA AI translationese (`革新的なソリューション`, `シームレスな体験`, `〜だけでなく、〜も`).
2. **Claim & Fact Grounding (`claim.*`)**: Extracts prices, discounts, percentages, multipliers (`10x` / `3倍`), customer scale claims (`12,000+ engineering teams`), technical specs, and authority badges (`FDA approved`, `三甲医院`, `皮膚科医監修`). With `--facts <file>`, ungrounded numbers and endorsements trigger `BLOCK`. Without `--facts`, high-risk stats trigger `WARN`.
3. **Tri-Market Ad Law & Platform Gates (`compliance.*`)**:
   - **EN**: FTC outcome guarantees, medical cure claims, earnings promises, unverified `#1` superlatives, fake countdown urgency.
   - **ZH**: PRC Advertising Law Art. 9/17/25, price fraud, Xiaohongshu / Douyin traffic diversion (`加VX`) and engagement bait, AIGC labeling governance.
   - **JA**: 景品表示法 No.1 / absolute guarantee / fake urgency and 薬機法 medical cure overclaims.
   - Includes negation lookback and calibrated context allow-windows (so `5.4支持`, `头梁一折`, `第1步`, `never guarantees 100% results`, and cited `自社調べ※` do not false-positive).
4. **Structural Tells (`structure.*`)**: Em-dash chains, decorative emoji overload, repeated exclamation marks, `**Bold Label:**` bullet templates, and leaked Markdown in social/ad copy.

## Quick Start

Requires Node.js `>= 20`. Zero runtime npm dependencies.

```bash
git clone https://github.com/hongrenw111-debug/copy-unslop.git
cd copy-unslop
npm install
npm run check
npm run showcase
```

### CLI Usage

```bash
# Audit a Markdown, plain text, or HTML landing page
node dist/src/cli.js audit examples/01-en-saas-landing/before.md \
  --facts examples/01-en-saas-landing/facts.txt \
  --channel landing

# Generate a Before/After interactive HTML redline diff
node dist/src/cli.js diff \
  examples/01-en-saas-landing/before.md \
  examples/01-en-saas-landing/after.md \
  --facts examples/01-en-saas-landing/facts.txt \
  --html out/redline.html

# Machine-readable JSON or SARIF 2.1.0 output for CI / GitHub Code Scanning (exit 0 pass, exit 1 threshold exceeded, exit 2 error)
node dist/src/cli.js audit draft.md --facts facts.txt --fail-on block --json
node dist/src/cli.js audit draft.md --facts facts.txt --sarif copy-unslop.sarif --format sarif
```

### GitHub Action (Zero Runtime Dependencies)

Use the bundled [`action.yml`](action.yml) in any workflow to gate marketing PRs and optionally upload SARIF 2.1.0 results to GitHub Code Scanning:

```yaml
- uses: hongrenw111-debug/copy-unslop@main
  with:
    file: docs/landing.md
    facts: docs/facts.txt
    channel: landing
    fail-on: block
    sarif-file: copy-unslop.sarif
    upload-sarif: "true"
```

### Install as Agent Skill / Plugin / MCP Server

- **Claude Code**: `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` are bundled at repo root.
- **Codex / Antigravity / KimiCode**: Copy `skills/copy-unslop` into your skills directory (e.g. `.agents/skills/copy-unslop`).
- **MCP Server (stdio)**:

```json
{
  "mcpServers": {
    "copy-unslop": {
      "command": "node",
      "args": ["<path-to-copy-unslop>/dist/src/cli.js", "mcp"]
    }
  }
}
```

Exposed MCP tools: `copy_unslop_audit`, `copy_unslop_diff`, `copy_unslop_render_html`.

## Architecture & Verification

Strict DAG enforced by `scripts/check-boundaries.mjs`:

```text
domain (types)
  ├── ingest (HTML/MD normalization, EN/ZH/JA detection)
  ├── rules  (slop-rules, compliance-rules, claim-grounding)
  ├── report (XSS-safe single-file interactive HTML)
  └── engine (audit, LCS diff) -> mcp -> cli
```

Run `npm run check` to execute TypeScript strict checking, import boundary + privacy leak enforcement, production build, and Node built-in tests against compiled `dist/`.

## Honest Boundaries

- Deterministic regex and whitelist verification lowers compliance risk and catches fabricated numbers, but passing `copy-unslop` is not legal advice and does not guarantee ad-platform approval.
- Subtle semantic exaggeration without numeric or lexical cues still requires human review or an LLM critique step.
- Supported locales are `en`, `zh`, and `ja`.

## License

Licensed under **GNU AGPL-3.0** (see [LICENSE](LICENSE)). Free to use, study, modify, and self-host under AGPL-3.0 terms (including copyleft source disclosure for network/SaaS services). For closed-source commercial embedding or proprietary SaaS licensing without AGPL-3.0 copyleft obligations, contact `hongrenw111@gmail.com` for a commercial dual license.
