export * from "./domain/types.js";
export { normalizeInput, detectLocale, detectSourceKind } from "./ingest/normalize.js";
export { auditCopy } from "./engine/audit.js";
export { compareCopy } from "./engine/diff.js";
export { renderAuditHtml, renderDiffHtml, renderShowcaseIndexHtml } from "./report/html.js";
export { renderAuditSarif, type SarifOptions } from "./report/sarif.js";
