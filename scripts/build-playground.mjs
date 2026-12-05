import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ENGINE_MODULES = [
  "src/domain/types.ts",
  "src/ingest/normalize.ts",
  "src/rules/slop-rules.ts",
  "src/rules/compliance-rules.ts",
  "src/rules/claim-grounding.ts",
  "src/engine/audit.ts",
  "src/engine/diff.ts",
  "src/report/sarif.ts",
];

function parseCliArgs(argv) {
  let examplesDir = "examples";
  let outDir = "";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--examples" && argv[i + 1]) {
      examplesDir = argv[i + 1];
      i += 1;
    } else if (arg === "--out" && argv[i + 1]) {
      outDir = argv[i + 1];
      i += 1;
    }
  }
  return {
    examplesDir: path.resolve(examplesDir),
    outDir: path.resolve(outDir || path.join(examplesDir, "rendered")),
  };
}

function escScriptJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildBrowserEngineBundle(rootDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const moduleEntries = [];

  for (const relTs of ENGINE_MODULES) {
    const absPath = path.join(rootDir, relTs);
    const source = fs.readFileSync(absPath, "utf8");
    const transpiled = ts.transpileModule(source, {
      fileName: relTs,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        removeComments: true,
      },
    });

    const jsCode = transpiled.outputText;
    if (/\brequire\s*\(\s*["']node:/.test(jsCode) || /\bprocess\.exit\b/.test(jsCode)) {
      throw new Error(`Browser engine purity check failed for ${relTs}: contains Node-only API`);
    }

    const moduleId = relTs.replace(/^src\//, "./").replace(/\.ts$/, ".js");
    moduleEntries.push(
      `  ${JSON.stringify(moduleId)}: function (require, exports, module) {\n${jsCode}\n  }`
    );
  }

  return `/* copy-unslop v${pkg.version} browser engine bundle — zero runtime dependencies, 0-LLM deterministic */
(function (global) {
  "use strict";
  const __modules = {
${moduleEntries.join(",\n")}
  };
  const __cache = Object.create(null);

  function __resolve(fromId, request) {
    const baseParts = fromId.split("/").slice(0, -1);
    const reqParts = request.split("/");
    const stack = baseParts.slice();
    for (const part of reqParts) {
      if (!part || part === ".") continue;
      if (part === "..") {
        if (stack.length > 1) stack.pop();
        continue;
      }
      stack.push(part);
    }
    return stack.join("/");
  }

  function __require(id) {
    if (__cache[id]) return __cache[id].exports;
    const factory = __modules[id];
    if (!factory) {
      throw new Error("copy-unslop browser bundle missing module: " + id);
    }
    const mod = { exports: {} };
    __cache[id] = mod;
    const localRequire = function (req) {
      return __require(__resolve(id, req));
    };
    factory(localRequire, mod.exports, mod);
    return mod.exports;
  }

  const domain = __require("./domain/types.js");
  const ingest = __require("./ingest/normalize.js");
  const audit = __require("./engine/audit.js");
  const diff = __require("./engine/diff.js");
  const sarif = __require("./report/sarif.js");

  global.CopyUnslop = Object.freeze({
    version: ${JSON.stringify(pkg.version)},
    auditCopy: audit.auditCopy,
    compareCopy: diff.compareCopy,
    renderAuditSarif: sarif.renderAuditSarif,
    detectLocale: ingest.detectLocale,
    detectSourceKind: ingest.detectSourceKind,
    normalizeInput: ingest.normalizeInput,
    VALID_LOCALES: domain.VALID_LOCALES,
    VALID_CHANNELS: domain.VALID_CHANNELS,
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
`;
}

function loadPresets(examplesDir) {
  if (!fs.existsSync(examplesDir)) return [];
  const entries = fs
    .readdirSync(examplesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== "rendered")
    .sort((a, b) => a.name.localeCompare(b.name));

  const presets = [];
  for (const entry of entries) {
    const dir = path.join(examplesDir, entry.name);
    const metaPath = path.join(dir, "meta.json");
    const beforePath = path.join(dir, "before.md");
    const afterPath = path.join(dir, "after.md");
    if (!fs.existsSync(metaPath) || !fs.existsSync(beforePath) || !fs.existsSync(afterPath)) {
      continue;
    }
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    const factsPath = path.join(dir, "facts.txt");
    const factsText = fs.existsSync(factsPath)
      ? fs.readFileSync(factsPath, "utf8").replace(/\r\n?/g, "\n").trim()
      : "";
    presets.push({
      slug: entry.name,
      title: meta.title,
      summary: meta.summary,
      locale: meta.locale ?? "auto",
      channel: meta.channel ?? "landing",
      before: fs.readFileSync(beforePath, "utf8").replace(/\r\n?/g, "\n"),
      after: fs.readFileSync(afterPath, "utf8").replace(/\r\n?/g, "\n"),
      factsText,
    });
  }
  return presets;
}

function renderPlaygroundHtml(presets, version) {
  const presetsJson = escScriptJson(presets);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>copy-unslop · Interactive Live Playground</title>
<style>
:root {
  --bg: #f6f4ef;
  --surface: #ffffff;
  --surface-alt: #ece8df;
  --ink: #15171c;
  --muted: #59606c;
  --border: #d8d2c5;
  --accent: #145c46;
  --accent-soft: #e6f2ed;
  --block: #b42318;
  --block-soft: #fdecea;
  --warn: #b54708;
  --warn-soft: #fef3e6;
  --info: #1d4ed8;
  --info-soft: #eff6ff;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans", "Yu Gothic UI", "Microsoft YaHei", sans-serif;
  --serif: Georgia, "Times New Roman", "Songti SC", "Yu Mincho", serif;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--sans);
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
.wrap { max-width: 1260px; margin: 0 auto; padding: 24px 20px 56px; }
.masthead {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  padding-bottom: 16px;
  border-bottom: 2px solid var(--ink);
}
.kicker {
  font-family: var(--mono);
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--accent);
  font-weight: 700;
}
h1 {
  margin: 4px 0 0;
  font-family: var(--serif);
  font-size: clamp(22px, 3vw, 32px);
  line-height: 1.2;
}
.top-links { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  font-size: 12px;
  font-family: var(--mono);
  color: var(--ink);
  text-decoration: none;
}
.pill-link:hover { border-color: var(--accent); color: var(--accent); }
.pill-pass { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 700; }
.pill-fail { background: var(--block-soft); border-color: var(--block); color: var(--block); font-weight: 700; }
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  margin-top: 16px;
  padding: 12px 14px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
}
.preset-bar, .mode-bar, .export-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.btn {
  appearance: none;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-family: var(--mono);
  font-size: 12px;
  padding: 6px 11px;
  border-radius: 6px;
  cursor: pointer;
}
.btn:hover { border-color: var(--accent); color: var(--accent); }
.btn.active { background: var(--ink); border-color: var(--ink); color: #fff; }
.btn-accent { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn-accent:hover { opacity: 0.92; color: #fff; }
.controls-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px;
  margin-top: 12px;
}
.field {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
}
.field label {
  display: block;
  font-family: var(--mono);
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
  margin-bottom: 5px;
}
.field select, .field input, .field textarea {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 7px 9px;
  font-family: var(--sans);
  font-size: 13px;
  background: #fdfcf9;
  color: var(--ink);
}
.field textarea { font-family: var(--mono); font-size: 12.5px; resize: vertical; line-height: 1.5; }
.editor-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
  margin-top: 12px;
}
.editor-grid.diff-mode { grid-template-columns: 1fr 1fr; }
.editor-grid.with-facts { grid-template-columns: 2fr 1fr; }
.editor-grid.diff-mode.with-facts { grid-template-columns: 1fr 1fr 0.85fr; }
@media (max-width: 960px) {
  .editor-grid.diff-mode, .editor-grid.with-facts, .editor-grid.diff-mode.with-facts { grid-template-columns: 1fr; }
}
.metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
  margin: 16px 0;
}
.metric-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px 14px;
}
.metric-label { font-family: var(--mono); font-size: 11px; text-transform: uppercase; color: var(--muted); }
.metric-val { margin-top: 4px; font-family: var(--mono); font-size: 24px; font-weight: 700; display: flex; align-items: baseline; gap: 6px; }
.metric-val.good { color: var(--accent); }
.metric-val.mid { color: var(--warn); }
.metric-val.bad { color: var(--block); }
.metric-sub { margin-top: 2px; font-family: var(--mono); font-size: 11px; color: var(--muted); }
.delta-chip { font-size: 12px; padding: 1px 6px; border-radius: 4px; }
.delta-good { background: var(--accent-soft); color: var(--accent); }
.delta-bad { background: var(--block-soft); color: var(--block); }
.results-grid {
  display: grid;
  grid-template-columns: 1.25fr 1fr;
  gap: 14px;
  align-items: start;
}
@media (max-width: 960px) { .results-grid { grid-template-columns: 1fr; } }
.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
}
.panel-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: var(--surface-alt);
  border-bottom: 1px solid var(--border);
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 700;
}
.copy-box {
  padding: 16px;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 14.5px;
  line-height: 1.75;
  max-height: 520px;
  overflow-y: auto;
}
mark.hl {
  padding: 1px 3px;
  border-radius: 3px;
  cursor: pointer;
  color: inherit;
  border-bottom: 2px solid transparent;
}
mark.hl-block { background: var(--block-soft); border-bottom-color: var(--block); }
mark.hl-warn { background: var(--warn-soft); border-bottom-color: var(--warn); }
mark.hl-info { background: var(--info-soft); border-bottom-color: var(--info); }
mark.hl.selected { outline: 2px solid var(--ink); }
.inspector-bar {
  padding: 12px 14px;
  background: #faf8f4;
  border-top: 1px solid var(--border);
  font-size: 13px;
  min-height: 68px;
}
.filter-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  background: #faf8f4;
}
.findings-list {
  max-height: 490px;
  overflow-y: auto;
  padding: 12px;
  display: grid;
  gap: 9px;
}
.finding-card {
  border: 1px solid var(--border);
  border-left: 4px solid var(--muted);
  border-radius: 6px;
  padding: 10px 12px;
  background: var(--surface);
  cursor: pointer;
}
.finding-card.sev-block { border-left-color: var(--block); }
.finding-card.sev-warn { border-left-color: var(--warn); }
.finding-card.sev-info { border-left-color: var(--info); }
.finding-card.selected { box-shadow: 0 0 0 2px var(--ink); }
.finding-head { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 4px; font-family: var(--mono); font-size: 11px; }
.badge { padding: 2px 6px; border-radius: 4px; font-weight: 700; text-transform: uppercase; }
.badge-block { background: var(--block-soft); color: var(--block); }
.badge-warn { background: var(--warn-soft); color: var(--warn); }
.badge-info { background: var(--info-soft); color: var(--info); }
.badge-dim { background: var(--surface-alt); color: var(--ink); }
.finding-quote { font-family: var(--mono); font-size: 12px; background: var(--surface-alt); padding: 2px 6px; border-radius: 4px; display: inline-block; margin: 3px 0 5px; }
.finding-reason { margin: 0 0 4px; font-size: 13px; }
.finding-suggest { margin: 0; font-size: 12.5px; color: var(--accent); }
.finding-basis { margin: 4px 0 0; font-family: var(--mono); font-size: 11px; color: var(--muted); }
.diff-box { font-family: var(--mono); font-size: 12.5px; max-height: 360px; overflow-y: auto; }
.diff-line { display: grid; grid-template-columns: 42px 42px 18px 1fr; padding: 2px 10px; border-bottom: 1px solid #f0ede6; white-space: pre-wrap; word-break: break-word; }
.diff-add { background: #e8f5ee; }
.diff-remove { background: #fdecec; }
.status-msg { font-family: var(--mono); font-size: 12px; color: var(--accent); min-height: 18px; }
footer {
  margin-top: 28px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 10px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--muted);
}
</style>
</head>
<body>
<div class="wrap">
  <header class="masthead">
    <div>
      <div class="kicker">copy-unslop · interactive browser playground</div>
      <h1>Live EN / ZH / JA Copy Audit &amp; Redline Workbench</h1>
    </div>
    <div class="top-links">
      <a class="pill pill-link" href="./index.html">← Showcase Gallery</a>
      <span class="pill">0-LLM · 100% local in browser</span>
      <span class="pill" id="engine-latency">0.0 ms</span>
    </div>
  </header>

  <section class="toolbar" aria-label="Presets and Mode">
    <div class="preset-bar" id="preset-bar"></div>
    <div class="mode-bar">
      <button type="button" class="btn active" id="mode-audit">Single Audit</button>
      <button type="button" class="btn" id="mode-diff">Before / After Diff</button>
    </div>
    <div class="export-bar">
      <button type="button" class="btn" id="btn-copy-json">Copy JSON</button>
      <button type="button" class="btn" id="btn-dl-sarif">Download SARIF 2.1.0</button>
      <button type="button" class="btn" id="btn-copy-cli">Copy CLI</button>
    </div>
  </section>

  <div class="status-msg" id="status-msg" role="status" aria-live="polite"></div>

  <section class="controls-grid" aria-label="Audit Options">
    <div class="field">
      <label for="opt-locale">Locale</label>
      <select id="opt-locale">
        <option value="auto">auto (detect EN / ZH / JA)</option>
        <option value="en">en (US FTC / SaaS)</option>
        <option value="zh">zh (PRC Ad Law / XHS / Douyin)</option>
        <option value="ja">ja (景品表示法 / 薬機法)</option>
      </select>
    </div>
    <div class="field">
      <label for="opt-channel">Channel</label>
      <select id="opt-channel">
        <option value="landing">landing</option>
        <option value="launch">launch</option>
        <option value="social">social</option>
        <option value="ad">ad</option>
        <option value="ecommerce">ecommerce</option>
      </select>
    </div>
    <div class="field">
      <label for="opt-source">Input Format</label>
      <select id="opt-source">
        <option value="auto">auto</option>
        <option value="markdown">markdown</option>
        <option value="html">html</option>
        <option value="text">text</option>
      </select>
    </div>
    <div class="field">
      <label for="opt-forbidden">Custom Forbidden (comma-separated)</label>
      <input id="opt-forbidden" type="text" placeholder="e.g. best-in-class, 内部专享" />
    </div>
  </section>

  <section class="editor-grid with-facts" id="editor-grid">
    <div class="field">
      <label for="input-before" id="label-before">Copy Draft (paste Markdown, HTML, or plain text)</label>
      <textarea id="input-before" rows="10" spellcheck="false"></textarea>
    </div>
    <div class="field" id="field-after" hidden>
      <label for="input-after">After Rewrite (Compare Against Before)</label>
      <textarea id="input-after" rows="10" spellcheck="false"></textarea>
    </div>
    <div class="field">
      <label for="input-facts">Approved Facts Whitelist (one per line)</label>
      <textarea id="input-facts" rows="10" spellcheck="false" placeholder="Indexes 2GB of logs in 40ms&#10;$29/month per team"></textarea>
    </div>
  </section>

  <section class="metrics-grid" id="metrics-grid" aria-label="Audit Scores"></section>

  <section class="results-grid">
    <div class="panel">
      <div class="panel-head">
        <span id="redline-title">Interactive Redline (click highlighted span)</span>
        <span id="detected-meta"></span>
      </div>
      <div class="copy-box" id="redline-view"></div>
      <div class="inspector-bar" id="inspector-bar">Click any highlighted span or finding card to inspect rule rationale, legal basis, and rewrite guidance.</div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <span id="findings-title">Findings</span>
        <span id="findings-summary"></span>
      </div>
      <div class="filter-row" id="filter-row">
        <button type="button" class="btn active" data-filter="all">All</button>
        <button type="button" class="btn" data-filter="block">BLOCK</button>
        <button type="button" class="btn" data-filter="warn">WARN</button>
        <button type="button" class="btn" data-filter="info">INFO</button>
        <button type="button" class="btn" data-filter="compliance">Compliance</button>
        <button type="button" class="btn" data-filter="claim">Claims</button>
        <button type="button" class="btn" data-filter="slop">Slop</button>
      </div>
      <div class="findings-list" id="findings-list"></div>
    </div>
  </section>

  <section class="panel" id="diff-panel" style="margin-top:14px;" hidden>
    <div class="panel-head">
      <span>Line-by-Line Rewrite Diff</span>
      <span id="diff-summary"></span>
    </div>
    <div class="diff-box" id="diff-box"></div>
  </section>

  <footer>
    <span>copy-unslop v${version} · deterministic browser bundle · zero external CDN · zero API keys</span>
    <span>All text stays inside your browser tab</span>
  </footer>
</div>

<script type="application/json" id="playground-presets">${presetsJson}</script>
<script src="./playground-engine.js"></script>
<script>
(function () {
  "use strict";
  const engine = window.CopyUnslop;
  if (!engine) {
    document.getElementById("status-msg").textContent = "Error: playground-engine.js failed to load.";
    return;
  }

  const presets = JSON.parse(document.getElementById("playground-presets").textContent || "[]");
  const state = {
    mode: "audit",
    filter: "all",
    selectedIdx: -1,
    lastReport: null,
    lastDiff: null,
    debounceId: null,
  };

  const els = {
    presetBar: document.getElementById("preset-bar"),
    modeAudit: document.getElementById("mode-audit"),
    modeDiff: document.getElementById("mode-diff"),
    btnCopyJson: document.getElementById("btn-copy-json"),
    btnDlSarif: document.getElementById("btn-dl-sarif"),
    btnCopyCli: document.getElementById("btn-copy-cli"),
    statusMsg: document.getElementById("status-msg"),
    latency: document.getElementById("engine-latency"),
    locale: document.getElementById("opt-locale"),
    channel: document.getElementById("opt-channel"),
    source: document.getElementById("opt-source"),
    forbidden: document.getElementById("opt-forbidden"),
    editorGrid: document.getElementById("editor-grid"),
    labelBefore: document.getElementById("label-before"),
    inputBefore: document.getElementById("input-before"),
    fieldAfter: document.getElementById("field-after"),
    inputAfter: document.getElementById("input-after"),
    inputFacts: document.getElementById("input-facts"),
    metricsGrid: document.getElementById("metrics-grid"),
    redlineTitle: document.getElementById("redline-title"),
    detectedMeta: document.getElementById("detected-meta"),
    redlineView: document.getElementById("redline-view"),
    inspectorBar: document.getElementById("inspector-bar"),
    findingsTitle: document.getElementById("findings-title"),
    findingsSummary: document.getElementById("findings-summary"),
    filterRow: document.getElementById("filter-row"),
    findingsList: document.getElementById("findings-list"),
    diffPanel: document.getElementById("diff-panel"),
    diffSummary: document.getElementById("diff-summary"),
    diffBox: document.getElementById("diff-box"),
  };

  function setStatus(msg) {
    els.statusMsg.textContent = msg;
    if (msg) {
      setTimeout(function () {
        if (els.statusMsg.textContent === msg) els.statusMsg.textContent = "";
      }, 2800);
    }
  }

  function parseFacts(raw) {
    return raw
      .replace(/^\\uFEFF/, "")
      .split(/\\r\\n?|\\n/)
      .map(function (l) { return l.replace(/^\\s*[-*•]\\s*/, "").trim(); })
      .filter(function (l) { return l.length > 0 && !l.startsWith("#"); });
  }

  function parseForbidden(raw) {
    return raw.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function scoreTone(score, invert) {
    const val = invert ? 100 - score : score;
    if (val >= 80) return "good";
    if (val >= 55) return "mid";
    return "bad";
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function makeMetricCard(label, valText, tone, subText, deltaHtmlText, deltaClass) {
    const card = document.createElement("div");
    card.className = "metric-card";
    const lbl = document.createElement("div");
    lbl.className = "metric-label";
    lbl.textContent = label;
    const val = document.createElement("div");
    val.className = "metric-val " + tone;
    val.textContent = valText;
    if (deltaHtmlText) {
      const chip = document.createElement("span");
      chip.className = "delta-chip " + deltaClass;
      chip.textContent = deltaHtmlText;
      val.appendChild(chip);
    }
    const sub = document.createElement("div");
    sub.className = "metric-sub";
    sub.textContent = subText;
    card.appendChild(lbl);
    card.appendChild(val);
    card.appendChild(sub);
    return card;
  }

  function selectFinding(idx, report) {
    state.selectedIdx = idx;
    const f = report.findings[idx];
    clearNode(els.inspectorBar);
    if (!f) {
      els.inspectorBar.textContent = "Click any highlighted span or finding card to inspect rule rationale, legal basis, and rewrite guidance.";
      return;
    }
    const line1 = document.createElement("div");
    const b1 = document.createElement("strong");
    b1.textContent = "[" + f.severity.toUpperCase() + "] " + f.id + " (L" + f.line + ") ";
    line1.appendChild(b1);
    const quote = document.createElement("code");
    quote.textContent = '"' + f.matched + '"';
    line1.appendChild(quote);

    const line2 = document.createElement("div");
    line2.style.marginTop = "4px";
    line2.textContent = f.reason + " → " + f.suggestion;

    els.inspectorBar.appendChild(line1);
    els.inspectorBar.appendChild(line2);
    if (f.basis) {
      const line3 = document.createElement("div");
      line3.className = "finding-basis";
      line3.textContent = "Legal / Policy Basis: " + f.basis;
      els.inspectorBar.appendChild(line3);
    }

    document.querySelectorAll("mark.hl.selected, .finding-card.selected").forEach(function (n) {
      n.classList.remove("selected");
    });
    const m = els.redlineView.querySelector('mark[data-idx="' + idx + '"]');
    if (m) m.classList.add("selected");
    const c = els.findingsList.querySelector('.finding-card[data-idx="' + idx + '"]');
    if (c) c.classList.add("selected");
  }

  function snapStart(text, pos) {
    if (pos > 0 && pos < text.length) {
      const code = text.charCodeAt(pos);
      if (code >= 0xdc00 && code <= 0xdfff) {
        const prev = text.charCodeAt(pos - 1);
        if (prev >= 0xd800 && prev <= 0xdbff) return pos - 1;
      }
    }
    return pos;
  }

  function snapEnd(text, pos) {
    if (pos > 0 && pos < text.length) {
      const code = text.charCodeAt(pos - 1);
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = text.charCodeAt(pos);
        if (next >= 0xdc00 && next <= 0xdfff) return pos + 1;
      }
    }
    return pos;
  }

  function renderRedline(report) {
    clearNode(els.redlineView);
    const text = report.normalizedText || "";
    const sevOrder = { block: 0, warn: 1, info: 2 };
    const snapped = report.findings
      .map(function (f, idx) {
        return { f: f, idx: idx, start: snapStart(text, f.start), end: snapEnd(text, f.end) };
      })
      .filter(function (x) { return x.end > x.start && x.start >= 0 && x.end <= text.length; });

    const byTier = [[], [], []];
    for (const item of snapped) {
      byTier[sevOrder[item.f.severity]].push(item);
    }
    for (const tier of byTier) {
      tier.sort(function (a, b) {
        if (a.start !== b.start) return a.start - b.start;
        return (b.end - b.start) - (a.end - a.start);
      });
    }

    let chosen = [];
    for (const tier of byTier) {
      if (tier.length === 0) continue;
      const tierAccepted = [];
      let aIdx = 0;
      let prevTierEnd = -1;
      for (const item of tier) {
        if (item.start < prevTierEnd) continue;
        while (aIdx < chosen.length && chosen[aIdx].end <= item.start) {
          aIdx += 1;
        }
        if (aIdx < chosen.length && chosen[aIdx].start < item.end) continue;
        tierAccepted.push(item);
        prevTierEnd = item.end;
      }
      if (chosen.length === 0) {
        chosen = tierAccepted;
      } else if (tierAccepted.length > 0) {
        const merged = [];
        let i = 0;
        let j = 0;
        while (i < chosen.length && j < tierAccepted.length) {
          if (chosen[i].start <= tierAccepted[j].start) {
            merged.push(chosen[i++]);
          } else {
            merged.push(tierAccepted[j++]);
          }
        }
        while (i < chosen.length) merged.push(chosen[i++]);
        while (j < tierAccepted.length) merged.push(tierAccepted[j++]);
        chosen = merged;
      }
    }

    const frag = document.createDocumentFragment();
    let cursor = 0;
    for (const item of chosen) {
      if (item.start > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, item.start)));
      }
      const mark = document.createElement("mark");
      mark.className = "hl hl-" + item.f.severity;
      mark.dataset.idx = String(item.idx);
      mark.tabIndex = 0;
      mark.title = "[" + item.f.severity.toUpperCase() + "] " + item.f.id + ": " + item.f.reason;
      mark.textContent = text.slice(item.start, item.end);
      mark.addEventListener("click", function () { selectFinding(item.idx, report); });
      mark.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          selectFinding(item.idx, report);
        }
      });
      frag.appendChild(mark);
      cursor = item.end;
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    els.redlineView.appendChild(frag);
  }

  function renderFindings(report) {
    clearNode(els.findingsList);
    const filtered = report.findings
      .map(function (f, idx) { return { f: f, idx: idx }; })
      .filter(function (x) {
        if (state.filter === "all") return true;
        return x.f.severity === state.filter || x.f.dimension === state.filter;
      });

    els.findingsSummary.textContent = filtered.length + " / " + report.findings.length + " shown";
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.style.padding = "16px";
      empty.style.color = "var(--accent)";
      empty.style.fontFamily = "var(--mono)";
      empty.style.fontSize = "13px";
      empty.textContent = report.findings.length === 0
        ? "Clean copy. Zero slop, claim, or compliance findings."
        : "No findings match the active filter.";
      els.findingsList.appendChild(empty);
      return;
    }

    for (const item of filtered) {
      const f = item.f;
      const card = document.createElement("article");
      card.className = "finding-card sev-" + f.severity;
      card.dataset.idx = String(item.idx);

      const head = document.createElement("div");
      head.className = "finding-head";
      const sevBadge = document.createElement("span");
      sevBadge.className = "badge badge-" + f.severity;
      sevBadge.textContent = f.severity;
      const dimBadge = document.createElement("span");
      dimBadge.className = "badge badge-dim";
      dimBadge.textContent = f.dimension;
      const ruleSpan = document.createElement("span");
      ruleSpan.textContent = f.id + " · L" + f.line;
      head.appendChild(sevBadge);
      head.appendChild(dimBadge);
      head.appendChild(ruleSpan);

      const quote = document.createElement("div");
      quote.className = "finding-quote";
      quote.textContent = '"' + f.matched + '"';

      const reason = document.createElement("p");
      reason.className = "finding-reason";
      reason.textContent = f.reason;

      const suggest = document.createElement("p");
      suggest.className = "finding-suggest";
      suggest.textContent = "Fix: " + f.suggestion;

      card.appendChild(head);
      card.appendChild(quote);
      card.appendChild(reason);
      card.appendChild(suggest);

      if (f.basis) {
        const basis = document.createElement("p");
        basis.className = "finding-basis";
        basis.textContent = f.basis;
        card.appendChild(basis);
      }

      card.addEventListener("click", function () { selectFinding(item.idx, report); });
      els.findingsList.appendChild(card);
    }
  }

  function renderDiffLines(diff) {
    clearNode(els.diffBox);
    els.diffSummary.textContent = "Resolved " + diff.delta.resolvedCount + " · Remaining " + diff.delta.remainingCount + " · Introduced " + diff.delta.introducedCount;
    for (const row of diff.lineDiff) {
      const lineEl = document.createElement("div");
      lineEl.className = "diff-line" + (row.kind === "add" ? " diff-add" : row.kind === "remove" ? " diff-remove" : "");
      const c1 = document.createElement("span");
      c1.textContent = row.beforeLine != null ? String(row.beforeLine) : "";
      const c2 = document.createElement("span");
      c2.textContent = row.afterLine != null ? String(row.afterLine) : "";
      const c3 = document.createElement("span");
      c3.textContent = row.kind === "add" ? "+" : row.kind === "remove" ? "-" : " ";
      const c4 = document.createElement("span");
      c4.textContent = row.text;
      lineEl.appendChild(c1);
      lineEl.appendChild(c2);
      lineEl.appendChild(c3);
      lineEl.appendChild(c4);
      els.diffBox.appendChild(lineEl);
    }
  }

  function runAudit() {
    const t0 = performance.now();
    const facts = parseFacts(els.inputFacts.value);
    const forbidden = parseForbidden(els.forbidden.value);
    const common = {
      locale: els.locale.value,
      channel: els.channel.value,
      sourceKind: els.source.value,
      facts: facts,
      forbidden: forbidden,
    };

    clearNode(els.metricsGrid);
    if (state.mode === "audit") {
      const report = engine.auditCopy(Object.assign({ text: els.inputBefore.value, label: "playground-draft.md" }, common));
      const dt = performance.now() - t0;
      state.lastReport = report;
      state.lastDiff = null;
      els.latency.textContent = dt.toFixed(2) + " ms";
      els.diffPanel.hidden = true;
      els.redlineTitle.textContent = "Interactive Redline (click highlighted span)";
      els.detectedMeta.textContent = report.locale.toUpperCase() + " · " + report.channel + " · " + report.sourceKind;

      els.metricsGrid.appendChild(makeMetricCard(
        "Overall",
        report.scores.overall + "/100 (" + report.scores.grade + ")",
        scoreTone(report.scores.overall, false),
        report.scores.shippable ? "SHIPPABLE" : "HOLD"
      ));
      els.metricsGrid.appendChild(makeMetricCard("AI Slop", String(report.scores.slop), scoreTone(report.scores.slop, true), "lower is cleaner"));
      els.metricsGrid.appendChild(makeMetricCard("Trust", String(report.scores.trust), scoreTone(report.scores.trust, false), "claims & law"));
      els.metricsGrid.appendChild(makeMetricCard(
        "Gate Counts",
        report.counts.block + "B / " + report.counts.warn + "W",
        report.counts.block > 0 ? "bad" : report.counts.warn > 0 ? "mid" : "good",
        report.counts.info + " info · " + report.stats.extractedClaimsCount + " claims"
      ));
      renderRedline(report);
      renderFindings(report);
      selectFinding(-1, report);
    } else {
      const diff = engine.compareCopy(
        Object.assign({ text: els.inputBefore.value, label: "before.md" }, common),
        { text: els.inputAfter.value, label: "after.md", sourceKind: common.sourceKind },
        "Playground Diff"
      );
      const dt = performance.now() - t0;
      state.lastDiff = diff;
      state.lastReport = diff.after;
      els.latency.textContent = dt.toFixed(2) + " ms";
      els.diffPanel.hidden = false;
      els.redlineTitle.textContent = "After Rewrite Redline";
      els.detectedMeta.textContent = diff.after.locale.toUpperCase() + " · " + diff.after.channel;

      const sign = function (n) { return n > 0 ? "+" + n : String(n); };
      els.metricsGrid.appendChild(makeMetricCard(
        "Overall",
        diff.before.scores.overall + " → " + diff.after.scores.overall,
        scoreTone(diff.after.scores.overall, false),
        diff.after.scores.shippable ? "After: SHIPPABLE" : "After: HOLD",
        sign(diff.delta.overallDelta),
        diff.delta.overallDelta >= 0 ? "delta-good" : "delta-bad"
      ));
      els.metricsGrid.appendChild(makeMetricCard(
        "AI Slop",
        diff.before.scores.slop + " → " + diff.after.scores.slop,
        scoreTone(diff.after.scores.slop, true),
        "lower is cleaner",
        sign(diff.delta.slopDelta),
        diff.delta.slopDelta <= 0 ? "delta-good" : "delta-bad"
      ));
      els.metricsGrid.appendChild(makeMetricCard(
        "Blocks",
        diff.before.counts.block + " → " + diff.after.counts.block,
        diff.after.counts.block === 0 ? "good" : "bad",
        "resolved " + diff.delta.resolvedCount,
        sign(diff.delta.blocksDelta),
        diff.delta.blocksDelta <= 0 ? "delta-good" : "delta-bad"
      ));
      els.metricsGrid.appendChild(makeMetricCard(
        "Trust",
        diff.before.scores.trust + " → " + diff.after.scores.trust,
        scoreTone(diff.after.scores.trust, false),
        "introduced " + diff.delta.introducedCount,
        sign(diff.delta.trustDelta),
        diff.delta.trustDelta >= 0 ? "delta-good" : "delta-bad"
      ));

      renderRedline(diff.after);
      renderFindings(diff.after);
      renderDiffLines(diff);
      selectFinding(-1, diff.after);
    }
  }

  function scheduleAudit() {
    if (state.debounceId) clearTimeout(state.debounceId);
    state.debounceId = setTimeout(runAudit, 40);
  }

  function loadPreset(preset) {
    els.locale.value = preset.locale || "auto";
    els.channel.value = preset.channel || "landing";
    els.source.value = "auto";
    els.forbidden.value = "";
    els.inputBefore.value = preset.before || "";
    els.inputAfter.value = preset.after || "";
    els.inputFacts.value = preset.factsText || "";
    runAudit();
  }

  function setMode(mode) {
    state.mode = mode;
    els.modeAudit.classList.toggle("active", mode === "audit");
    els.modeDiff.classList.toggle("active", mode === "diff");
    els.fieldAfter.hidden = mode !== "diff";
    els.editorGrid.classList.toggle("diff-mode", mode === "diff");
    els.labelBefore.textContent = mode === "diff"
      ? "Before Draft"
      : "Copy Draft (paste Markdown, HTML, or plain text)";
    runAudit();
  }

  presets.forEach(function (preset, idx) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn" + (idx === 0 ? " active" : "");
    btn.textContent = preset.locale.toUpperCase() + " · " + preset.slug.replace(/^\\d+-/, "");
    btn.addEventListener("click", function () {
      els.presetBar.querySelectorAll(".btn").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      loadPreset(preset);
    });
    els.presetBar.appendChild(btn);
  });

  const blankBtn = document.createElement("button");
  blankBtn.type = "button";
  blankBtn.className = "btn";
  blankBtn.textContent = "Blank Draft";
  blankBtn.addEventListener("click", function () {
    els.presetBar.querySelectorAll(".btn").forEach(function (b) { b.classList.remove("active"); });
    blankBtn.classList.add("active");
    els.locale.value = "auto";
    els.channel.value = "landing";
    els.source.value = "auto";
    els.forbidden.value = "";
    els.inputBefore.value = "";
    els.inputAfter.value = "";
    els.inputFacts.value = "";
    runAudit();
  });
  els.presetBar.appendChild(blankBtn);

  els.modeAudit.addEventListener("click", function () { setMode("audit"); });
  els.modeDiff.addEventListener("click", function () { setMode("diff"); });

  els.filterRow.querySelectorAll("button[data-filter]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.filter = btn.dataset.filter || "all";
      els.filterRow.querySelectorAll("button").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      if (state.lastReport) renderFindings(state.lastReport);
    });
  });

  [els.locale, els.channel, els.source].forEach(function (el) { el.addEventListener("change", runAudit); });
  [els.forbidden, els.inputBefore, els.inputAfter, els.inputFacts].forEach(function (el) {
    el.addEventListener("input", scheduleAudit);
  });

  els.btnCopyJson.addEventListener("click", function () {
    const payload = state.mode === "diff" ? state.lastDiff : state.lastReport;
    const text = JSON.stringify(payload, null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { setStatus("Copied JSON report to clipboard."); },
        function () { setStatus("Clipboard write blocked in this browser context."); }
      );
    } else {
      setStatus("Clipboard API unavailable in this context.");
    }
  });

  els.btnDlSarif.addEventListener("click", function () {
    if (!state.lastReport) return;
    const sarif = engine.renderAuditSarif(state.lastReport, { uri: "playground-draft.md" });
    const blob = new Blob([sarif], { type: "application/sarif+json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "copy-unslop.sarif";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatus("Downloaded copy-unslop.sarif (SARIF 2.1.0).");
  });

  els.btnCopyCli.addEventListener("click", function () {
    const parts = [
      "copy-unslop",
      state.mode === "diff" ? "diff before.md after.md" : "audit draft.md",
      "--locale " + els.locale.value,
      "--channel " + els.channel.value,
    ];
    if (els.inputFacts.value.trim()) parts.push("--facts facts.txt");
    const safeForbidden = els.forbidden.value.replace(/[\\r\\n]+/g, " ").trim();
    if (safeForbidden) parts.push("--forbidden='" + safeForbidden.replace(/'/g, "'\\\\''") + "'");
    const cmd = parts.join(" ");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(cmd).then(
        function () { setStatus("Copied CLI command: " + cmd); },
        function () { setStatus(cmd); }
      );
    } else {
      setStatus(cmd);
    }
  });

  if (presets.length > 0) loadPreset(presets[0]);
  else runAudit();
})();
</script>
</body>
</html>
`;
}

export function buildPlayground(examplesDir, outDir, rootDir = process.cwd()) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  fs.mkdirSync(outDir, { recursive: true });
  const bundleJs = buildBrowserEngineBundle(rootDir);
  const presets = loadPresets(examplesDir);
  const html = renderPlaygroundHtml(presets, pkg.version);

  const engineOut = path.join(outDir, "playground-engine.js");
  const htmlOut = path.join(outDir, "playground.html");
  fs.writeFileSync(engineOut, bundleJs, "utf8");
  fs.writeFileSync(htmlOut, html, "utf8");
  return { engineOut, htmlOut, presetCount: presets.length, bundleBytes: Buffer.byteLength(bundleJs, "utf8") };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const { examplesDir, outDir } = parseCliArgs(process.argv.slice(2));
  const res = buildPlayground(examplesDir, outDir, process.cwd());
  console.log(
    `Built browser playground (${res.presetCount} presets, ${(res.bundleBytes / 1024).toFixed(1)} KB engine bundle) into ${outDir}`
  );
}
