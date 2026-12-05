import type { AuditReport, DiffReport, Finding } from "../domain/types.js";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escScriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function sanitizeHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "#";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.startsWith("//")) return "#";
  return trimmed;
}

function snapStart(text: string, pos: number): number {
  if (pos > 0 && pos < text.length) {
    const code = text.charCodeAt(pos);
    if (code >= 0xdc00 && code <= 0xdfff) {
      const prev = text.charCodeAt(pos - 1);
      if (prev >= 0xd800 && prev <= 0xdbff) return pos - 1;
    }
  }
  return pos;
}

function snapEnd(text: string, pos: number): number {
  if (pos > 0 && pos < text.length) {
    const code = text.charCodeAt(pos - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(pos);
      if (next >= 0xdc00 && next <= 0xdfff) return pos + 1;
    }
  }
  return pos;
}

function renderHighlightedText(text: string, findings: readonly Finding[], sidePrefix: string): string {
  if (!text) return '<span class="muted">(empty)</span>';

  const rank = (s: Finding["severity"]) => (s === "block" ? 0 : s === "warn" ? 1 : 2);
  // Select non-overlapping spans strictly by severity priority first (BLOCK > WARN > INFO)
  const snapped = findings
    .map((f, idx) => {
      const start = snapStart(text, f.start);
      const end = snapEnd(text, f.end);
      return { f, idx, start, end };
    })
    .filter(({ start, end }) => start >= 0 && end > start && end <= text.length);

  const byTier: [typeof snapped, typeof snapped, typeof snapped] = [[], [], []];
  for (const item of snapped) {
    byTier[rank(item.f.severity)]!.push(item);
  }
  for (const tier of byTier) {
    tier.sort((a, b) => {
      if (a.start !== b.start) return a.start - b.start;
      return (b.end - b.start) - (a.end - a.start);
    });
  }

  let accepted: Array<{ f: Finding; idx: number; start: number; end: number }> = [];
  for (const tier of byTier) {
    if (tier.length === 0) continue;
    const tierAccepted: Array<{ f: Finding; idx: number; start: number; end: number }> = [];
    let aIdx = 0;
    let prevTierEnd = -1;
    for (const item of tier) {
      if (item.start < prevTierEnd) continue;
      while (aIdx < accepted.length && accepted[aIdx]!.end <= item.start) {
        aIdx += 1;
      }
      if (aIdx < accepted.length && accepted[aIdx]!.start < item.end) continue;
      tierAccepted.push(item);
      prevTierEnd = item.end;
    }
    if (accepted.length === 0) {
      accepted = tierAccepted;
    } else if (tierAccepted.length > 0) {
      const merged: Array<{ f: Finding; idx: number; start: number; end: number }> = [];
      let i = 0;
      let j = 0;
      while (i < accepted.length && j < tierAccepted.length) {
        if (accepted[i]!.start <= tierAccepted[j]!.start) {
          merged.push(accepted[i++]!);
        } else {
          merged.push(tierAccepted[j++]!);
        }
      }
      while (i < accepted.length) merged.push(accepted[i++]!);
      while (j < tierAccepted.length) merged.push(tierAccepted[j++]!);
      accepted = merged;
    }
  }

  const parts: string[] = [];
  let pos = 0;
  for (const { f, idx, start, end } of accepted) {
    if (start > pos) {
      parts.push(esc(text.slice(pos, start)));
    }
    const cls = `hl hl-${f.severity}`;
    const tip = `${f.id} (${f.severity.toUpperCase()}) · ${f.reason}`;
    parts.push(
      `<mark class="${cls}" tabindex="0" data-finding="${sidePrefix}-${idx}" title="${esc(tip)}">${esc(
        text.slice(start, end)
      )}</mark>`
    );
    pos = end;
  }
  if (pos < text.length) {
    parts.push(esc(text.slice(pos)));
  }
  return parts.join("");
}

function renderFindingCards(findings: readonly Finding[], sidePrefix: string, sideLabel?: string): string {
  if (findings.length === 0) {
    return `<div class="empty-state">Zero issues detected${sideLabel ? ` in ${esc(sideLabel)}` : ""}. Clean, grounded, and shippable.</div>`;
  }
  return findings
    .map((f, idx) => {
      const basisHtml = f.basis ? `<span class="meta-tag">${esc(f.basis)}</span>` : "";
      const sideBadge = sideLabel ? `<span class="meta-tag side-tag">${esc(sideLabel)}</span>` : "";
      return `<article class="finding-card sev-${f.severity}" id="card-${sidePrefix}-${idx}" data-severity="${f.severity}" data-dimension="${f.dimension}">
  <div class="finding-head">
    <div class="finding-badges">
      <span class="badge badge-${f.severity}">${f.severity.toUpperCase()}</span>
      <span class="badge badge-dim">${esc(f.dimension)}</span>
      <code class="rule-id">${esc(f.id)}</code>
      ${sideBadge}
    </div>
    <span class="line-ref">L${f.line}</span>
  </div>
  <div class="finding-match"><code>${esc(f.matched)}</code></div>
  <p class="finding-reason">${esc(f.reason)}</p>
  <p class="finding-fix"><strong>Fix</strong> ${esc(f.suggestion)}</p>
  ${basisHtml ? `<div class="finding-meta">${basisHtml}</div>` : ""}
</article>`;
    })
    .join("\n");
}

function scoreTone(score: number, invert = false): string {
  const effective = invert ? 100 - score : score;
  if (effective >= 80) return "good";
  if (effective >= 60) return "mid";
  return "bad";
}

function formatDelta(n: number, invertGood = false): { text: string; cls: string } {
  if (n === 0) return { text: "0", cls: "neutral" };
  const sign = n > 0 ? "+" : "";
  const isGood = invertGood ? n < 0 : n > 0;
  return { text: `${sign}${n}`, cls: isGood ? "delta-good" : "delta-bad" };
}

const SHARED_STYLES = `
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
.wrap { max-width: 1180px; margin: 0 auto; padding: 28px 20px 56px; }
.masthead {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  padding-bottom: 18px;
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
  font-size: clamp(24px, 3.2vw, 34px);
  line-height: 1.2;
  letter-spacing: -0.01em;
}
.meta-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--muted);
}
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
}
.pill-pass { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 700; }
.pill-fail { background: var(--block-soft); border-color: var(--block); color: var(--block); font-weight: 700; }
.metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 12px;
  margin: 20px 0 24px;
}
.metric-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 14px 16px;
}
.metric-label {
  font-family: var(--mono);
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--muted);
}
.metric-val {
  margin-top: 6px;
  font-family: var(--mono);
  font-size: 26px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.metric-val.good { color: var(--accent); }
.metric-val.mid { color: var(--warn); }
.metric-val.bad { color: var(--block); }
.delta-chip { font-size: 13px; padding: 2px 7px; border-radius: 4px; font-weight: 700; }
.delta-good { background: var(--accent-soft); color: var(--accent); }
.delta-bad { background: var(--block-soft); color: var(--block); }
.neutral { background: var(--surface-alt); color: var(--muted); }
.metric-sub { margin-top: 4px; font-size: 12px; color: var(--muted); font-family: var(--mono); }
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
}
.tab-btn {
  appearance: none;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-family: var(--mono);
  font-size: 13px;
  padding: 7px 14px;
  border-radius: 6px;
  cursor: pointer;
}
.tab-btn.active {
  background: var(--ink);
  color: #fff;
  border-color: var(--ink);
}
.tab-panel { display: none; }
.tab-panel.active { display: block; }
.split-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
@media (max-width: 860px) {
  .split-grid { grid-template-columns: 1fr; }
}
.copy-pane {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.pane-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  background: var(--surface-alt);
  border-bottom: 1px solid var(--border);
  font-family: var(--mono);
  font-size: 12px;
}
.pane-title { font-weight: 700; color: var(--ink); }
.copy-btn {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-family: var(--mono);
  font-size: 11px;
  padding: 4px 9px;
  border-radius: 4px;
  cursor: pointer;
}
.copy-btn:hover { border-color: var(--accent); color: var(--accent); }
.copy-body {
  padding: 18px 18px 22px;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 14.5px;
  line-height: 1.72;
}
.hl {
  border-radius: 3px;
  padding: 1px 3px;
  cursor: pointer;
  transition: outline 0.12s ease;
}
.hl:focus, .hl:hover { outline: 2px solid var(--ink); }
.hl-block { background: var(--block-soft); color: var(--block); border-bottom: 2px solid var(--block); }
.hl-warn { background: var(--warn-soft); color: #8c3704; border-bottom: 2px solid var(--warn); }
.hl-info { background: var(--info-soft); color: var(--info); border-bottom: 1px dashed var(--info); }
.filters { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
.filter-btn {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--muted);
  font-family: var(--mono);
  font-size: 12px;
  padding: 5px 10px;
  border-radius: 999px;
  cursor: pointer;
}
.filter-btn.active { background: var(--accent); color: #fff; border-color: var(--accent); }
.findings-list { display: grid; gap: 10px; }
.finding-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-left: 4px solid var(--border);
  border-radius: 6px;
  padding: 12px 14px;
}
.finding-card.sev-block { border-left-color: var(--block); }
.finding-card.sev-warn { border-left-color: var(--warn); }
.finding-card.sev-info { border-left-color: var(--info); }
.finding-card.focused { outline: 2px solid var(--ink); }
.finding-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.finding-badges { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.badge {
  font-family: var(--mono);
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
}
.badge-block { background: var(--block-soft); color: var(--block); }
.badge-warn { background: var(--warn-soft); color: var(--warn); }
.badge-info { background: var(--info-soft); color: var(--info); }
.badge-dim { background: var(--surface-alt); color: var(--ink); }
.rule-id { font-family: var(--mono); font-size: 12px; color: var(--muted); }
.line-ref { font-family: var(--mono); font-size: 12px; color: var(--muted); }
.finding-match { margin: 8px 0 6px; }
.finding-match code {
  display: inline-block;
  background: var(--surface-alt);
  padding: 3px 8px;
  border-radius: 4px;
  font-family: var(--mono);
  font-size: 13px;
}
.finding-reason { margin: 0 0 4px; font-size: 14px; }
.finding-fix { margin: 0; font-size: 13.5px; color: var(--accent); }
.finding-meta { margin-top: 6px; display: flex; gap: 6px; flex-wrap: wrap; }
.meta-tag {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--muted);
  background: var(--bg);
  border: 1px solid var(--border);
  padding: 2px 7px;
  border-radius: 4px;
}
.diff-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  font-family: var(--mono);
  font-size: 13px;
}
.diff-table td { padding: 4px 10px; vertical-align: top; border-bottom: 1px solid #f0ece3; }
.diff-ln { width: 42px; text-align: right; color: var(--muted); user-select: none; }
.diff-sign { width: 22px; text-align: center; font-weight: 700; user-select: none; }
.diff-text { white-space: pre-wrap; word-break: break-word; font-family: var(--sans); font-size: 14px; }
.diff-remove { background: #fdf0ef; }
.diff-remove .diff-sign { color: var(--block); }
.diff-add { background: #ebf6f0; }
.diff-add .diff-sign { color: var(--accent); }
.facts-box {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 16px 20px;
}
.facts-box ul { margin: 8px 0 0; padding-left: 20px; }
.facts-box li { margin-bottom: 6px; font-size: 14px; }
.empty-state {
  background: var(--accent-soft);
  border: 1px solid var(--accent);
  color: var(--accent);
  border-radius: 8px;
  padding: 16px 18px;
  font-weight: 600;
}
.inspector-toast {
  margin-top: 14px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-left: 4px solid var(--accent);
  border-radius: 6px;
  padding: 12px 14px;
  font-size: 13.5px;
}
.muted { color: var(--muted); }
footer {
  margin-top: 34px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
  font-family: var(--mono);
  font-size: 12px;
  color: var(--muted);
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
`;

const INTERACTIVE_SCRIPT = `
(function() {
  const tabs = document.querySelectorAll('.tab-btn');
  const panels = document.querySelectorAll('.tab-panel');
  tabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab');
      tabs.forEach((b) => b.classList.toggle('active', b === btn));
      panels.forEach((p) => p.classList.toggle('active', p.id === 'panel-' + target));
    });
  });

  const filters = document.querySelectorAll('.filter-btn');
  const cards = document.querySelectorAll('.finding-card');
  filters.forEach((btn) => {
    btn.addEventListener('click', () => {
      const filter = btn.getAttribute('data-filter');
      filters.forEach((b) => b.classList.toggle('active', b === btn));
      cards.forEach((card) => {
        const sev = card.getAttribute('data-severity');
        const dim = card.getAttribute('data-dimension');
        const visible = filter === 'all' || filter === sev || filter === dim;
        card.style.display = visible ? '' : 'none';
      });
    });
  });

  const toast = document.getElementById('inspector-toast');
  const marks = document.querySelectorAll('mark[data-finding]');
  marks.forEach((mark) => {
    const inspect = () => {
      const id = mark.getAttribute('data-finding');
      const card = document.getElementById('card-' + id);
      if (!card) return;
      if (toast) {
        const rule = card.querySelector('.rule-id')?.textContent || '';
        const reason = card.querySelector('.finding-reason')?.textContent || '';
        const fix = card.querySelector('.finding-fix')?.textContent || '';
        const basis = card.querySelector('.finding-meta .meta-tag')?.textContent || '';
        toast.textContent = '';
        const b = document.createElement('strong');
        b.textContent = rule + ' ';
        const p1 = document.createElement('span');
        p1.textContent = reason + ' ';
        toast.appendChild(b);
        toast.appendChild(p1);
        if (basis) {
          const bTag = document.createElement('span');
          bTag.className = 'meta-tag';
          bTag.style.marginLeft = '4px';
          bTag.textContent = basis;
          toast.appendChild(bTag);
        }
        const p2 = document.createElement('div');
        p2.style.color = '#145c46';
        p2.style.marginTop = '4px';
        p2.textContent = fix;
        toast.appendChild(p2);
      }
      cards.forEach((c) => c.classList.remove('focused'));
      card.classList.add('focused');
    };
    mark.addEventListener('click', inspect);
    mark.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inspect(); }
    });
  });

  document.querySelectorAll('.copy-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.getAttribute('data-copy');
      const payload = window.__COPY_UNSLOP_TEXT__ && window.__COPY_UNSLOP_TEXT__[key];
      if (typeof payload !== 'string') return;
      try {
        await navigator.clipboard.writeText(payload);
        const old = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = old; }, 1400);
      } catch {
        btn.textContent = 'Select manually';
      }
    });
  });
})();
`;

export function renderAuditHtml(report: AuditReport, title = "Copy Unslop Audit Report"): string {
  const shipPill = report.scores.shippable
    ? '<span class="pill pill-pass">SHIPPABLE</span>'
    : '<span class="pill pill-fail">HOLD · NEEDS FIX</span>';
  const highlighted = renderHighlightedText(report.normalizedText, report.findings, "audit");
  const cards = renderFindingCards(report.findings, "audit");
  const factsHtml =
    report.facts.length > 0
      ? `<ul>${report.facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>`
      : '<p class="muted">No --facts whitelist attached. High-risk statistics and authority claims were audited in zero-config warn mode.</p>';

  return `<!doctype html>
<html lang="${esc(report.locale)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} · copy-unslop</title>
<style>${SHARED_STYLES}</style>
</head>
<body>
<div class="wrap">
  <header class="masthead">
    <div>
      <div class="kicker">copy-unslop · deterministic redline audit</div>
      <h1>${esc(title)}</h1>
    </div>
    <div class="meta-strip">
      ${shipPill}
      <span class="pill">locale: ${esc(report.locale)}</span>
      <span class="pill">channel: ${esc(report.channel)}</span>
      <span class="pill">source: ${esc(report.sourceKind)}</span>
    </div>
  </header>

  <section class="metrics-grid" aria-label="Audit Scores">
    <div class="metric-card">
      <div class="metric-label">Overall Score</div>
      <div class="metric-val ${scoreTone(report.scores.overall)}">${report.scores.overall}<span class="delta-chip neutral">${report.scores.grade}</span></div>
      <div class="metric-sub">${report.stats.words} words · ${report.stats.lines} lines</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">AI Slop Index</div>
      <div class="metric-val ${scoreTone(report.scores.slop, true)}">${report.scores.slop}</div>
      <div class="metric-sub">0 clean · 100 heavy slop</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Trust & Grounding</div>
      <div class="metric-val ${scoreTone(report.scores.trust)}">${report.scores.trust}</div>
      <div class="metric-sub">${report.stats.extractedClaimsCount} numeric claims scanned</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Blocking Issues</div>
      <div class="metric-val ${report.counts.block === 0 ? "good" : "bad"}">${report.counts.block}</div>
      <div class="metric-sub">${report.counts.warn} warn · ${report.counts.info} info</div>
    </div>
  </section>

  <nav class="tabs" role="tablist">
    <button class="tab-btn active" data-tab="redline">Annotated Redline</button>
    <button class="tab-btn" data-tab="findings">Findings Ledger (${report.findings.length})</button>
    <button class="tab-btn" data-tab="facts">Facts Whitelist (${report.facts.length})</button>
  </nav>

  <section class="tab-panel active" id="panel-redline">
    <div class="copy-pane">
      <div class="pane-head">
        <span class="pane-title">Click any highlighted span to inspect the rule and fix</span>
        <button class="copy-btn" data-copy="single">Copy Text</button>
      </div>
      <div class="copy-body">${highlighted}</div>
    </div>
    <div class="inspector-toast" id="inspector-toast">Select any highlighted phrase above to view its rule ID, reason, and suggested rewrite.</div>
  </section>

  <section class="tab-panel" id="panel-findings">
    <div class="filters">
      <button class="filter-btn active" data-filter="all">All (${report.findings.length})</button>
      <button class="filter-btn" data-filter="block">Block (${report.counts.block})</button>
      <button class="filter-btn" data-filter="warn">Warn (${report.counts.warn})</button>
      <button class="filter-btn" data-filter="slop">Slop (${report.counts.byDimension.slop})</button>
      <button class="filter-btn" data-filter="claim">Claim (${report.counts.byDimension.claim})</button>
      <button class="filter-btn" data-filter="compliance">Compliance (${report.counts.byDimension.compliance})</button>
      <button class="filter-btn" data-filter="structure">Structure (${report.counts.byDimension.structure})</button>
    </div>
    <div class="findings-list">${cards}</div>
  </section>

  <section class="tab-panel" id="panel-facts">
    <div class="facts-box">
      <strong>Approved Facts Whitelist</strong>
      ${factsHtml}
    </div>
  </section>

  <footer>
    <span>Generated by copy-unslop v${esc(report.version)} (0-LLM deterministic engine)</span>
    <span>EN / ZH / JA commercial copy &amp; compliance gate</span>
  </footer>
</div>
<script>window.__COPY_UNSLOP_TEXT__ = ${escScriptJson({ single: report.normalizedText })};</script>
<script>${INTERACTIVE_SCRIPT}</script>
</body>
</html>`;
}

export function renderDiffHtml(diff: DiffReport): string {
  const overallD = formatDelta(diff.delta.overallDelta, false);
  const slopD = formatDelta(diff.delta.slopDelta, true);
  const trustD = formatDelta(diff.delta.trustDelta, false);
  const blockD = formatDelta(diff.delta.blocksDelta, true);

  const shipPill = diff.after.scores.shippable
    ? '<span class="pill pill-pass">AFTER: SHIPPABLE</span>'
    : '<span class="pill pill-fail">AFTER: NEEDS FIX</span>';

  const beforeHtml = renderHighlightedText(diff.before.normalizedText, diff.before.findings, "before");
  const afterHtml = renderHighlightedText(diff.after.normalizedText, diff.after.findings, "after");

  const diffRows = diff.lineDiff
    .map((line) => {
      const sign = line.kind === "remove" ? "-" : line.kind === "add" ? "+" : " ";
      const cls = line.kind === "remove" ? "diff-remove" : line.kind === "add" ? "diff-add" : "";
      return `<tr class="${cls}"><td class="diff-ln">${line.beforeLine ?? ""}</td><td class="diff-ln">${
        line.afterLine ?? ""
      }</td><td class="diff-sign">${sign}</td><td class="diff-text">${esc(line.text || " ")}</td></tr>`;
    })
    .join("\n");

  const allCards =
    diff.before.findings.length === 0 && diff.after.findings.length === 0
      ? '<div class="empty-state">Zero issues detected in Before or After. Clean, grounded, and shippable.</div>'
      : [
          diff.before.findings.length > 0 ? renderFindingCards(diff.before.findings, "before", "Before") : "",
          diff.after.findings.length > 0 ? renderFindingCards(diff.after.findings, "after", "After") : "",
        ]
          .filter(Boolean)
          .join("\n");

  const factsHtml =
    diff.after.facts.length > 0
      ? `<ul>${diff.after.facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>`
      : '<p class="muted">No --facts whitelist attached.</p>';

  return `<!doctype html>
<html lang="${esc(diff.after.locale)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(diff.title)} · copy-unslop</title>
<style>${SHARED_STYLES}</style>
</head>
<body>
<div class="wrap">
  <header class="masthead">
    <div>
      <div class="kicker">copy-unslop · before / after redline comparison</div>
      <h1>${esc(diff.title)}</h1>
    </div>
    <div class="meta-strip">
      ${shipPill}
      <span class="pill">locale: ${esc(diff.after.locale)}</span>
      <span class="pill">channel: ${esc(diff.after.channel)}</span>
      <span class="pill">resolved: ${diff.delta.resolvedCount}</span>
    </div>
  </header>

  <section class="metrics-grid" aria-label="Before and After Delta">
    <div class="metric-card">
      <div class="metric-label">Overall Score</div>
      <div class="metric-val ${scoreTone(diff.after.scores.overall)}">${diff.before.scores.overall} → ${
        diff.after.scores.overall
      } <span class="delta-chip ${overallD.cls}">${overallD.text}</span></div>
      <div class="metric-sub">Grade ${diff.before.scores.grade} → ${diff.after.scores.grade}</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">AI Slop Index</div>
      <div class="metric-val ${scoreTone(diff.after.scores.slop, true)}">${diff.before.scores.slop} → ${
        diff.after.scores.slop
      } <span class="delta-chip ${slopD.cls}">${slopD.text}</span></div>
      <div class="metric-sub">Lower is cleaner</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Trust & Grounding</div>
      <div class="metric-val ${scoreTone(diff.after.scores.trust)}">${diff.before.scores.trust} → ${
        diff.after.scores.trust
      } <span class="delta-chip ${trustD.cls}">${trustD.text}</span></div>
      <div class="metric-sub">Facts whitelist: ${diff.after.facts.length} items</div>
    </div>
    <div class="metric-card">
      <div class="metric-label">Blocking Violations</div>
      <div class="metric-val ${diff.after.counts.block === 0 ? "good" : "bad"}">${diff.before.counts.block} → ${
        diff.after.counts.block
      } <span class="delta-chip ${blockD.cls}">${blockD.text}</span></div>
      <div class="metric-sub">Warns: ${diff.before.counts.warn} → ${diff.after.counts.warn}</div>
    </div>
  </section>

  <nav class="tabs" role="tablist">
    <button class="tab-btn active" data-tab="split">Side-by-Side Redline</button>
    <button class="tab-btn" data-tab="diff">Line Diff</button>
    <button class="tab-btn" data-tab="findings">Findings Ledger (${diff.before.findings.length + diff.after.findings.length})</button>
    <button class="tab-btn" data-tab="facts">Facts Whitelist (${diff.after.facts.length})</button>
  </nav>

  <section class="tab-panel active" id="panel-split">
    <div class="split-grid">
      <div class="copy-pane">
        <div class="pane-head">
          <span class="pane-title">BEFORE · Score ${diff.before.scores.overall} (${diff.before.counts.block} block, ${diff.before.counts.warn} warn)</span>
          <button class="copy-btn" data-copy="before">Copy Before</button>
        </div>
        <div class="copy-body">${beforeHtml}</div>
      </div>
      <div class="copy-pane">
        <div class="pane-head">
          <span class="pane-title">AFTER · Score ${diff.after.scores.overall} (${diff.after.counts.block} block, ${diff.after.counts.warn} warn)</span>
          <button class="copy-btn" data-copy="after">Copy Clean Copy</button>
        </div>
        <div class="copy-body">${afterHtml}</div>
      </div>
    </div>
    <div class="inspector-toast" id="inspector-toast">Click any highlighted phrase in BEFORE or AFTER to inspect its rule ID, legal basis, and fix guidance.</div>
  </section>

  <section class="tab-panel" id="panel-diff">
    <table class="diff-table">
      <tbody>${diffRows}</tbody>
    </table>
  </section>

  <section class="tab-panel" id="panel-findings">
    <div class="filters">
      <button class="filter-btn active" data-filter="all">All (${diff.before.findings.length + diff.after.findings.length})</button>
      <button class="filter-btn" data-filter="block">Block</button>
      <button class="filter-btn" data-filter="warn">Warn</button>
      <button class="filter-btn" data-filter="slop">Slop</button>
      <button class="filter-btn" data-filter="claim">Claim</button>
      <button class="filter-btn" data-filter="compliance">Compliance</button>
      <button class="filter-btn" data-filter="structure">Structure</button>
    </div>
    <div class="findings-list">${allCards}</div>
  </section>

  <section class="tab-panel" id="panel-facts">
    <div class="facts-box">
      <strong>Approved Facts Whitelist</strong>
      ${factsHtml}
    </div>
  </section>

  <footer>
    <span>Generated by copy-unslop v${esc(diff.version)} (0-LLM deterministic redline)</span>
    <span>Resolved ${diff.delta.resolvedCount} · Remaining ${diff.delta.remainingCount} · Introduced ${diff.delta.introducedCount}</span>
  </footer>
</div>
<script>window.__COPY_UNSLOP_TEXT__ = ${escScriptJson({
    before: diff.before.normalizedText,
    after: diff.after.normalizedText,
  })};</script>
<script>${INTERACTIVE_SCRIPT}</script>
</body>
</html>`;
}

export interface ShowcaseCardItem {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly href: string;
  readonly diff: DiffReport;
}

export function renderShowcaseIndexHtml(items: readonly ShowcaseCardItem[]): string {
  const cards = items
    .map((item) => {
      const d = item.diff;
      return `<a class="showcase-card" href="${esc(sanitizeHref(item.href))}">
  <div class="finding-head">
    <span class="badge badge-dim">${esc(d.after.locale.toUpperCase())} · ${esc(d.after.channel)}</span>
    <span class="pill ${d.after.scores.shippable ? "pill-pass" : "pill-fail"}">${d.before.scores.overall} → ${d.after.scores.overall}</span>
  </div>
  <h2>${esc(item.title)}</h2>
  <p class="muted">${esc(item.summary)}</p>
  <div class="showcase-stats">
    <span>Slop ${d.before.scores.slop} → ${d.after.scores.slop}</span>
    <span>Trust ${d.before.scores.trust} → ${d.after.scores.trust}</span>
    <span>Blocks ${d.before.counts.block} → ${d.after.counts.block}</span>
    <span>Resolved ${d.delta.resolvedCount}</span>
  </div>
</a>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>copy-unslop · Trilingual Before / After Showcase</title>
<style>
${SHARED_STYLES}
.showcase-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; margin-top: 24px; }
.showcase-card {
  display: block;
  text-decoration: none;
  color: inherit;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 18px 20px;
  transition: border-color 0.15s ease, transform 0.15s ease;
}
.showcase-card:hover { border-color: var(--accent); transform: translateY(-2px); }
.showcase-card h2 { margin: 10px 0 6px; font-family: var(--serif); font-size: 20px; }
.showcase-card p { margin: 0 0 14px; font-size: 14px; }
.showcase-stats { display: flex; flex-wrap: wrap; gap: 10px; font-family: var(--mono); font-size: 12px; color: var(--accent); font-weight: 600; }
</style>
</head>
<body>
<div class="wrap">
  <header class="masthead">
    <div>
      <div class="kicker">copy-unslop · live trilingual redline gallery</div>
      <h1>Before / After Commercial Copy Unslopping</h1>
    </div>
    <div class="meta-strip">
      <span class="pill">0-LLM deterministic engine</span>
      <span class="pill">EN · ZH · JA</span>
      <span class="pill">${items.length} interactive teardowns</span>
    </div>
  </header>
  <p style="margin-top:16px; max-width:74ch; color:var(--muted);">
    Every card below opens a self-contained HTML redline generated directly by <code>copy-unslop diff</code>. Click highlighted spans to inspect AI clichés, ungrounded numbers, and PRC / FTC / Japan Keihin-Hyojiho compliance violations.
  </p>
  <div style="margin-top:16px;">
    <a class="showcase-card" href="${esc(sanitizeHref("./playground.html"))}" style="border-color:var(--accent); background:var(--accent-soft);">
      <div class="finding-head">
        <span class="badge badge-dim" style="background:var(--accent); color:#fff;">LIVE PLAYGROUND</span>
        <span class="pill pill-pass">Runs 100% locally in your browser · 0 API keys</span>
      </div>
      <h2>Try copy-unslop Live on Your Own Copy →</h2>
      <p class="muted" style="margin-bottom:0;">Paste any EN / ZH / JA landing page, social post, or e-commerce listing, test facts whitelists, compare Before/After rewrites, and export SARIF 2.1.0 directly in the browser.</p>
    </a>
  </div>
  <main class="showcase-grid">${cards}</main>
  <footer>
    <span>copy-unslop v1.0.0 · zero runtime dependencies</span>
    <span>Run <code>npm run showcase</code> to regenerate gallery &amp; live playground</span>
  </footer>
</div>
</body>
</html>`;
}
