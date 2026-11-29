import type { IncomingMessage } from "node:http";

import type { AiPermissionId } from "@academorix/domain";
import { api } from "encore.dev/api";
import { ai } from "~encore/clients";
import { getAuthData } from "~encore/auth";

import { coded } from "../../../lib/errors";
import type { AuthData } from "../../../lib/auth-data";
import {
  connectorsOn,
  liveConnectorGrant,
  pastedTokenRetired,
  recordConnectorUse,
  type LiveConnectorGrant,
} from "../connectors";
import { legacyMcpPath, needsGrant } from "../connectors/retirement";
import { callerIsMinorAthlete, MINOR_AI_OFF } from "../minors";
import { aiPermissionsFor, NOT_PERMITTED } from "../permissions";
import { ARGUMENT_REFUSED, undeclaredArguments } from "../security/deputy-rules";
import {
  BILLING_TOOL_SCOPE,
  callBillingTool,
  isBillingTool,
  MCP_TOOL_PERMISSION,
  MCP_TOOLS,
} from "./billing-tools";
import {
  CONNECT_WITH_OAUTH,
  CONSENT_REQUIRED,
  INTERNAL_ERROR,
  INVALID_PARAMS,
  INVALID_REQUEST,
  MCP_AI_OFF,
  MCP_CONSENT_REQUIRED,
  MCP_PROTOCOL_VERSION,
  MCP_SIGN_IN,
  METHOD_NOT_FOUND,
  RpcError,
  SCOPE_MISSING,
  toolError,
  type RpcRequest,
  type RpcResponse,
} from "./protocol";

export {
  CONNECT_WITH_OAUTH,
  CONSENT_REQUIRED,
  MCP_AI_OFF,
  MCP_CONSENT_REQUIRED,
  MCP_PROTOCOL_VERSION,
  MCP_TOOL_PERMISSION,
  MCP_TOOLS,
  SCOPE_MISSING,
};

/*
 * The session MCP endpoint, `POST /assistant/mcp` (spec 058 E.42), on the shared billing tools
 * (billing-tools.ts). New clients connect to the OAuth server (endpoint.ts, server.ts) instead.
 *
 * Retired with the pasted connector token (ACA-2726, connectors/retirement.ts): where OAuth is on
 * for the academy, every message but ping needs the token of a live grant the person gave before
 * (minting stopped there), whatever `ai.connectors.consent` says; once those grants expire or are
 * revoked every message is refused with CONNECT_WITH_OAUTH, so the header path is gone for that
 * academy. Where OAuth is off (production today), nothing changes:
 *
 * A client signs in with the person's own session; the academy is the session's (AGENTS.md rule
 * 10). Outside assistant consent (`ai.connectors.consent`, plan ai-full-scope §14; off = exactly
 * the session): every message but ping also needs the connector token of a live, unexpired,
 * unrevoked grant the person gave this app (connectors.ts), sent as `X-Academorix-Connector`.
 * tools/list shows only the tools its scopes cover; a call outside them is refused; each call is
 * audited. AI permissions (`ai.permissions`; off = no change): each tool needs its permission,
 * resolved like the chat's. Every result passes `guardModelFacts`, and a call with an argument its
 * schema doesn't declare (a tenant, an academy or a scope above all) is refused.
 */

/** The header an outside assistant sends its connector token in. */
export const CONNECTOR_HEADER = "x-academorix-connector";
const MAX_BODY = 64 * 1024;

type Caller = AuthData & { tenantID: string; userID: string };

const permissionOf = (tool: string): AiPermissionId | undefined =>
  isBillingTool(tool) ? MCP_TOOL_PERMISSION[tool] : undefined;

/**
 * One JSON-RPC message → its response (null for a notification). Product errors from a tool
 * (not found, refused, permission) come back as a tool result with `isError`, as MCP expects.
 */
export async function handleMcp(
  a: AuthData,
  msg: RpcRequest,
  opts: { connectorToken?: string } = {},
): Promise<RpcResponse | null> {
  const id = msg.id ?? null;
  const isNotification = msg.id === undefined;
  try {
    if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string")
      throw new RpcError(INVALID_REQUEST, "Invalid request");
    const tenantID = a.tenantID;
    const userID = a.userID;
    if (!tenantID || !userID) throw new RpcError(MCP_SIGN_IN, "Sign in to an academy first");
    const caller: Caller = { ...a, tenantID, userID };
    /** The person's live grant for this app, while a grant is needed at all; null = none or not needed. */
    let grant: LiveConnectorGrant | null = null;
    // DPIA C11: the billing tools are Academorix AI, so they obey the platform kill switch and
    // the academy's own switch like every other AI surface (checked on every message).
    if (msg.method !== "ping" && !msg.method.startsWith("notifications/")) {
      const on = await ai.availability({ authData: a });
      if (!on.on) throw new RpcError(MCP_AI_OFF, on.message ?? "Academorix AI is turned off");
      // DPIA C10: no AI for athletes under 18, whatever the switches say.
      if (await callerIsMinorAthlete(a)) throw new RpcError(MCP_AI_OFF, MINOR_AI_OFF);
      // Plan §14 and ACA-2726: with consent in force, or the pasted token retired, a live grant
      // the person gave this app, or nothing (connectors/retirement.ts).
      const facts = { retired: await pastedTokenRetired(a), consentOn: await connectorsOn(a) };
      if (needsGrant(facts)) grant = await liveConnectorGrant(caller, opts.connectorToken);
      const path = legacyMcpPath({ ...facts, grant: grant !== null });
      if (!path.ok)
        throw new RpcError(
          MCP_CONSENT_REQUIRED,
          path.refusal === "connect_with_oauth" ? CONNECT_WITH_OAUTH : CONSENT_REQUIRED,
        );
    }
    /** What the AI may do for this person (null while `ai.permissions` is off: no change). */
    const allowed =
      msg.method === "tools/list" || msg.method === "tools/call"
        ? ((await aiPermissionsFor(caller))?.allowed ?? null)
        : null;
    const permitted = (tool: string) => {
      const p = permissionOf(tool);
      return !allowed || (!!p && allowed.has(p));
    };
    let result: unknown;
    switch (msg.method) {
      case "initialize":
        result = {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "academorix-billing", version: "1.0.0" },
          instructions:
            "Billing tools for one family at one academy. A booking or cancel never runs on your say-so: call the write tool and show its preview; the person approves it in Academorix (never in this chat), and only then call it again with the same arguments and the confirmationToken.",
        };
        break;
      case "ping":
        result = {};
        break;
      case "tools/list": {
        const g = grant;
        result = {
          tools: MCP_TOOLS.filter(
            (t) => !g || g.scopes.includes(BILLING_TOOL_SCOPE[t.name]),
          ).filter((t) => permitted(t.name)),
        };
        break;
      }
      case "tools/call": {
        const name = msg.params?.name;
        if (typeof name !== "string") throw new RpcError(INVALID_PARAMS, "params.name is required");
        const raw = msg.params?.arguments ?? {};
        if (typeof raw !== "object" || raw === null || Array.isArray(raw))
          throw new RpcError(INVALID_PARAMS, "params.arguments must be an object");
        const args: Record<string, unknown> = { ...raw };
        if (!permitted(name)) {
          result = toolError(NOT_PERMITTED);
          break;
        }
        if (!isBillingTool(name)) throw new RpcError(INVALID_PARAMS, `Unknown tool: ${name}`);
        // Threat TI: the schema's `additionalProperties: false` is enforced, not just advertised,
        // and a tenant / academy / scope argument is refused whatever the tool.
        const def = MCP_TOOLS.find((t) => t.name === name);
        if (def && undeclaredArguments(def.inputSchema, args).length) {
          result = toolError(ARGUMENT_REFUSED);
          break;
        }
        if (grant) {
          if (!grant.scopes.includes(BILLING_TOOL_SCOPE[name])) {
            result = toolError(SCOPE_MISSING);
            break;
          }
          await recordConnectorUse(caller, grant, name);
        }
        try {
          result = await callBillingTool(caller, name, args);
        } catch (e) {
          if (e instanceof RpcError) throw e;
          result = toolError(e instanceof Error ? e.message : "The request failed");
        }
        break;
      }
      default:
        if (msg.method.startsWith("notifications/")) return null;
        throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${msg.method}`);
    }
    return isNotification ? null : { jsonrpc: "2.0", id, result };
  } catch (e) {
    if (isNotification) return null;
    const err =
      e instanceof RpcError
        ? e
        : new RpcError(INTERNAL_ERROR, e instanceof Error ? e.message : "Internal error");
    return { jsonrpc: "2.0", id, error: { code: err.code, message: err.message } };
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(String(c));
    size += b.length;
    if (size > MAX_BODY)
      throw coded.resourceExhausted("assistant_request_too_large", "Request too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A parsed body as a JSON-RPC message, when it has the shape of one. */
function asRequest(v: unknown): RpcRequest | null {
  if (!isRecord(v) || v.jsonrpc !== "2.0" || typeof v.method !== "string") return null;
  const id = v.id;
  const validId =
    id === undefined || id === null || typeof id === "string" || typeof id === "number";
  if (!validId || (v.params !== undefined && !isRecord(v.params))) return null;
  return {
    jsonrpc: "2.0",
    method: v.method,
    ...(id !== undefined ? { id } : {}),
    ...(isRecord(v.params) ? { params: v.params } : {}),
  };
}

/** `POST /assistant/mcp` — the session MCP endpoint (signed-in families; tenant from the session). */
export const mcp = api.raw(
  { expose: true, auth: true, method: "POST", path: "/assistant/mcp", sensitive: true },
  async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, no-store",
      });
      res.end(body === null ? "" : JSON.stringify(body));
    };
    const a = getAuthData();
    if (!a)
      return send(401, {
        jsonrpc: "2.0",
        id: null,
        error: { code: MCP_SIGN_IN, message: "Sign in first" },
      });
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readBody(req));
    } catch {
      return send(400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
    }
    // MCP 2025-06-18 dropped JSON-RPC batching; a batch would also fan out unbounded on the 512 MiB instance.
    if (Array.isArray(parsed))
      return send(400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: INVALID_REQUEST, message: "Batching not supported" },
      });
    const msg = asRequest(parsed);
    if (!msg)
      return send(400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: INVALID_REQUEST, message: "Invalid request" },
      });
    const header = req.headers[CONNECTOR_HEADER];
    const connectorToken = typeof header === "string" ? header.trim() : undefined;
    const r = await handleMcp(a, msg, { connectorToken });
    if (!r) {
      res.writeHead(202);
      res.end();
      return;
    }
    send(200, r);
  },
);
