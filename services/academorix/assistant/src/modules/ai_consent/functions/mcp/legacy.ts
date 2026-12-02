import type { IncomingMessage } from "node:http";

import type { AiPermissionId } from "@academorix/domain";
import { api } from "encore.dev/api";
import { ai } from "~encore/clients";
import { getAuthData } from "~encore/auth";

import { coded } from "../../../../../../../platform/service-kit/errors";
import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import {
  acceptsEventStream,
  clientSupportsElicitation,
  MCP_SESSION_HEADER,
  rpcResponseMessage,
  sseEvent,
  SSE_KEEPALIVE,
} from "../approvals/elicitation-rule";
import { outsideStandingOf, requesterKey, type OutsideStanding } from "../approvals/outside-rule";
import { answerElicitation, openMcpSession, outsideApprovalsOn } from "../approvals/outside-store";
import {
  connectorsOn,
  liveConnectorGrant,
  pastedTokenRetired,
  recordConnectorUse,
  type LiveConnectorGrant,
} from "../../../connectors/actions/connectors.action";
import { legacyMcpPath, needsGrant, type LegacyPathVerdict } from "../connectors/retirement";
import { countOutsideCall } from "../channels/metering";
import { logMcpToolTurn } from "../channels/turn-log";
import { aiClientBlock, takeAiLimit } from "../limits";
import { mcpAiClient, type AiClientRef } from "../policy/client-identity-rule";
import { callerIsMinorAthlete, MINOR_AI_OFF } from "../minors.function";
import { aiPermissionsFor, NOT_PERMITTED } from "../../../sidekick/actions/permissions.action";
import { AI_KILL_MESSAGE, availabilityLevel, mcpLimitSubject } from "../policy/limits-rule";
import { residencyRefusal } from "../policy/residency-api";
import { POLICY_CHANNEL_OFF, POLICY_ROLE_CANNOT_CONNECT } from "../policy/rules";
import { policyConnectRefusal } from "../policy/store";
import { ARGUMENT_REFUSED, undeclaredArguments } from "../security/deputy-rules";
import {
  BILLING_TOOL_SCOPE,
  callBillingTool,
  isBillingTool,
  MCP_TOOL_PERMISSION,
  MCP_TOOLS,
  toolErrorOf,
  type CallContext,
  type McpStream,
  type McpTransport,
} from "./billing-tools";
import {
  CONNECT_WITH_OAUTH,
  CONSENT_REQUIRED,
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
  rpcError,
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
  MCP_CLIENT_BLOCKED,
  MCP_CONSENT_REQUIRED,
  MCP_POLICY_OFF,
  MCP_PROTOCOL_VERSION,
  MCP_RATE_LIMITED,
  MCP_TOOL_PERMISSION,
  MCP_TOOLS,
  SCOPE_MISSING,
};
export type { McpStream, McpTransport };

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
 *
 * Data residency (ACA-2747): every message but ping checks the academy's data region
 * (`residencyRefusal(a, "mcp")`); an unknown, closed or elsewhere-served region is refused.
 *
 * Limits and kill switches (ACA-2746, `limits.ts`; no flag, always on): every message but ping
 * reads the five switches top to bottom (the platform's `ai.engine` and the academy's switch, the
 * grant, the operator's block list for the app) and the first one off answers its fixed words
 * (`AI_KILL_MESSAGE`) on that very request; every tools/call is counted against the grant (or the
 * person's own session), the academy and the app, and over an allowance answers MCP_RATE_LIMITED
 * with the seconds to wait (`data.retryAfter`).
 *
 * Approvals the model can't fake (ACA-2723, `ai.approvals.outside`; billing-tools.ts): a client
 * that declared elicitation at `initialize` gets an MCP session id (`Mcp-Session-Id`); a write can
 * then answer on an event stream with `elicitation/create` and wait for the person. The host's
 * answer is a JSON-RPC response of its own (never tool input), recorded only on the asking
 * connection (`mcpStanding`: one answer for the tool call and the reply).
 */

/** The header an outside assistant sends its connector token in. */
export const CONNECTOR_HEADER = "x-academorix-connector";
const MAX_BODY = 64 * 1024;

type Caller = AuthData & { tenantID: string; userID: string };

const permissionOf = (tool: string): AiPermissionId | undefined =>
  isBillingTool(tool) ? MCP_TOOL_PERMISSION[tool] : undefined;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A message's id: absent (a notification), a string or number, or null for anything else. */
const rpcIdOf = (v: unknown): string | number | null | undefined => {
  if (!isRecord(v) || !("id" in v)) return undefined;
  const id = v.id;
  return typeof id === "string" || typeof id === "number" ? id : null;
};

/** A JSON-RPC request or notification, or null when the message is not one. */
function rpcRequestOf(v: unknown): RpcRequest | null {
  if (!isRecord(v) || v.jsonrpc !== "2.0" || typeof v.method !== "string") return null;
  const id = rpcIdOf(v);
  return {
    jsonrpc: "2.0",
    ...(id === undefined ? {} : { id }),
    method: v.method,
    ...(isRecord(v.params) ? { params: v.params } : {}),
  };
}

/**
 * The grant and the asking credential of one message (ACA-2723 D3, ACA-2726): the tool call and
 * the host's reply to an elicitation both read it here, so they never disagree about who asks.
 * A grant is looked up while the consent is on or the pasted token is retired (`needsGrant`);
 * `path` is how the message may reach the tools (connectors/retirement.ts).
 */
async function mcpStanding(
  a: Caller,
  opts: McpTransport,
): Promise<{
  path: LegacyPathVerdict;
  grant: LiveConnectorGrant | null;
  standing: OutsideStanding | null;
}> {
  const [retired, consentOn] = await Promise.all([pastedTokenRetired(a), connectorsOn(a)]);
  const facts = { retired, consentOn };
  const grantNeeded = needsGrant(facts);
  const grant = grantNeeded ? await liveConnectorGrant(a, opts.connectorToken) : null;
  return {
    path: legacyMcpPath({ ...facts, grant: grant !== null }),
    grant,
    standing: outsideStandingOf({
      oauth: opts.oauth ?? null,
      connectorsOn: grantNeeded,
      grant,
      sessionRef: a.sessionRef,
    }),
  };
}

/**
 * The host's answer to an `elicitation/create` the server sent (ACA-2723): recorded only on the
 * connection that was asked, for the person's own pending approval, once (outside-store.ts).
 */
async function answerReply(
  a: AuthData,
  reply: NonNullable<ReturnType<typeof rpcResponseMessage>>,
  opts: McpTransport,
): Promise<void> {
  const tenantID = a.tenantID;
  const userID = a.userID;
  if (!tenantID || !userID) return;
  const caller: Caller = { ...a, tenantID, userID };
  if (!(await ai.availability({ authData: a })).on) return;
  // The same answer as the tool call's (mcpStanding): who asks, or nobody.
  const { path, standing } = await mcpStanding(caller, opts);
  if (!path.ok || !standing) return;
  await answerElicitation(caller, reply, requesterKey(standing.requester));
}

/**
 * One JSON-RPC message → its response (null for a notification, or for the host's answer to an
 * elicitation). Product errors from a tool (not found, refused, permission) come back as a tool
 * result with `isError`, as MCP expects. ACA-2717: each tool call is recorded with its channel
 * (`mcp`) and how it ended (channels/turn-log.ts `logMcpToolTurn`).
 */
export async function handleMcp(
  a: AuthData,
  input: unknown,
  opts: McpTransport = {},
): Promise<RpcResponse | null> {
  const response = await answerMcp(a, input, opts);
  logMcpToolTurn(input, response);
  return response;
}

async function answerMcp(
  a: AuthData,
  input: unknown,
  opts: McpTransport,
): Promise<RpcResponse | null> {
  // The host's answer to an elicitation (a JSON-RPC response of its own, never tool input).
  const reply = rpcResponseMessage(input);
  if (reply && (await outsideApprovalsOn(a))) {
    await answerReply(a, reply, opts).catch(() => undefined);
    return null;
  }
  const rawId = rpcIdOf(input);
  const id = rawId ?? null;
  const isNotification = rawId === undefined;
  try {
    const msg = rpcRequestOf(input);
    if (!msg) throw new RpcError(INVALID_REQUEST, "Invalid request");
    const tenantID = a.tenantID;
    const userID = a.userID;
    if (!tenantID || !userID) throw new RpcError(MCP_SIGN_IN, "Sign in to an academy first");
    const caller: Caller = { ...a, tenantID, userID };
    /** The person's live grant for this app, while a grant is needed at all; null = none or not needed. */
    let grant: LiveConnectorGrant | null = null;
    /** Who asks for a write (ACA-2723): read once per message with the grant (mcpStanding). */
    let standing: OutsideStanding | null = null;
    /**
     * The app asking, for the block list and its allowance (ACA-2895): a connector grant's typed id
     * (named, counted inside this academy) or an OAuth grant's registered client; never the message.
     */
    let client: AiClientRef = null;
    // DPIA C11: the billing tools are Academorix AI, so they obey the platform kill switch and
    // the academy's own switch like every other AI surface (checked on every message).
    if (msg.method !== "ping" && !msg.method.startsWith("notifications/")) {
      // ACA-2746 kill switches 1 and 2: the platform's `ai.engine`, then the academy's switch.
      const level = availabilityLevel(await ai.availability({ authData: a }));
      if (level) throw new RpcError(MCP_AI_OFF, AI_KILL_MESSAGE[level]);
      // DPIA C10: no AI for athletes under 18, whatever the switches say.
      if (await callerIsMinorAthlete(a)) throw new RpcError(MCP_AI_OFF, MINOR_AI_OFF);
      // ACA-2747: the academy's data region, on every message (each tool call included): an
      // unknown, closed or elsewhere-served region is refused (residency.ts).
      const away = await residencyRefusal(a, "mcp");
      if (away) throw new RpcError(MCP_AI_OFF, away);
      // ACA-2744: the academy's AI policy, read on every message: MCP on, and a role that may
      // connect (the client never decides; a change applies to the next message).
      const refused = await policyConnectRefusal(caller, "mcp");
      if (refused)
        throw new RpcError(
          MCP_POLICY_OFF,
          refused === "channel_off" ? POLICY_CHANNEL_OFF : POLICY_ROLE_CANNOT_CONNECT,
        );
      // Plan §14 and ACA-2726: with consent in force, or the pasted token retired, a live grant
      // the person gave this app, or nothing (connectors/retirement.ts). Kill switch 4: a
      // revoked, expired or missing grant.
      const s = await mcpStanding(caller, opts);
      if (!s.path.ok)
        throw new RpcError(
          MCP_CONSENT_REQUIRED,
          s.path.refusal === "connect_with_oauth" ? CONNECT_WITH_OAUTH : CONSENT_REQUIRED,
        );
      grant = s.grant;
      standing = s.standing;
      // Kill switch 5: the operator's block list for this app, read now (a failed read blocks).
      // An OAuth standing without its client (V2 of the ACA-2746 verify) is refused, never let by.
      client =
        opts.oauth && !s.grant && !opts.oauth.clientId
          ? "invalid"
          : mcpAiClient({
              connectorGrant: s.grant,
              oauth: opts.oauth?.clientId ? { clientId: opts.oauth.clientId } : null,
            });
      if (await aiClientBlock(client))
        throw new RpcError(MCP_CLIENT_BLOCKED, AI_KILL_MESSAGE.client);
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
    const ctx: CallContext = { standing, transport: opts };
    let result: unknown;
    switch (msg.method) {
      case "initialize":
        // A client that declared elicitation gets an MCP session id to send back (ACA-2723).
        if (
          standing &&
          opts.onSession &&
          clientSupportsElicitation(msg.params) &&
          (await outsideApprovalsOn(a))
        )
          opts.onSession(await openMcpSession(caller, requesterKey(standing.requester), true));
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
        // ACA-2751: every call that reaches a tool is counted for the member, never charged.
        // The app as the server knows it (ACA-2895 `client`), never as it names itself.
        const clientId = client && client !== "invalid" ? client.clientId : null;
        const outside = { clientId, clientName: grant?.clientName ?? null };
        if (!permitted(name)) {
          await countOutsideCall(caller, outside, "refused");
          result = toolError(NOT_PERMITTED);
          break;
        }
        if (!isBillingTool(name)) throw new RpcError(INVALID_PARAMS, `Unknown tool: ${name}`);
        // Threat TI: the schema's `additionalProperties: false` is enforced, not just advertised,
        // and a tenant / academy / scope argument is refused whatever the tool.
        const def = MCP_TOOLS.find((t) => t.name === name);
        if (def && undeclaredArguments(def.inputSchema, args).length) {
          await countOutsideCall(caller, outside, "refused");
          result = toolError(ARGUMENT_REFUSED);
          break;
        }
        if (grant && !grant.scopes.includes(BILLING_TOOL_SCOPE[name])) {
          await countOutsideCall(caller, outside, "refused");
          result = toolError(SCOPE_MISSING);
          break;
        }
        // ACA-2746: one call against the grant (or the person's own session), the academy and the
        // app; over any allowance nothing runs and nothing is recorded as a use.
        const limited = await takeAiLimit(caller, {
          subject: mcpLimitSubject({
            connectorGrantId: grant?.id ?? null,
            oauthGrantId: opts.oauth?.grantId ?? null,
            userId: caller.userID,
          }),
          client,
        });
        if (!limited.ok) {
          await countOutsideCall(caller, outside, "refused");
          throw new RpcError(MCP_RATE_LIMITED, limited.message, {
            retryAfter: limited.retryAfter,
          });
        }
        await countOutsideCall(caller, outside, "ok");
        if (grant) await recordConnectorUse(caller, grant, name);
        try {
          result = await callBillingTool(caller, name, args, ctx);
        } catch (e) {
          if (e instanceof RpcError) throw e;
          // ACA-2893: the confirmation store's refusal answers retryable, never "not confirmed".
          result = toolErrorOf(e);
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
    return rpcError(id, err.code, err.message, err.data);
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

/** A parsed body as a JSON-RPC message (or the host's answer to an elicitation), when it has the shape of one. */
function acceptable(v: unknown): boolean {
  if (rpcResponseMessage(v)) return true;
  if (!isRecord(v) || v.jsonrpc !== "2.0" || typeof v.method !== "string") return false;
  const id = v.id;
  const validId =
    id === undefined || id === null || typeof id === "string" || typeof id === "number";
  return validId && (v.params === undefined || isRecord(v.params));
}

/** `POST /assistant/mcp` — the session MCP endpoint (signed-in families; tenant from the session). */
export const mcp = api.raw(
  { expose: true, auth: true, method: "POST", path: "/assistant/mcp", sensitive: true },
  async (req, res) => {
    /** The MCP session id issued at `initialize` (ACA-2723), sent back in `Mcp-Session-Id`. */
    let session: string | null = null;
    /** The call answers on an event stream once an elicitation went out on it. */
    let streaming = false;
    const sessionHeader = (): Record<string, string> =>
      session ? { [MCP_SESSION_HEADER]: session } : {};
    const send = (status: number, body: unknown) => {
      if (streaming) {
        if (body !== null && !res.writableEnded) res.write(sseEvent(body));
        res.end();
        return;
      }
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, no-store",
        ...sessionHeader(),
      });
      res.end(body === null ? "" : JSON.stringify(body));
    };
    const acceptsStream = acceptsEventStream(req.headers.accept);
    const stream: McpStream = {
      send: (message) => {
        if (!acceptsStream || res.writableEnded) return false;
        if (!streaming) {
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "private, no-store",
            "X-Accel-Buffering": "no",
            ...sessionHeader(),
          });
          streaming = true;
        }
        res.write(sseEvent(message));
        return true;
      },
      keepAlive: () => {
        if (streaming && !res.writableEnded) res.write(SSE_KEEPALIVE);
      },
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
    if (!acceptable(parsed))
      return send(400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: INVALID_REQUEST, message: "Invalid request" },
      });
    const header = req.headers[CONNECTOR_HEADER];
    const connectorToken = typeof header === "string" ? header.trim() : undefined;
    const sessionIn = req.headers[MCP_SESSION_HEADER];
    const r = await handleMcp(a, parsed, {
      connectorToken,
      mcpSession: typeof sessionIn === "string" ? sessionIn.trim() : undefined,
      onSession: (id) => {
        session = id;
      },
      stream,
    });
    if (!r) {
      if (streaming) return send(200, null);
      res.writeHead(202, sessionHeader());
      res.end();
      return;
    }
    send(200, r);
  },
);
