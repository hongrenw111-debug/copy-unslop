import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, "src");

const ALLOWED_IMPORTS = {
  domain: new Set([]),
  ingest: new Set(["domain"]),
  rules: new Set(["domain"]),
  engine: new Set(["domain", "ingest", "rules"]),
  report: new Set(["domain"]),
  mcp: new Set(["domain", "engine", "report"]),
};

const TOP_LEVEL_ALLOWED = new Set(["domain", "ingest", "rules", "engine", "report", "mcp"]);

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;

const LEAK_PATTERNS = [
  { name: "windows-user-path", re: /[A-Za-z]:\\Users\\[^\s"'`]+/g },
  { name: "windows-drive-project", re: /D:\\projects\\[^\s"'`]+/gi },
  { name: "local-proxy-port", re: /127\.0\.0\.1:83\d\d/g },
  { name: "api-key-literal", re: /\bsk-[A-Za-z0-9]{20,}\b/g },
];

function walkFiles(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

const errors = [];

// 1. Enforce DAG module boundaries inside src/
const srcFiles = walkFiles(SRC_DIR, [".ts"]);
for (const file of srcFiles) {
  const rel = path.relative(SRC_DIR, file).replace(/\\/g, "/");
  const parts = rel.split("/");
  const layer = parts.length > 1 ? parts[0] : "__root__";
  const content = fs.readFileSync(file, "utf8");

  let m;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(content)) !== null) {
    const spec = m[1];
    if (!spec || !spec.startsWith(".")) continue;
    const resolved = path.resolve(path.dirname(file), spec.replace(/\.js$/, ".ts"));
    const targetRel = path.relative(SRC_DIR, resolved).replace(/\\/g, "/");
    if (targetRel.startsWith("..")) {
      errors.push(`[boundary] ${rel} imports outside src/: ${spec}`);
      continue;
    }
    const targetParts = targetRel.split("/");
    const targetLayer = targetParts.length > 1 ? targetParts[0] : "__root__";
    if (targetLayer === layer) continue;

    if (layer === "__root__") {
      if (!TOP_LEVEL_ALLOWED.has(targetLayer)) {
        errors.push(`[boundary] ${rel} cannot import ${targetLayer} (${spec})`);
      }
      continue;
    }

    const allowed = ALLOWED_IMPORTS[layer];
    if (!allowed || !allowed.has(targetLayer)) {
      errors.push(`[boundary] layer "${layer}" (${rel}) cannot import layer "${targetLayer}" (${spec})`);
    }
  }
}

// 2. Enforce zero local-path or secret leakage across public repo files
const scanDirs = ["src", "skills", "examples", "bench", ".claude-plugin", ".codex-plugin", ".gemini-plugin", "docs"];
const scanFiles = [
  ...scanDirs.flatMap((d) => walkFiles(path.join(ROOT, d), [".ts", ".js", ".mjs", ".md", ".json", ".html", ".txt"])),
  ...["README.md", "README.zh-CN.md", "README.ja.md", "mcp_config.json", "action.yml"]
    .map((f) => path.join(ROOT, f))
    .filter((f) => fs.existsSync(f)),
];

for (const file of scanFiles) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const content = fs.readFileSync(file, "utf8");
  for (const leak of LEAK_PATTERNS) {
    leak.re.lastIndex = 0;
    const hit = leak.re.exec(content);
    if (hit) {
      errors.push(`[leak:${leak.name}] ${rel} contains disallowed literal: ${hit[0]}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Boundary & privacy check failed (${errors.length} issue(s)):`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(`Boundary & privacy check passed (${srcFiles.length} src files, ${scanFiles.length} scanned files).`);
