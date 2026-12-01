import { randomBytes } from "node:crypto";

import { formatMoney, money } from "@academorix/domain";

import { boundedPreview, type OutsidePreview } from "./outside-rule";

/*
 * MCP elicitation for a write an outside assistant asked for (ACA-2723; MCP 2025-06-18
 * `elicitation/create`). Pure: no Encore import (elicitation-rule.test.ts).
 *
 * The server asks the HOST to show the person a form; the host answers with the person's choice in
 * a JSON-RPC response of its own, outside the model (the model never sees or fills the form). The
 * request travels on the tool call's event stream; the answer comes back as a separate POST carrying
 * the elicitation's server-issued id (`el.` + 128 random bits), which is single use, bound to the
 * approval and its preview, to the person and to the asking connection, and short-lived.
 *
 * Only the host's `accept` with `approve: true` exactly approves; `decline` declines; `cancel`
 * (dismissed) leaves the approval waiting in Academorix. Anything else is ignored.
 */

/** The header carrying the MCP session id the server issued at `initialize`. */
export const MCP_SESSION_HEADER = "mcp-session-id";

export const newElicitationId = (): string => `el.${randomBytes(16).toString("base64url")}`;
export const newMcpSessionId = (): string => `mcps.${randomBytes(24).toString("base64url")}`;

export const elicitationIdShape = (v: unknown): v is string =>
  typeof v === "string" && /^el\.[A-Za-z0-9_-]{22}$/.test(v);

export const mcpSessionIdShape = (v: unknown): v is string =>
  typeof v === "string" && /^mcps\.[A-Za-z0-9_-]{32}$/.test(v);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether the client declared the elicitation capability in its `initialize` params. */
export function clientSupportsElicitation(initializeParams: unknown): boolean {
  if (!isRecord(initializeParams)) return false;
  const caps = initializeParams.capabilities;
  return isRecord(caps) && isRecord(caps.elicitation);
}

/** Whether the client accepts a server-sent event stream for this POST (`Accept`). */
export function acceptsEventStream(accept: unknown): boolean {
  if (typeof accept !== "string") return false;
  return accept
    .split(",")
    .map((p) => p.split(";")[0]?.trim().toLowerCase())
    .some((t) => t === "text/event-stream");
}

/** A JSON-RPC response message (the host's answer to a server request): no method, an id, a result or an error. */
export interface RpcResponseMessage {
  id: string | number;
  result?: unknown;
  error?: unknown;
}

export function rpcResponseMessage(v: unknown): RpcResponseMessage | null {
  if (!isRecord(v) || v.jsonrpc !== "2.0" || "method" in v) return null;
  const id = v.id;
  if (typeof id !== "string" && typeof id !== "number") return null;
  if (!("result" in v) && !("error" in v)) return null;
  return { id, result: v.result, error: v.error };
}

export type ElicitationAnswer = "approve" | "decline" | "cancel" | "invalid";

/**
 * The person's choice in the host's answer. `accept` approves only with `approve: true` exactly
 * (a missing, false or other value is a decline: the person opened the form and did not tick it).
 */
export function elicitationAnswerOf(msg: RpcResponseMessage): ElicitationAnswer {
  if (msg.error !== undefined) return "cancel";
  const r = msg.result;
  if (!isRecord(r)) return "invalid";
  if (r.action === "decline") return "decline";
  if (r.action === "cancel") return "cancel";
  if (r.action !== "accept") return "invalid";
  const content = r.content;
  return isRecord(content) && content.approve === true ? "approve" : "decline";
}

/** The `elicitation/create` params the host shows the person. */
export function elicitationParams(preview: OutsidePreview): {
  message: string;
  requestedSchema: {
    type: "object";
    properties: {
      approve: { type: "boolean"; title: string; description: string; default: false };
    };
    required: ["approve"];
  };
} {
  const p = boundedPreview(preview);
  const amount = p.amount
    ? `Amount: ${formatMoney(money(p.amount.amountMinor, p.amount.currency))}`
    : null;
  const message = [
    "Academorix asks you to approve a change your assistant prepared.",
    "",
    p.title,
    ...p.lines.map((l) => `- ${l}`),
    ...(amount ? [amount] : []),
    "",
    "Only you can approve it here. Nothing changes unless you tick Approve and submit.",
  ].join("\n");
  return {
    message,
    requestedSchema: {
      type: "object",
      properties: {
        approve: {
          type: "boolean",
          title: "Approve this change",
          description: "Tick to approve exactly the change shown above, once.",
          default: false,
        },
      },
      required: ["approve"],
    },
  };
}

/** One server-sent event carrying one JSON-RPC message. */
export const sseEvent = (msg: unknown): string =>
  `event: message\ndata: ${JSON.stringify(msg)}\n\n`;

/** A comment line that keeps a waiting stream open through proxies. */
export const SSE_KEEPALIVE = ": waiting for the person\n\n";
