# copy-unslop

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

**英語・中国語・日本語の商業コピーから AI 調の誇張、根拠のない数値、景品表示法・薬機法・FTC・中国広告法リスクを 0-LLM で確定的に検出し、Before/After 対話型 HTML レポートを出力する CLI・MCP サーバー・Agent Skill です。**

## 実測 Before / After ショーケース

`npm run showcase` で `examples/` から生成した実測値です。

| ケース | 言語 / チャネル | 総合スコア | AI スロップ | 信頼度 | ブロック件数 | 解消件数 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| [TraceBox SaaS LP](examples/rendered/01-en-saas-landing.html) | `en` / `landing` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `9 -> 0` | `34` |
| [Xiaohongshu スキンケア投稿](examples/rendered/02-zh-xhs-skincare.html) | `zh` / `social` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `13 -> 0` | `26` |
| [Lumina Mini 美顔器 EC ページ](examples/rendered/03-ja-ec-beauty.html) | `ja` / `ecommerce` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `11 -> 0` | `22` |
| [CronDiff Show HN 投稿](examples/rendered/04-en-hn-launch.html) | `en` / `launch` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `7 -> 0` | `28` |

[オンライン対話型ショーケース](https://hongrenw111-debug.github.io/copy-unslop/) および **[ブラウザ完結ライブ Playground](https://hongrenw111-debug.github.io/copy-unslop/playground.html)**（外部 CDN ゼロ・API キー不要・SARIF 2.1.0 出力対応）で直接体験できます。36 件の英中日ベンチマーク（`npm run bench`）で Precision 100% / Recall 100% / FPR 0% / p50=0.043ms を確認済みです。

## 日本語 EC・LP 向けチェック項目

- **AI 翻訳調の検出（`slop.ja.*`）**：`革新的なソリューション`、`シームレスな体験`、`〜だけでなく、〜も`、`現代の忙しい〜` などの定型表現を検出します。
- **景品表示法・薬機法ゲート（`compliance.ja.*`）**：調査出典のない `業界No.1` / `日本一`、`100%効果保証`、`シミを完治` / `医療級`、`今だけ限定半額` などの高リスク表現を検出します。出典注記（`自社調べ※` 等）や否定文脈の誤検知を抑えています。
- **事実ホワイトリスト照合（`claim.*`）**：`--facts` に登録した仕様・価格・保証条件にない価格、倍率、パーセンテージ、`皮膚科医監修` / `臨床試験済み` などの根拠なき権威表記をブロックします。

## クイックスタート

Node.js `>= 20` が必要です（ランタイム依存パッケージ 0 個）。

```bash
git clone https://github.com/hongrenw111-debug/copy-unslop.git
cd copy-unslop
npm install
npm run check
npm run showcase
```

```bash
node dist/src/cli.js diff \
  examples/03-ja-ec-beauty/before.md \
  examples/03-ja-ec-beauty/after.md \
  --facts examples/03-ja-ec-beauty/facts.txt \
  --channel ecommerce \
  --html out/ja-redline.html
```

## ライセンス

**GNU AGPL-3.0**（[LICENSE](LICENSE)）。AGPL-3.0 の条件のもとで自由に利用・改変・セルフホスト可能です（ネットワーク経由の SaaS 提供時は改変ソースの開示義務があります）。AGPL-3.0 のコピーレフト義務を伴わないクローズド商用組み込み・商用デュアルライセンスについては作者（`hongrenw111@gmail.com`）までお問い合わせください。
