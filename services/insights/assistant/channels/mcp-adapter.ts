import {
  INTERNAL_ERROR,
  INVALID_PARAMS,
  INVALID_REQUEST,
  MCP_AI_OFF,
  MCP_CLIENT_BLOCKED,
  MCP_CONSENT_REQUIRED,
  MCP_POLICY_OFF,
  MCP_PROTOCOL_VERSION,
  MCP_RATE_LIMITED,
  MCP_SIGN_IN,
  METHOD_NOT_FOUND,
  type RpcRequest,
  type RpcResponse,
} from "../mcp/protocol";
import type { TurnOutcomeWord } from "./brain";
import type { ChannelAdapter } from "./adapter";

/*
 * ACA-2717 — the MCP adapter (spec 058 E.42). Pure: JSON-RPC 2.0 in, the brain's tool messages;
 * the tool engine's replies, JSON-RPC 2.0 out. On MCP the person's own assistant runs the model, so
 * the brain's face here is the tool engine: the same shared billing tools, AI consent, minors rule,
 * residency, AI permissions, the academy's AI policy, connector consent and approvals as every
 * other channel. Nothing in this file decides anything: it names methods, copies the call's name
 * and arguments, and spells the replies in MCP's words and error codes.
 *
 * The engines are the two MCP endpoints of `mcp/` (ACA-2725): the session endpoint
 * (`mcp/legacy.ts` `handleMcp`, `POST /assistant/mcp`) and the OAuth server (`mcp/server.ts`
 * `handleOAuthMcp`). Both record each tool call with its channel through `rpcTurnOutcome`
 * (channels/turn-log.ts `logMcpToolTurn`). The codes are `mcp/protocol.ts`'s, one set for both:
 * over an allowance is -32007 there, since -32005 is the OAuth server's "not available here".
 */

export {
  MCP_AI_OFF,
  MCP_CLIENT_BLOCKED,
  MCP_CONSENT_REQUIRED,
  MCP_POLICY_OFF,
  MCP_PROTOCOL_VERSION,
  MCP_RATE_LIMITED,
};
export type { RpcRequest, RpcResponse };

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
  /** The academy's AI policy has MCP off, or none of the caller's roles may connect (ACA-2744). */
  | "policy_off"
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
  invalid_request: INVALID_REQUEST,
  not_signed_in: MCP_SIGN_IN,
  ai_off: MCP_AI_OFF,
  policy_off: MCP_POLICY_OFF,
  consent_required: MCP_CONSENT_REQUIRED,
  rate_limited: MCP_RATE_LIMITED,
  client_blocked: MCP_CLIENT_BLOCKED,
  invalid_params: INVALID_PARAMS,
  method_not_found: METHOD_NOT_FOUND,
  internal: INTERNAL_ERROR,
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

/**
 * The turn outcome a tool call settles, read from the JSON-RPC response an MCP endpoint answered
 * (`mcp/legacy.ts`, `mcp/server.ts`); null for any other method, a notification or no response. A
 * JSON-RPC error or a tool error is `refused`; a write that waits for the person's approval in
 * Academorix (`needsConfirmation`, billing-tools.ts `waitingResult`) is `paused`.
 */
export function rpcTurnOutcome(
  m: ToolInbound,
  response: RpcResponse | null,
): TurnOutcomeWord | null {
  if (m.kind !== "call_tool" || !response) return null;
  if ("error" in response) return "refused";
  if (field(response.result, "isError") === true) return "refused";
  return field(field(response.result, "structuredContent"), "needsConfirmation") === true
    ? "paused"
    : "answered";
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
