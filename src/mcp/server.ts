import readline from "node:readline";
import {
  VALID_CHANNELS,
  VALID_LOCALES,
  type Channel,
  type LocaleOption,
} from "../domain/types.js";
import { auditCopy } from "../engine/audit.js";
import { compareCopy } from "../engine/diff.js";
import { renderAuditHtml, renderDiffHtml } from "../report/html.js";

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

const TOOLS = [
  {
    name: "copy_unslop_audit",
    description:
      "Deterministically audit commercial copy, Markdown, or HTML for AI slop, ungrounded numeric/authority claims, and EN/ZH/JA ad-law compliance.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Copy, Markdown, or HTML string to audit." },
        locale: { type: "string", enum: ["auto", "en", "zh", "ja"], default: "auto" },
        channel: {
          type: "string",
          enum: ["landing", "launch", "social", "ad", "ecommerce"],
          default: "landing",
        },
        facts: {
          type: "array",
          items: { type: "string" },
          description: "Optional whitelist of verified product facts, prices, specs, and certifications.",
        },
        forbidden: {
          type: "array",
          items: { type: "string" },
          description: "Optional custom forbidden claims.",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "copy_unslop_diff",
    description:
      "Compare Before and After commercial copy versions and return deterministic score deltas, resolved findings, and line diffs.",
    inputSchema: {
      type: "object",
      properties: {
        before: { type: "string", description: "Original AI-slop copy." },
        after: { type: "string", description: "Rewritten copy." },
        title: { type: "string", description: "Report title." },
        locale: { type: "string", enum: ["auto", "en", "zh", "ja"], default: "auto" },
        channel: {
          type: "string",
          enum: ["landing", "launch", "social", "ad", "ecommerce"],
          default: "landing",
        },
        facts: { type: "array", items: { type: "string" } },
        forbidden: { type: "array", items: { type: "string" } },
      },
      required: ["before", "after"],
    },
  },
  {
    name: "copy_unslop_render_html",
    description:
      "Render a self-contained interactive HTML redline report for either a single audit or a Before/After comparison.",
    inputSchema: {
      type: "object",
      properties: {
        before: { type: "string", description: "Copy to audit (or Before copy when after is also provided)." },
        after: { type: "string", description: "Optional rewritten copy for Before/After diff mode." },
        title: { type: "string" },
        locale: { type: "string", enum: ["auto", "en", "zh", "ja"], default: "auto" },
        channel: {
          type: "string",
          enum: ["landing", "launch", "social", "ad", "ecommerce"],
          default: "landing",
        },
        facts: { type: "array", items: { type: "string" } },
        forbidden: { type: "array", items: { type: "string" } },
      },
      required: ["before"],
    },
  },
] as const;

function parseOptionalStringArray(val: unknown, field: string): string[] | undefined {
  if (val === undefined) return undefined;
  if (!Array.isArray(val) || !val.every((x) => typeof x === "string")) {
    throw new Error(`Invalid parameter "${field}": expected string[]`);
  }
  return val;
}

function parseOptionalLocale(val: unknown): LocaleOption {
  if (val === undefined) return "auto";
  if (typeof val !== "string" || !(VALID_LOCALES as readonly string[]).includes(val)) {
    throw new Error(`Invalid parameter "locale": expected one of ${VALID_LOCALES.join(", ")}`);
  }
  return val as LocaleOption;
}

function parseOptionalChannel(val: unknown): Channel {
  if (val === undefined) return "landing";
  if (typeof val !== "string" || !(VALID_CHANNELS as readonly string[]).includes(val)) {
    throw new Error(`Invalid parameter "channel": expected one of ${VALID_CHANNELS.join(", ")}`);
  }
  return val as Channel;
}

function toolError(id: string | number | null, message: string): Record<string, unknown> {
  return {
    jsonrpc: "2.0",
    id,
    result: { isError: true, content: [{ type: "text", text: message }] },
  };
}

export function handleMcpRequest(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Invalid Request: expected JSON-RPC object" },
    };
  }

  const req = raw as JsonRpcRequest;
  const reqId = req.id === undefined ? null : req.id;

  if (typeof req.method !== "string" || !req.method.trim()) {
    return {
      jsonrpc: "2.0",
      id: reqId,
      error: { code: -32600, message: "Invalid Request: missing method string" },
    };
  }

  if (req.method === "notifications/initialized" || req.id === undefined) {
    return null;
  }

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id: req.id,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "copy-unslop", version: "1.0.0" },
      },
    };
  }

  if (req.method === "ping") {
    return { jsonrpc: "2.0", id: req.id, result: {} };
  }

  if (req.method === "tools/list") {
    return { jsonrpc: "2.0", id: req.id, result: { tools: TOOLS } };
  }

  if (req.method === "tools/call") {
    const params = req.params ?? {};
    const name = typeof params.name === "string" ? params.name : "";
    const args =
      params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};

    try {
      if (name === "copy_unslop_audit") {
        if (typeof args.text !== "string") {
          return toolError(req.id, "Missing required string parameter: text");
        }
        const report = auditCopy({
          text: args.text,
          locale: parseOptionalLocale(args.locale),
          channel: parseOptionalChannel(args.channel),
          facts: parseOptionalStringArray(args.facts, "facts"),
          forbidden: parseOptionalStringArray(args.forbidden, "forbidden"),
        });
        return {
          jsonrpc: "2.0",
          id: req.id,
          result: { content: [{ type: "text", text: JSON.stringify(report, null, 2) }] },
        };
      }

      if (name === "copy_unslop_diff") {
        if (typeof args.before !== "string" || typeof args.after !== "string") {
          return toolError(req.id, "Missing required string parameters: before and after");
        }
        const diff = compareCopy(
          {
            text: args.before,
            locale: parseOptionalLocale(args.locale),
            channel: parseOptionalChannel(args.channel),
            facts: parseOptionalStringArray(args.facts, "facts"),
            forbidden: parseOptionalStringArray(args.forbidden, "forbidden"),
          },
          { text: args.after },
          typeof args.title === "string" ? args.title : "Copy Unslop Redline Diff"
        );
        return {
          jsonrpc: "2.0",
          id: req.id,
          result: { content: [{ type: "text", text: JSON.stringify(diff, null, 2) }] },
        };
      }

      if (name === "copy_unslop_render_html") {
        if (typeof args.before !== "string") {
          return toolError(req.id, "Missing required string parameter: before");
        }
        const locale = parseOptionalLocale(args.locale);
        const channel = parseOptionalChannel(args.channel);
        const facts = parseOptionalStringArray(args.facts, "facts");
        const forbidden = parseOptionalStringArray(args.forbidden, "forbidden");
        const title = typeof args.title === "string" ? args.title : "Copy Unslop Report";

        const html =
          typeof args.after === "string"
            ? renderDiffHtml(
                compareCopy(
                  { text: args.before, locale, channel, facts, forbidden },
                  { text: args.after },
                  title
                )
              )
            : renderAuditHtml(
                auditCopy({ text: args.before, locale, channel, facts, forbidden }),
                title
              );
        return {
          jsonrpc: "2.0",
          id: req.id,
          result: { content: [{ type: "text", text: html }] },
        };
      }
    } catch (err) {
      return toolError(req.id, err instanceof Error ? err.message : String(err));
    }

    return {
      jsonrpc: "2.0",
      id: req.id,
      error: { code: -32601, message: `Unknown tool: ${name}` },
    };
  }

  return {
    jsonrpc: "2.0",
    id: req.id,
    error: { code: -32601, message: `Method not found: ${req.method}` },
  };
}

export function startMcpStdioServer(): void {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Parse error";
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: msg } })}\n`
      );
      return;
    }
    const resp = handleMcpRequest(parsed);
    if (resp) {
      process.stdout.write(`${JSON.stringify(resp)}\n`);
    }
  });
}
