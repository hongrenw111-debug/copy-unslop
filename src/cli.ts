#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  VALID_CHANNELS,
  VALID_FAIL_THRESHOLDS,
  VALID_LOCALES,
  type AuditReport,
  type Channel,
  type DiffReport,
  type FailThreshold,
  type LocaleOption,
} from "./domain/types.js";
import { auditCopy } from "./engine/audit.js";
import { compareCopy } from "./engine/diff.js";
import { startMcpStdioServer } from "./mcp/server.js";
import {
  renderAuditHtml,
  renderDiffHtml,
  renderShowcaseIndexHtml,
  type ShowcaseCardItem,
} from "./report/html.js";
import { renderAuditSarif } from "./report/sarif.js";

const HELP_TEXT = `copy-unslop v1.0.0 — Deterministic AI-slop, claim-grounding & EN/ZH/JA ad-law linter

Usage:
  copy-unslop audit <file|-> [options]
  copy-unslop diff <beforeFile> <afterFile> [options]
  copy-unslop showcase [--examples <dir>] [--out <dir>]
  copy-unslop mcp

Options:
  --facts <file>        Path to approved facts whitelist (newline-delimited or JSON string[])
  --forbidden <csv>     Comma-separated custom forbidden phrases
  --locale <code|auto>  auto | en | zh | ja (default: auto)
  --channel <name>      landing | launch | social | ad | ecommerce (default: landing)
  --title <text>        Report title (for --html)
  --html <outFile>      Write self-contained interactive HTML redline report
  --sarif <outFile>     Write SARIF 2.1.0 report for GitHub Code Scanning / CI
  --format <fmt>        text | json | sarif (default: text)
  --json                Shorthand for --format json
  --fail-on <level>     block | warn | none (default: block)
  -h, --help            Show this help

Exit codes:
  0  Passed threshold
  1  Threshold exceeded (block/warn findings)
  2  CLI usage or file error
`;

interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgv(argv: readonly string[]): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  const valueFlags = new Set([
    "facts",
    "forbidden",
    "locale",
    "channel",
    "title",
    "html",
    "sarif",
    "format",
    "fail-on",
    "examples",
    "out",
  ]);
  const boolFlags = new Set(["json", "help"]);

  let i = 0;
  let endOfOptions = false;
  while (i < argv.length) {
    const arg = argv[i]!;
    if (endOfOptions) {
      positionals.push(arg);
      i += 1;
      continue;
    }
    if (arg === "--") {
      endOfOptions = true;
      i += 1;
      continue;
    }
    if (arg === "-h" || arg === "--help") {
      flags.help = true;
      i += 1;
      continue;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        const key = arg.slice(2, eq);
        const rawVal = arg.slice(eq + 1);
        if (boolFlags.has(key)) {
          if (rawVal === "true" || rawVal === "1") flags[key] = true;
          else if (rawVal === "false" || rawVal === "0") flags[key] = false;
          else throw new Error(`Invalid boolean value for --${key}: "${rawVal}"`);
          i += 1;
          continue;
        }
        if (valueFlags.has(key)) {
          if (!rawVal.trim()) throw new Error(`Empty value for --${key}`);
          flags[key] = rawVal;
          i += 1;
          continue;
        }
        throw new Error(`Unknown flag: --${key}`);
      }
      const key = arg.slice(2);
      if (valueFlags.has(key)) {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith("--") || /^-[A-Za-z]/.test(next) || !next.trim()) {
          throw new Error(`Missing value for --${key}`);
        }
        flags[key] = next;
        i += 2;
        continue;
      }
      if (boolFlags.has(key)) {
        flags[key] = true;
        i += 1;
        continue;
      }
      throw new Error(`Unknown flag: --${key}`);
    }
    if (arg.startsWith("-") && arg !== "-") {
      throw new Error(`Unknown flag: ${arg}`);
    }
    positionals.push(arg);
    i += 1;
  }

  const command = positionals[0] ?? "";
  return { command, positionals: positionals.slice(1), flags };
}

function readInputText(target: string): string {
  if (target === "-") {
    return fs.readFileSync(0, "utf8");
  }
  if (!fs.existsSync(target)) {
    throw new Error(`Input file not found: ${target}`);
  }
  return fs.readFileSync(target, "utf8");
}

function readFactsFile(filePath: string): string[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Facts file not found: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "").trim();
  if (!raw) return [];
  if (filePath.toLowerCase().endsWith(".json")) {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || !parsed.every((x) => typeof x === "string")) {
      throw new Error(`Facts JSON must be an array of strings: ${filePath}`);
    }
    return parsed.map((s) => s.trim()).filter(Boolean);
  }
  return raw
    .split(/\r\n?|\n/)
    .map((line) => line.replace(/^\s*[-*•]\s*/, "").trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

function validateLocale(raw: string | boolean | undefined): LocaleOption {
  const val = typeof raw === "string" ? raw : "auto";
  if (!(VALID_LOCALES as readonly string[]).includes(val)) {
    throw new Error(`Invalid --locale "${val}". Expected one of: ${VALID_LOCALES.join(", ")}`);
  }
  return val as LocaleOption;
}

function validateChannel(raw: string | boolean | undefined): Channel {
  const val = typeof raw === "string" ? raw : "landing";
  if (!(VALID_CHANNELS as readonly string[]).includes(val)) {
    throw new Error(`Invalid --channel "${val}". Expected one of: ${VALID_CHANNELS.join(", ")}`);
  }
  return val as Channel;
}

function validateFailThreshold(raw: string | boolean | undefined): FailThreshold {
  const val = typeof raw === "string" ? raw : "block";
  if (!(VALID_FAIL_THRESHOLDS as readonly string[]).includes(val)) {
    throw new Error(`Invalid --fail-on "${val}". Expected one of: ${VALID_FAIL_THRESHOLDS.join(", ")}`);
  }
  return val as FailThreshold;
}

type OutputFormat = "text" | "json" | "sarif";

function validateOutputFormat(
  rawFormat: string | boolean | undefined,
  jsonFlag: boolean
): OutputFormat {
  if (typeof rawFormat === "string") {
    if (rawFormat !== "text" && rawFormat !== "json" && rawFormat !== "sarif") {
      throw new Error(`Invalid --format "${rawFormat}". Expected one of: text, json, sarif`);
    }
    if (jsonFlag && rawFormat !== "json") {
      throw new Error(`Conflicting flags: --json cannot be combined with --format ${rawFormat}`);
    }
    return rawFormat;
  }
  return jsonFlag ? "json" : "text";
}

function exceedsThreshold(report: AuditReport, threshold: FailThreshold): boolean {
  if (threshold === "none") return false;
  if (threshold === "block") return report.counts.block > 0;
  return report.counts.block > 0 || report.counts.warn > 0;
}

function printAuditSummary(report: AuditReport): void {
  const status = report.scores.shippable ? "SHIPPABLE" : "HOLD";
  console.log(
    `[copy-unslop] ${status} | Overall ${report.scores.overall}/100 (${report.scores.grade}) | Slop ${report.scores.slop} | Trust ${report.scores.trust} | ${report.counts.block} block, ${report.counts.warn} warn, ${report.counts.info} info | locale=${report.locale} channel=${report.channel}`
  );
  for (const f of report.findings) {
    console.log(`  [${f.severity.toUpperCase()}] L${f.line} ${f.id}: "${f.matched}" — ${f.reason}`);
  }
}

function printDiffSummary(diff: DiffReport): void {
  const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  console.log(`[copy-unslop diff] ${diff.title}`);
  console.log(
    `  Overall: ${diff.before.scores.overall} -> ${diff.after.scores.overall} (${sign(diff.delta.overallDelta)}) | Slop: ${diff.before.scores.slop} -> ${diff.after.scores.slop} (${sign(diff.delta.slopDelta)}) | Trust: ${diff.before.scores.trust} -> ${diff.after.scores.trust} (${sign(diff.delta.trustDelta)})`
  );
  console.log(
    `  Blocks: ${diff.before.counts.block} -> ${diff.after.counts.block} | Warns: ${diff.before.counts.warn} -> ${diff.after.counts.warn} | Resolved ${diff.delta.resolvedCount}, Remaining ${diff.delta.remainingCount}, Introduced ${diff.delta.introducedCount}`
  );
}

interface ShowcaseMeta {
  title: string;
  summary: string;
  locale?: LocaleOption;
  channel?: Channel;
}

function runShowcase(examplesDir: string, outDir: string): void {
  if (!fs.existsSync(examplesDir)) {
    throw new Error(`Examples directory not found: ${examplesDir}`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const entries = fs
    .readdirSync(examplesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== "rendered")
    .sort((a, b) => a.name.localeCompare(b.name));

  const cards: ShowcaseCardItem[] = [];
  for (const entry of entries) {
    const dir = path.join(examplesDir, entry.name);
    const metaPath = path.join(dir, "meta.json");
    const beforePath = path.join(dir, "before.md");
    const afterPath = path.join(dir, "after.md");
    if (!fs.existsSync(metaPath) || !fs.existsSync(beforePath) || !fs.existsSync(afterPath)) continue;

    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as ShowcaseMeta;
    const factsPath = path.join(dir, "facts.txt");
    const facts = fs.existsSync(factsPath) ? readFactsFile(factsPath) : [];
    const diff = compareCopy(
      {
        text: fs.readFileSync(beforePath, "utf8"),
        locale: meta.locale ?? "auto",
        channel: meta.channel ?? "landing",
        facts,
      },
      { text: fs.readFileSync(afterPath, "utf8") },
      meta.title
    );
    const fileName = `${entry.name}.html`;
    fs.writeFileSync(path.join(outDir, fileName), renderDiffHtml(diff), "utf8");
    cards.push({
      slug: entry.name,
      title: meta.title,
      summary: meta.summary,
      href: fileName,
      diff,
    });
    printDiffSummary(diff);
  }

  fs.writeFileSync(path.join(outDir, "index.html"), renderShowcaseIndexHtml(cards), "utf8");
  console.log(`Rendered ${cards.length} interactive showcase report(s) into ${outDir}`);
}

function writeOutFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

const COMMAND_ALLOWED_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = {
  audit: new Set(["facts", "forbidden", "locale", "channel", "title", "html", "sarif", "format", "json", "fail-on", "help"]),
  diff: new Set(["facts", "forbidden", "locale", "channel", "title", "html", "sarif", "format", "json", "fail-on", "help"]),
  showcase: new Set(["examples", "out", "help"]),
  mcp: new Set(["help"]),
};

function validateCommandFlags(command: string, flags: Record<string, string | boolean>): void {
  const allowed = COMMAND_ALLOWED_FLAGS[command];
  if (!allowed) {
    throw new Error(`Unknown command "${command}". Run --help for usage.`);
  }
  for (const key of Object.keys(flags)) {
    if (!allowed.has(key)) {
      throw new Error(`Flag --${key} is not supported for command "${command}"`);
    }
  }
}

function main(): void {
  let parsed: ParsedArgs;
  try {
    parsed = parseArgv(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 2;
    return;
  }

  if (parsed.flags.help || !parsed.command) {
    console.log(HELP_TEXT);
    process.exitCode = 0;
    return;
  }

  try {
    validateCommandFlags(parsed.command, parsed.flags);

    if (parsed.command === "mcp") {
      if (parsed.positionals.length !== 0) {
        throw new Error(`mcp takes no positional arguments (got ${parsed.positionals.length})`);
      }
      startMcpStdioServer();
      return;
    }

    if (parsed.command === "showcase") {
      if (parsed.positionals.length !== 0) {
        throw new Error(`showcase takes no positional arguments (got ${parsed.positionals.length})`);
      }
      const examplesDir = typeof parsed.flags.examples === "string" ? parsed.flags.examples : "examples";
      const outDir = typeof parsed.flags.out === "string" ? parsed.flags.out : path.join(examplesDir, "rendered");
      runShowcase(examplesDir, outDir);
      process.exitCode = 0;
      return;
    }

    const locale = validateLocale(parsed.flags.locale);
    const channel = validateChannel(parsed.flags.channel);
    const failOn = validateFailThreshold(parsed.flags["fail-on"]);
    const facts = typeof parsed.flags.facts === "string" ? readFactsFile(parsed.flags.facts) : [];
    const forbidden =
      typeof parsed.flags.forbidden === "string"
        ? parsed.flags.forbidden
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    const outputFormat = validateOutputFormat(parsed.flags.format, Boolean(parsed.flags.json));
    const htmlOut = typeof parsed.flags.html === "string" ? parsed.flags.html : undefined;
    const sarifOut = typeof parsed.flags.sarif === "string" ? parsed.flags.sarif : undefined;
    const title = typeof parsed.flags.title === "string" ? parsed.flags.title : undefined;

    if (parsed.command === "audit") {
      if (parsed.positionals.length !== 1) {
        throw new Error(`audit requires exactly 1 input file path or '-' (got ${parsed.positionals.length})`);
      }
      const target = parsed.positionals[0]!;
      const text = readInputText(target);
      const report = auditCopy({ text, locale, channel, facts, forbidden, label: target });
      if (htmlOut) {
        writeOutFile(htmlOut, renderAuditHtml(report, title ?? `Audit · ${path.basename(target)}`));
      }
      if (sarifOut) {
        writeOutFile(sarifOut, renderAuditSarif(report, { uri: target }));
      }
      if (outputFormat === "json") {
        console.log(JSON.stringify(report, null, 2));
      } else if (outputFormat === "sarif") {
        process.stdout.write(renderAuditSarif(report, { uri: target }));
      } else {
        printAuditSummary(report);
      }
      process.exitCode = exceedsThreshold(report, failOn) ? 1 : 0;
      return;
    }

    if (parsed.command === "diff") {
      if (parsed.positionals.length !== 2) {
        throw new Error(`diff requires exactly 2 file paths: <beforeFile> <afterFile> (got ${parsed.positionals.length})`);
      }
      const beforePath = parsed.positionals[0]!;
      const afterPath = parsed.positionals[1]!;
      const diff = compareCopy(
        { text: readInputText(beforePath), locale, channel, facts, forbidden, label: beforePath },
        { text: readInputText(afterPath), label: afterPath },
        title ?? `${path.basename(beforePath)} -> ${path.basename(afterPath)}`
      );
      if (htmlOut) {
        writeOutFile(htmlOut, renderDiffHtml(diff));
      }
      if (sarifOut) {
        writeOutFile(sarifOut, renderAuditSarif(diff.after, { uri: afterPath }));
      }
      if (outputFormat === "json") {
        console.log(JSON.stringify(diff, null, 2));
      } else if (outputFormat === "sarif") {
        process.stdout.write(renderAuditSarif(diff.after, { uri: afterPath }));
      } else {
        printDiffSummary(diff);
      }
      process.exitCode = exceedsThreshold(diff.after, failOn) ? 1 : 0;
      return;
    }

    throw new Error(`Unknown command "${parsed.command}". Run --help for usage.`);
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 2;
    return;
  }
}

main();
