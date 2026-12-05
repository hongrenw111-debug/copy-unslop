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
  { name: "windows-user-path", re: /[A-Za-z]:[\\/]+Users[\\/]+[^\s"'`]+/g },
  { name: "windows-drive-local-dir", re: /D:[\\/]+(?:projects|tools|tmp)[\\/]+[^\s"'`]+/gi },
  { name: "local-proxy-port", re: /(?:127\.0\.0\.1|localhost):(?:83\d\d|789\d)\b/g },
  { name: "api-key-literal", re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: "github-token-literal", re: /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { name: "private-mirror-registry", re: /https?:\/\/(?:registry\.npmmirror\.com|registry\.npm\.taobao\.org|npm\.taobao\.org)\b/gi },
];

const SYNTHETIC_TEST_USER_PATH_RE = /^[A-Za-z]:[\\/]+Users[\\/]+alice[\\/]+secret(?:-repo)?[\\/]+/i;

function walkFiles(dir, exts, { skipDist = true } = {}) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    if (skipDist && entry.name === "dist") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts, { skipDist }));
    } else if (!exts || exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function hasUtf8Bom(buf) {
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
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

// 2. Enforce zero local-path, mirror-registry, secret leakage, and zero UTF-8 BOM across public, test & packaged files
const textExts = [".ts", ".js", ".mjs", ".md", ".json", ".html", ".txt", ".yml", ".yaml", ".svg"];
const scanDirs = [
  "src",
  "skills",
  "examples",
  "bench",
  "assets",
  ".claude-plugin",
  ".codex-plugin",
  ".gemini-plugin",
  ".github",
  "docs",
  "scripts",
  "tests",
];
const rootFiles = [
  "README.md",
  "README.zh-CN.md",
  "README.ja.md",
  "mcp_config.json",
  "action.yml",
  "package.json",
  "tsconfig.json",
  ".gitignore",
  "pnpm-lock.yaml",
  "package-lock.json",
  "LICENSE",
];

const agensiPackageDir = path.join(ROOT, "dist", "agensi-package");
const agensiListingFile = path.join(ROOT, "dist", "agensi_listing.md");
const agensiFiles = [
  ...walkFiles(agensiPackageDir, null, { skipDist: false }),
  ...(fs.existsSync(agensiListingFile) ? [agensiListingFile] : []),
];

const scanFiles = [
  ...scanDirs.flatMap((d) => walkFiles(path.join(ROOT, d), textExts)),
  ...rootFiles.map((f) => path.join(ROOT, f)).filter((f) => fs.existsSync(f)),
  ...agensiFiles,
];

const selfCheckRel = "scripts/check-boundaries.mjs";

const seen = new Set();
for (const file of scanFiles) {
  const norm = path.resolve(file);
  if (seen.has(norm)) continue;
  seen.add(norm);

  const rel = path.relative(ROOT, norm).replace(/\\/g, "/");
  const buf = fs.readFileSync(norm);
  if (hasUtf8Bom(buf)) {
    errors.push(`[bom] ${rel} contains a UTF-8 BOM (expected clean UTF-8 without BOM)`);
  }
  if (rel === selfCheckRel) continue;

  const isTestFile = rel.startsWith("tests/");
  const content = buf.toString("utf8");
  for (const leak of LEAK_PATTERNS) {
    leak.re.lastIndex = 0;
    let hit;
    while ((hit = leak.re.exec(content)) !== null) {
      if (isTestFile && leak.name === "windows-user-path" && SYNTHETIC_TEST_USER_PATH_RE.test(hit[0])) {
        continue;
      }
      errors.push(`[leak:${leak.name}] ${rel} contains disallowed literal: ${hit[0]}`);
      break;
    }
  }
}

if (errors.length > 0) {
  console.error(`Boundary & privacy check failed (${errors.length} issue(s)):`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

const agensiNote = agensiFiles.length > 0 ? `, including ${agensiFiles.length} dist/agensi files` : "";
console.log(
  `Boundary & privacy check passed (${srcFiles.length} src files, ${seen.size} scanned files${agensiNote}, 0 BOM, 0 leaks).`
);
