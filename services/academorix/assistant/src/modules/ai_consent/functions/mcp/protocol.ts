/*
 * The MCP wire (ACA-2725): JSON-RPC 2.0 over MCP's streamable HTTP transport. Pure.
 *
 * Versions. The server speaks 2025-06-18 and supports 2025-11-25: `initialize` answers the version
 * the client asked for when it is one of those two, otherwise 2025-06-18 (the client then decides
 * whether it can talk to us). After `initialize` a client sends `MCP-Protocol-Version` on every
 * request; a value we don't support is refused with 400 (streamable HTTP, "Protocol Version
 * Header"). A request without the header is read as the version `initialize` negotiated.
 *
 * Messages. One JSON-RPC request per POST and one JSON answer (no server-sent stream, no session
 * id: every message is checked on its own). A notification or a response from the client is
 * accepted with 202 and no body. JSON-RPC batches were dropped by 2025-06-18 and are refused.
 */

/** The version answered when a client asks for one we don't speak (the version we were built on). */
export const MCP_PROTOCOL_VERSION = "2025-06-18";
/** The newest version this server supports. */
export const MCP_LATEST_PROTOCOL_VERSION = "2025-11-25";

export type McpProtocolVersion = "2025-06-18" | "2025-11-25";

/** Every version this server speaks, newest first. */
export const MCP_SUPPORTED_VERSIONS: readonly McpProtocolVersion[] = [
  MCP_LATEST_PROTOCOL_VERSION,
  MCP_PROTOCOL_VERSION,
];

export const isSupportedVersion = (v: unknown): v is McpProtocolVersion =>
  typeof v === "string" && MCP_SUPPORTED_VERSIONS.some((s) => s === v);

/** The version `initialize` answers for what the client asked (spec "Version Negotiation"). */
export function negotiateVersion(requested: unknown): McpProtocolVersion {
  return isSupportedVersion(requested) ? requested : MCP_PROTOCOL_VERSION;
}

/**
 * Whether the `MCP-Protocol-Version` header is acceptable: absent (the version negotiated at
 * `initialize` applies) or one we speak. Anything else is a 400.
 */
export function protocolHeaderAccepted(header: string | readonly string[] | undefined): boolean {
  if (header === undefined) return true;
  if (typeof header !== "string") return false;
  return isSupportedVersion(header.trim());
}

// --- JSON-RPC ---------------------------------------------------------------------------------

export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;
export const INTERNAL_ERROR = -32603;
/** Server-defined: sign in first (no member, no academy). */
export const MCP_SIGN_IN = -32001;
/** Server-defined: Academorix AI is off (platform switch, the academy's switch, or a minor). */
export const MCP_AI_OFF = -32003;
/** Server-defined: no live grant / connection covers this (consent, scope). */
export const MCP_CONSENT_REQUIRED = -32004;
/** Server-defined: the MCP server is not available for this academy (`ai.mcp.server` off). */
export const MCP_SERVER_OFF = -32005;
/** Server-defined: an operator blocked this app (kill switch level 5, ACA-2746). */
export const MCP_CLIENT_BLOCKED = -32006;
/**
 * Server-defined: over an allowance (ACA-2746); `data.retryAfter` holds the seconds to wait. W2 had
 * -32005 on the session endpoint; the merge with the OAuth server (ACA-2726) moved it here, since
 * -32005 is `MCP_SERVER_OFF` there. Clients read `data.retryAfter`, never the number.
 */
export const MCP_RATE_LIMITED = -32007;
/**
 * The academy's AI policy (ACA-2744, `ai.policies`) has MCP off, or none of the caller's roles may
 * connect an outside assistant: read on every message, so a change applies to the next one.
 */
export const MCP_POLICY_OFF = -32008;

export type RpcId = string | number | null;

export interface RpcRequest {
  jsonrpc: "2.0";
  id?: RpcId;
  method: string;
  params?: Record<string, unknown>;
}

/** What an error may carry besides its words: the seconds to wait over an allowance (ACA-2746). */
export interface RpcErrorData {
  retryAfter: number;
}

export type RpcResponse =
  | { jsonrpc: "2.0"; id: RpcId; result: unknown }
  | { jsonrpc: "2.0"; id: RpcId; error: { code: number; message: string; data?: RpcErrorData } };

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: RpcErrorData,
  ) {
    super(message);
  }
}

export const rpcError = (
  id: RpcId,
  code: number,
  message: string,
  data?: RpcErrorData,
): RpcResponse => ({
  jsonrpc: "2.0",
  id,
  error: { code, message, ...(data ? { data } : {}) },
});

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const validId = (v: unknown): v is RpcId =>
  v === null || typeof v === "string" || (typeof v === "number" && Number.isFinite(v));

/** What one POST body is. */
export type ParsedMessage =
  /** A request (has an id) or a notification (no id) from the client. */
  | { kind: "request"; msg: RpcRequest }
  /** A response the client sends back (to a request we never make): accepted, ignored. */
  | { kind: "response" }
  /** Not acceptable: the JSON-RPC error and the HTTP status to answer with. */
  | { kind: "invalid"; status: 400; error: RpcResponse };

/** Reads one POST body as a JSON-RPC message. Never throws. */
export function parseMessage(body: string): ParsedMessage {
  let v: unknown;
  try {
    v = JSON.parse(body);
  } catch {
    return { kind: "invalid", status: 400, error: rpcError(null, PARSE_ERROR, "Parse error") };
  }
  if (Array.isArray(v))
    return {
      kind: "invalid",
      status: 400,
      error: rpcError(null, INVALID_REQUEST, "Batching not supported"),
    };
  if (!isRecord(v) || v.jsonrpc !== "2.0")
    return {
      kind: "invalid",
      status: 400,
      error: rpcError(null, INVALID_REQUEST, "Invalid request"),
    };
  const id = Object.hasOwn(v, "id") ? v.id : undefined;
  if (id !== undefined && !validId(id))
    return {
      kind: "invalid",
      status: 400,
      error: rpcError(null, INVALID_REQUEST, "Invalid request"),
    };
  if (typeof v.method !== "string") {
    if (Object.hasOwn(v, "result") || Object.hasOwn(v, "error")) return { kind: "response" };
    return {
      kind: "invalid",
      status: 400,
      error: rpcError(id ?? null, INVALID_REQUEST, "Invalid request"),
    };
  }
  if (v.params !== undefined && !isRecord(v.params))
    return {
      kind: "invalid",
      status: 400,
      error: rpcError(id ?? null, INVALID_PARAMS, "params must be an object"),
    };
  const msg: RpcRequest = {
    jsonrpc: "2.0",
    method: v.method,
    ...(id !== undefined ? { id } : {}),
    ...(isRecord(v.params) ? { params: v.params } : {}),
  };
  return { kind: "request", msg };
}

/** A notification: no id at all (an explicit null id is a request). */
export const isNotification = (msg: Pick<RpcRequest, "id">): boolean => msg.id === undefined;

/** A tool's answer (MCP `CallToolResult`). */
export interface ToolResult {
  content: { type: "text"; text: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}

export const toolText = (text: string, structured?: unknown): ToolResult => ({
  content: [{ type: "text", text }],
  ...(structured === undefined ? {} : { structuredContent: structured }),
});

export const toolError = (text: string): ToolResult => ({
  content: [{ type: "text", text }],
  isError: true,
});

/** A tool call's arguments: an object, or nothing (= `{}`); anything else is invalid params. */
export function callArguments(
  params: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const raw = params?.arguments;
  if (raw === undefined || raw === null) return {};
  if (!isRecord(raw)) throw new RpcError(INVALID_PARAMS, "params.arguments must be an object");
  return raw;
}

/** The tool name of a `tools/call`, or invalid params. */
export function callName(params: Record<string, unknown> | undefined): string {
  const name = params?.name;
  if (typeof name !== "string" || !name)
    throw new RpcError(INVALID_PARAMS, "params.name is required");
  return name;
}

/**
 * `tools/list` and `prompts/list` return everything in one page: a cursor we never issued is
 * invalid params (spec "Pagination").
 */
export function assertNoCursor(params: Record<string, unknown> | undefined): void {
  if (params?.cursor !== undefined) throw new RpcError(INVALID_PARAMS, "Invalid cursor");
}

// --- what a refused caller reads ----------------------------------------------------------------

export const CONSENT_REQUIRED =
  "Connect this assistant in Academorix first (Settings → AI → Connected apps), or connect it again: the grant expired or was revoked.";
/** The session endpoint where the pasted token is retired and the caller holds no live grant (ACA-2726). */
export const CONNECT_WITH_OAUTH =
  "Academorix no longer takes a pasted connector code here. Add Academorix as a connector in your assistant: it signs in with OAuth, and the person approves it in Academorix.";
export const SCOPE_MISSING =
  "This assistant isn't allowed to do that. The person can connect it again with more access.";
export const TOOL_UNAVAILABLE =
  "This tool isn't available for this person at this academy: their role or the academy's AI settings leave it out.";
export const SERVER_OFF =
  "Academorix tools for outside assistants aren't available for this academy.";
