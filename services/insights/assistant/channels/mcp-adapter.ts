import type { TurnOutcomeWord } from "./brain";
import type { ChannelAdapter } from "./adapter";

/*
 * ACA-2717 — the MCP adapter (spec 058 E.42, `POST /assistant/mcp`). Pure: JSON-RPC 2.0 in, the
 * brain's tool messages; the tool engine's replies (mcp.ts `serveTools`), JSON-RPC 2.0 out. On MCP
 * the person's own assistant runs the model, so the brain's face here is the tool engine: the same
 * shared billing tools, AI consent, minors rule, residency, AI permissions, connector consent and
 * approvals as every other channel. Nothing in this file decides anything: it names methods, copies
 * the call's name and arguments, and spells the replies in MCP's words and error codes.
 */

export const MCP_PROTOCOL_VERSION = "2025-06-18";
/** JSON-RPC error code when Academorix AI is off (platform or academy switch). */
export const MCP_AI_OFF = -32003;
/** JSON-RPC error code when consent is required and no live grant matches (`ai.connectors.consent`). */
export const MCP_CONSENT_REQUIRED = -32004;
/** JSON-RPC error code over an allowance (ACA-2746); `data.retryAfter` holds the seconds to wait. */
export const MCP_RATE_LIMITED = -32005;
/** JSON-RPC error code when an operator blocked this app (kill switch level 5, ACA-2746). */
export const MCP_CLIENT_BLOCKED = -32006;

export interface RpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export type RpcResponse =
  | { jsonrpc: "2.0"; id: string | number | null; result: unknown }
  | {
      jsonrpc: "2.0";
      id: string | number | null;
      error: { code: number; message: string; data?: { retryAfter: number } };
    };

/** What the outside assistant asked for, in the brain's words. */
export type ToolInbound =
  | { kind: "invalid" }
  /** `params` as the client sent them (what it declares, e.g. elicitation, ACA-2723); never identity. */
  | { kind: "initialize"; params?: Record<string, unknown> }
  | { kind: "ping" }
  | { kind: "list_tools" }
  | { kind: "call_tool"; name: unknown; args: unknown }
  | { kind: "notification" }
  | { kind: "other"; method: string };

/** A pending write the person is asked to approve in Academorix (the tool answer carries it). */
export interface ToolApprovalRequest {
  token: string;
}

/** One tool's answer: the text the assistant reads, the structured facts, an approval request. */
export interface ToolAnswer {
  text: string;
  structured?: unknown;
  isError?: boolean;
  approval?: ToolApprovalRequest;
}

export type ToolRefusalReason =
  | "invalid_request"
  | "not_signed_in"
  | "ai_off"
  | "consent_required"
  | "rate_limited"
  | "client_blocked"
  | "invalid_params"
  | "method_not_found"
  | "internal";

/** The tool engine's reply. */
export type ToolReply =
  | { kind: "session" }
  | { kind: "pong" }
  | { kind: "tools"; tools: readonly unknown[] }
  | { kind: "tool_result"; answer: ToolAnswer }
  /** `retryAfter`: the seconds to wait, on `rate_limited` only (ACA-2746). */
  | { kind: "refused"; reason: ToolRefusalReason; message: string; retryAfter?: number }
  | { kind: "silent" };

/** JSON-RPC's code for each refusal. */
export const RPC_CODE: Readonly<Record<ToolRefusalReason, number>> = {
  invalid_request: -32600,
  not_signed_in: -32001,
  ai_off: MCP_AI_OFF,
  consent_required: MCP_CONSENT_REQUIRED,
  rate_limited: MCP_RATE_LIMITED,
  client_blocked: MCP_CLIENT_BLOCKED,
  invalid_params: -32602,
  method_not_found: -32601,
  internal: -32603,
};

export const MCP_SERVER_INSTRUCTIONS =
  "Billing tools for one family at one academy. A booking or cancel never runs on your say-so: call the write tool and show its preview; the person approves it in Academorix (never in this chat), and only then call it again with the same arguments and the confirmationToken.";

const field = (v: unknown, k: string): unknown =>
  typeof v === "object" && v !== null ? Reflect.get(v, k) : undefined;

/** The JSON-RPC id the response carries (null when the request had none or was unreadable). */
const idOf = (raw: unknown): string | number | null => {
  const id = field(raw, "id");
  return typeof id === "string" || typeof id === "number" ? id : null;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A request without an id is a notification: it gets no response. */
const isNotification = (raw: unknown): boolean => field(raw, "id") === undefined;

/** MCP's tool result shape for one answer. */
export function mcpToolResult(a: ToolAnswer): {
  content: { type: "text"; text: string }[];
  structuredContent?: unknown;
  isError?: boolean;
} {
  return {
    content: [{ type: "text", text: a.text }],
    ...(a.structured === undefined ? {} : { structuredContent: a.structured }),
    ...(a.isError ? { isError: true } : {}),
  };
}

/** The turn outcome a tool call settles (recorded with the channel); null for anything else. */
export function toolOutcome(m: ToolInbound, r: ToolReply): TurnOutcomeWord | null {
  if (m.kind !== "call_tool") return null;
  if (r.kind !== "tool_result") return "refused";
  if (r.answer.approval) return "paused";
  return r.answer.isError ? "refused" : "answered";
}

/** The adapter reads the request body (parsed JSON, so `unknown`) field by field and trusts none of it. */
export const mcpAdapter: ChannelAdapter<unknown, RpcResponse, ToolInbound, ToolReply> = {
  channel: "mcp",
  parse(raw) {
    const method = field(raw, "method");
    if (field(raw, "jsonrpc") !== "2.0" || typeof method !== "string") return { kind: "invalid" };
    switch (method) {
      case "initialize": {
        const params = field(raw, "params");
        return isRecord(params) ? { kind: "initialize", params } : { kind: "initialize" };
      }
      case "ping":
        return { kind: "ping" };
      case "tools/list":
        return { kind: "list_tools" };
      case "tools/call": {
        const params = field(raw, "params");
        return {
          kind: "call_tool",
          name: field(params, "name"),
          args: field(params, "arguments") ?? {},
        };
      }
      default:
        return method.startsWith("notifications/")
          ? { kind: "notification" }
          : { kind: "other", method };
    }
  },
  render(reply, raw) {
    if (reply.kind === "silent" || isNotification(raw)) return [];
    const id = idOf(raw);
    switch (reply.kind) {
      case "refused":
        return [
          {
            jsonrpc: "2.0",
            id,
            error: {
              code: RPC_CODE[reply.reason],
              message: reply.message,
              ...(reply.retryAfter === undefined ? {} : { data: { retryAfter: reply.retryAfter } }),
            },
          },
        ];
      case "session":
        return [
          {
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: MCP_PROTOCOL_VERSION,
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: "academorix-billing", version: "1.0.0" },
              instructions: MCP_SERVER_INSTRUCTIONS,
            },
          },
        ];
      case "pong":
        return [{ jsonrpc: "2.0", id, result: {} }];
      case "tools":
        return [{ jsonrpc: "2.0", id, result: { tools: reply.tools } }];
      case "tool_result":
        return [{ jsonrpc: "2.0", id, result: mcpToolResult(reply.answer) }];
    }
  },
};
