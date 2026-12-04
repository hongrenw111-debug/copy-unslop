# copy-unslop

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

**面向英文、中文、日文商业文案的 0-LLM 确定性去 AI 味、事实核验与三地广告法预检工具，内置单文件交互式 Before/After HTML 红线报告、MCP 服务与跨端 Agent Skill。**

`copy-unslop` 零运行时第三方依赖，50ms 内完成落地页、发布帖、社媒笔记与电商详情页审计。它直接揪出 AI 套话、油腻种草黑话、无依据编造数字、未证实权威背书，以及中国《广告法》与小红书抖音规则、美国 FTC 规范、日本景品表示法与薬機法红线，并生成可点击排查的单文件 HTML 前后对比报告。

## 实测前后对比案例

由 `npm run showcase` 直接从 `examples/` 生成：

| 案例 | 语言 / 渠道 | 综合分 | AI 味 | 可信分 | 阻断项 | 已消除问题 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| [TraceBox 日志搜索落地页](examples/rendered/01-en-saas-landing.html) | `en` / `landing` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `9 -> 0` | `34` |
| [素研神经酰胺护肤笔记](examples/rendered/02-zh-xhs-skincare.html) | `zh` / `social` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `13 -> 0` | `26` |
| [Lumina Mini 日本美颜器商品页](examples/rendered/03-ja-ec-beauty.html) | `ja` / `ecommerce` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `11 -> 0` | `22` |
| [CronDiff Show HN 发布帖](examples/rendered/04-en-hn-launch.html) | `en` / `launch` | `0 -> 100` | `100 -> 0` | `0 -> 100` | `7 -> 0` | `28` |

直接用浏览器打开 [`examples/rendered/index.html`](examples/rendered/index.html)，或在线访问 **[交互红线演示站](https://hongrenw111-debug.github.io/copy-unslop/)** 与 **[零依赖实时浏览器 Playground](https://hongrenw111-debug.github.io/copy-unslop/playground.html)**（100% 本地浏览器运行，支持粘贴自定义中英日文案、改写对比与一键导出 SARIF 2.1.0）。

## 36 样本三语基准实测

运行 `npm run bench` 可在 [`bench/corpus.json`](bench/corpus.json)（中/英/日各 6 条高危违规正例 + 6 条边界防误杀负例）上复现：

- **精确率 / 召回率 / F1**：`100%` / `100%` / `100%`（误报率 `0%`，语种自动识别率 `100%`）
- **单篇耗时（360 次采样）**：`p50 = 0.043ms`，`p95 = 0.104ms`，`p99 = 0.253ms`

## 四层纯函数检查能力

1. **三语 AI 味与油腻黑话（`slop.*`）**：覆盖英文 SaaS 套话、中文 `家人们谁懂啊` / `绝绝子` / `赋能` / `闭环` / `不仅……更` 以及日文英语直译腔（`革新的なソリューション`、`シームレスな体験`、`〜だけでなく、〜も`）。
2. **数值与权威事实白名单核验（`claim.*`）**：自动抽取价格、折扣、百分比、倍数、用户规模、技术规格与医生/临床/认证背书。传入 `--facts` 时未在白名单出现的数值和背书直接 `BLOCK`；未传 `--facts` 时对高风险统计与背书给出 `WARN`。内置 `5.4支持`、`头梁一折`、`第1步`、`2026年` 等防误杀规则。
3. **中 / 美 / 日三地合规闸门（`compliance.*`）**：覆盖中国《广告法》与小红书/抖音站外导流和诱导互动、美国 FTC 效果保证与医疗宣称、日本景品表示法 No.1 与薬機法治疗宣称；支持否定前缀识别与真实语料放行窗。
4. **结构性 AI 破绽（`structure.*`）**：检测长破折号滥用、装饰性 Emoji 过载、感叹号轰炸、重复 `**加粗标签：**` 列表模板以及社媒稿中泄漏的原始 Markdown 语法。

## 快速上手

需要 Node.js `>= 20`，零运行时依赖。

```bash
git clone https://github.com/hongrenw111-debug/copy-unslop.git
cd copy-unslop
npm install
npm run check
npm run showcase
```

```bash
# 单稿审计
node dist/src/cli.js audit examples/02-zh-xhs-skincare/before.md \
  --facts examples/02-zh-xhs-skincare/facts.txt \
  --channel social

# 输出单文件交互式前后对比 HTML 或 SARIF 2.1.0（对接 GitHub Code Scanning / 仓库内 action.yml）
node dist/src/cli.js diff \
  examples/02-zh-xhs-skincare/before.md \
  examples/02-zh-xhs-skincare/after.md \
  --facts examples/02-zh-xhs-skincare/facts.txt \
  --html out/xhs-redline.html \
  --sarif out/xhs.sarif
```

## 诚实边界

- 本工具通过确定性规则与事实白名单显著降低合规风险与数值幻觉，不构成法律意见，也不保证平台 100% 过审。
- 不含词法或数值特征的隐蔽语义夸大仍需人工或模型复审。

## 许可协议

本项目采用 **GNU AGPL-3.0** 开源许可（见 [LICENSE](LICENSE)）。遵循 AGPL-3.0 条款可免费使用、修改与自托管（对外提供网络或 SaaS 服务须按 AGPL-3.0 开源对应修改源码）。如需闭源商业集成或免除 AGPL-3.0 传染性条款的商业双许可授权，请联系作者（`hongrenw111@gmail.com`）。
