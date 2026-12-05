---
name: copy-unslop
version: 1.0.0
description: Audit and rewrite AI-slop landing pages, launch posts, social copy, and ads across English, Chinese, and Japanese using deterministic slop, fact-grounding, and ad-law gates, then generate a Before/After interactive HTML redline report.
---

# copy-unslop

Use this skill whenever the user asks to remove AI tone, polish a landing page, audit ad compliance, fact-check marketing copy, or generate a Before/After copy redline.

## Workflow

Do not eyeball copy quality or invent replacement stats. Always run the deterministic engine before and after rewriting.

### 1. Run baseline audit

Prefer the bundled MCP tools (`copy_unslop_audit`, `copy_unslop_diff`, `copy_unslop_render_html`) when the MCP server is mounted. Otherwise invoke the local CLI binary from the repository root (`node dist/src/cli.js`, or `copy-unslop` if installed globally):

```bash
node dist/src/cli.js audit <input-file> --channel <landing|launch|social|ad|ecommerce> --json
```

If the user provided a product spec sheet, pricing page, or verified bullet list, save one fact per line into `facts.txt` and pass `--facts facts.txt`.

### 2. Read every finding before editing

Separate the issues into three buckets:

- **Blockers (`compliance.*`, `claim.ungrounded_*`)**: Legal redlines (PRC Advertising Law, FTC substantiation, Japan Keihin-Hyojiho / Yakkiho) and unverified numbers or endorsements. Delete fabricated figures or replace them only with lines present in `facts.txt`.
- **AI Slop (`slop.*`)**: Generic buzzwords, oily social hype, AI translationese, and "not just X, but Y" rhetorical templates. Replace with literal verbs, specific user scenarios, and plain product mechanics.
- **Structure (`structure.*`)**: Long-dash chains, decorative emoji overload, repeated exclamation marks, `**Label:**` bullet templates, or leaked Markdown in social/ad channels.

### 3. Rewrite without inventing facts

Follow these hard rules while rewriting:

1. Never invent new percentages, prices, customer counts, awards, or doctor/press endorsements.
2. Keep sentences short and concrete. One claim per sentence.
3. Match the target market register:
   - **EN**: Concrete developer/buyer prose. No "seamless", "unlock", "game-changer", or em-dash chains.
   - **ZH**: Natural review or product prose. No "家人们谁懂啊/绝绝子/赋能/闭环" and no《广告法》第九条 absolute claims.
   - **JA**: Natural Japanese business or EC prose. No translationese ("革新的なソリューション/シームレスな体験/〜だけでなく〜も") and no unsubstantiated 景品表示法 No.1 or 薬機法 medical cure claims.

### 4. Prove the rewrite with a Before/After redline

Save the rewritten draft and run `copy_unslop_diff` + `copy_unslop_render_html` (or the CLI equivalent):

```bash
node dist/src/cli.js diff <before-file> <after-file> --facts facts.txt --channel <channel> --html redline.html
```

Confirm in the CLI output that:

- `Blocks` dropped to `0`.
- `Slop` dropped cleanly and `Overall` meets `>= 70` (`SHIPPABLE`).
- `Introduced` findings count is `0` (the rewrite did not add new slop or compliance regressions).

Deliver both the rewritten copy and the generated `redline.html` path.
