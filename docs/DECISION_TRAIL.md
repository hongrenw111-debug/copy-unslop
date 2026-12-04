# Decision Trail (Poteto Mode)

## Goal

Build `copy-unslop`, a lean, zero-runtime-dependency deterministic AI-slop, claim-grounding, and tri-market ad-law linter (EN / ZH / JA) with interactive Before/After HTML redline diffs, an MCP stdio server, and cross-agent Skill packaging.

## Throughput Checkpoint

- **Blocking first steps**: Lock `src/domain/types.ts`, install dev dependencies (`typescript`, `@types/node`), verify `tsc --noEmit` and `scripts/check-boundaries.mjs`.
- **Independent workstreams**: `src/ingest`, `src/rules` (`slop`, `compliance`, `claim-grounding`), `src/report/html.ts`, `examples/`, and agent plugin manifests live in disjoint directories behind `src/domain/types.ts`.
- **Shared mutable state**: Single local repo; build and verify core engine units sequentially, then run an independent adversarial `interrogate` subagent to attack the real built artifact with zero shared edits.
- **Smallest safe decomposition**: Zero runtime dependencies, Node 20+ native `node:test` running against compiled `dist/` so tests verify the exact shipped JavaScript artifact.

## Key Design Decisions

1. **Zero runtime dependencies**: Eliminates install friction and supply-chain noise for `npx` and local Skill usage. Stdio MCP server implements JSON-RPC 2.0 directly.
2. **One unified `Finding` model across four dimensions**: `slop`, `claim`, `compliance`, `structure` share identical offset, line, severity, reason, and suggestion shapes so CLI, JSON, MCP, and HTML redline rendering need zero translation layers.
3. **Facts-whitelist mode vs zero-config mode**: When `--facts` is supplied, ungrounded numbers and authority endorsements are `block` errors; without `--facts`, high-risk stats and authority badges are flagged as `warn` so zero-config audits still expose unverified claims.
4. **License**: Switched from initial `PolyForm-Noncommercial-1.0.0` default to **GNU AGPL-3.0** with commercial dual-licensing option upon explicit owner authorization (`2026-12-04`).

## Adversarial Interrogate Hardening (2026-12-04)

An independent adversarial subagent probed the compiled CLI, library API, MCP stdio server, and rendered HTML reports, producing 12 verified reproducible findings. All 12 were fixed at the root cause and locked in `tests/interrogate-regression.test.ts`:

1. Removed stateful `/g` on `REPEATED_EXCLAMATION_RE` so consecutive `diff` and MCP calls remain deterministic.
2. Scoped ZH/EN/JA negation to the current clause and excluded positive idioms (`不仅`, `无添加`, `告别`, `非常`, `no matter`, `without lifting`), preventing bypasses of statutory `BLOCK` rules.
3. Replaced substring `.includes()` fact grounding with exact typed token-set membership, separated currency namespaces (`usd`/`eur`/`gbp`/`cny`/`jpy`), and split grouped authority certifications into 1-to-1 rules.
4. Added Kana-ratio threshold for `ja` auto-detection, short-ZH detection, and independent `after` locale detection in `compareCopy`.
5. Tightened HTML ingestion so unescaped `<`/`>` comparisons survive, inline tags join without splitting CJK words or numbers, `</script >` strips cleanly, and Markdown with inline `<div>` keeps frontmatter stripping.
6. Fixed `25℃`, `24h playback`, hyphenated facts (`30-day`), ASCII unit word boundaries (`3 sec` vs `3 security`), `"nyt"` keyword, and JA post-negation (`限りません`, `ではない`).
7. Added 1:1 offset-preserving full-width ASCII folding (`100％`, `業界Ｎｏ．１`), case-insensitive ZH patterns, 2-digit ZH discounts (`85折`, `八五折`), JA polite/intransitive medical verbs, and tightened allow-windows.
8. Added false-positive guards for `1920 x 1080`, `三折屏`/`三折伞`, ZH score `9.8分`, technical bounds (`最大功率`/`最小延迟`), and negated ZH hard-absolute disclaimers.
9. Prioritized `BLOCK > WARN > INFO` span selection in HTML redlines so lower-severity spans never hide `BLOCK` highlights.
10. Enforced strict CLI flag validation, case-insensitive `.json` facts detection, non-string JSON facts rejection, and explicit boolean `=false` handling.
11. Fixed MCP JSON-RPC `-32600 Invalid Request` handling for `null`/`[]`/missing `method`, strict argument validation, and added `forbidden` to `copy_unslop_render_html`.
12. Sanitized `javascript:` URIs in `renderShowcaseIndexHtml`, rendered legal basis tags in `#inspector-toast`, and removed the stale empty-state banner on regressions.

## v2 Expansion & Second Adversarial Interrogate Pass (2026-12-04)

Added zero-dependency SARIF 2.1.0 output (`src/report/sarif.ts`), CLI `--sarif` / `--format` options, a composite GitHub Action (`action.yml`), an interactive browser Playground (`scripts/build-playground.mjs` emitting an isolated IIFE bundle verified in both Node VM and headless Chromium), and a 36-case EN/ZH/JA labeled benchmark (`bench/corpus.json` + `scripts/run-bench.mjs`).

The initial benchmark exposed a 16.67% false-positive rate on negated `100%` disclaimers under `--facts`. A second independent adversarial `interrogate` subagent then attacked the compiled v2 artifacts and produced 8 command-verified findings. All 8 were fixed at the root cause and locked in `tests/interrogate-regression.test.ts` and `tests/playground.test.ts` (30/30 tests green; 36/36 benchmark 100% P/R, 0% FPR):

1. Replaced broad `hasClaimNegation` under `--facts` with strict `isDisclaimerNegatedNumber` (percentage-only explicit disclaimer verbs + `:`, `：`, `—`, `|` clause breaks), blocking all 16 EN/ZH/JA marketing negation bypasses while keeping legitimate disclaimers clean.
2. Hardened SARIF `sanitizeArtifactUri` against `file://` schemes, Windows drive-relative paths (`C:dir\file`), bare drives, and root-escaping `../`, plus RFC 3986 percent-encoding per path segment.
3. Tracked YAML frontmatter and leading whitespace line/column offsets in `normalizeInput` so SARIF `region` coordinates match exact raw source file lines and columns.
4. Consolidated snippet slicing into UTF-16 surrogate-safe `buildSafeExcerpt` in `src/domain/types.ts`, eliminating ill-formed lone surrogates in emoji-heavy SARIF snippets.
5. Included start column in SARIF `partialFingerprints.primaryLocationLineHash` to prevent same-line duplicate collisions.
6. Switched Playground `Copy CLI` `--forbidden` emission to single-quoted `--forbidden='...'` to prevent shell injection (`$(...)`, `$VAR`) and `--`-prefixed argument parse errors.
7. Propagated `beforeInput.sourceKind` in `compareCopy` and Playground Diff mode so identical drafts never falsely resolve.
8. Raised `action.yml` `maxBuffer` to 32 MiB with explicit `res.error` handling and gated SARIF upload on `!cancelled()` and actual `sarif_generated == 'true'`.
