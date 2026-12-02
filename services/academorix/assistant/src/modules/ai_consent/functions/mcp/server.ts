import type { AiPermissionId } from "@academorix/domain";
import { ai, config } from "~encore/clients";

import type { AuditInput } from "../../../../../../../platform/service-kit/audit";
import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { profileOf } from "../../../chat/functions/profile.function";
import { outsideStandingOf, type McpOAuthStanding } from "../approvals/outside-rule";
import { recordAudit } from "../../../assistant/functions/audit-publish.function";
import { countOutsideCall } from "../channels/metering";
import { logMcpToolTurn } from "../channels/turn-log";
import { aiClientBlock, recordAiClientRefused, takeAiLimit, type AiClientRefusal } from "../limits";
import { callerIsMinorAthlete, MINOR_AI_OFF } from "../minors.function";
import { aiPermissionsFor, NOT_PERMITTED } from "../../../sidekick/actions/permissions.action";
import { mcpAiClient, type AiClientRef } from "../policy/client-identity-rule";
import {
  AI_KILL_MESSAGE,
  availabilityLevel,
  mcpLimitSubject,
  type AiKillLevel,
  type AiLimitVerdict,
} from "../policy/limits-rule";
import { residencyRefusal } from "../policy/residency-api";
import { POLICY_CHANNEL_OFF, POLICY_ROLE_CANNOT_CONNECT } from "../policy/rules";
import { policyConnectRefusal } from "../policy/store";
import { ARGUMENT_REFUSED, undeclaredArguments } from "../security/deputy-rules";
import { agentToolsFor, callAgentTool, type AgentMcpTool } from "./agent-tools";
import {
  BILLING_TOOL_DEFS,
  callBillingTool,
  isBillingTool,
  toolErrorOf,
  type CallContext,
} from "./billing-tools";
import {
  listing,
  toolRefusal,
  uniqueTools,
  visibleTools,
  type AcademyToolPolicy,
  type McpToolDef,
  type VisibilityFacts,
} from "./catalogue";
import {
  cardResources,
  MCP_APPS_FLAG,
  readCardResource,
  RESOURCE_NOT_FOUND,
  withCard,
  withCardModel,
} from "./apps/resources";
import { renderPrompt, serverInstructions, visiblePrompts } from "./prompts";
import {
  assertNoCursor,
  callArguments,
  callName,
  INTERNAL_ERROR,
  INVALID_PARAMS,
  isNotification,
  MCP_AI_OFF,
  MCP_CLIENT_BLOCKED,
  MCP_CONSENT_REQUIRED,
  MCP_POLICY_OFF,
  MCP_RATE_LIMITED,
  METHOD_NOT_FOUND,
  negotiateVersion,
  rpcError,
  RpcError,
  SCOPE_MISSING,
  toolError,
  TOOL_UNAVAILABLE,
  type RpcRequest,
  type RpcResponse,
  type ToolResult,
} from "./protocol";
import { academyToolPolicy } from "./tool-policy";

/*
 * The MCP server's brain for outside assistants that connected with OAuth (ACA-2725). One message
 * in, one answer out; the HTTP side (endpoint.ts) has already checked the token, its audience, the
 * grant's standing and `ai.mcp.server`, and hands over a session built from the grant alone:
 *
 *   a        the member's AuthData for the grant's academy (identity's introspection builds it the
 *            way the auth handler does; no session, no second factor, never an operator)
 *   grantId  the OAuth grant, clientId the app it was given to, scopes what the person allowed
 *
 * The academy is the grant's, never the request's: no header, argument or parameter is read for it
 * (AGENTS.md rule 10, threat TI). A tool argument naming a tenant, an academy or a scope is refused
 * whatever the tool (`undeclaredArguments`).
 *
 * Every message but ping and notifications obeys the AI switches (platform and academy, DPIA C11)
 * and the minors rule (DPIA C10). `tools/list` is the caller's visible tools (catalogue.ts: scope,
 * iam, AI permissions, academy switch); a call to a tool outside them is refused, with a step-up
 * challenge when only the grant's scope is missing (endpoint.ts answers 403 insufficient_scope).
 * Every call that reaches a tool is audited with the tool name and the grant only, never an
 * argument or a result. `prompts/list` / `prompts/get` serve the playbooks the caller can run, and
 * `initialize` the instructions for their tools.
 *
 * With `ai.mcp.apps` on for the academy (ACA-2727, apps/resources.ts) the tools that opt in name a
 * card (MCP Apps `ui://` resource) in `tools/list`, their results carry the card model in `_meta`,
 * and `resources/list` / `resources/read` serve the four cards; off, none of that is there.
 *
 * Joined with W2 by the ACA-2726 merge, on every message but ping and notifications, in this order:
 * the kill switches answer their fixed words (ACA-2746 `AI_KILL_MESSAGE`: the platform's
 * `ai.engine`, the academy's switch), the minors rule, the academy's data region (ACA-2747
 * `residencyRefusal(a, "mcp")`: unknown, closed or elsewhere-served is refused), and the operator's
 * block list for the grant's app (kill switch 5, `aiClientBlock`, fails closed; ACA-2895: the
 * client identity's registration issued and its origins, never an id the message carries, and a
 * refusal is audited as `assistant.ai_client_refused`). The grant itself
 * (kill switch 4) is identity's introspection, before this file. Every tools/call that reaches a
 * tool is counted against the OAuth grant, the academy and the app (`takeAiLimit`,
 * `mcpLimitSubject`); over an allowance nothing runs and the answer is MCP_RATE_LIMITED with
 * `data.retryAfter`. A write opens the outside approval bound to its preview for this grant
 * (ACA-2723, `ai.approvals.outside`), carrying the academy's write step-up from the introspection
 * (ACA-2715): the person approves it in Academorix (no host form here: one JSON body per POST).
 */

type Caller = AuthData & { tenantID: string; userID: string };

/** A connection as the grant defines it (endpoint.ts builds it from the introspection). */
export interface OAuthSession {
  a: Caller;
  grantId: string;
  /** The client identity registered for the grant (ACA-2895: never one a request names). */
  clientId: string;
  /** The registration's origins, from the introspection (`clientOrigins`). */
  clientOrigins: readonly string[];
  scopes: readonly string[];
  /**
   * The academy's rule for this grant's writes, from the introspection (ACA-2715); null = unread,
   * which counts as required (`outsideStandingOf`).
   */
  writeStepUp: { required: boolean } | null;
}

/** One answer; `stepUpScope` asks endpoint.ts for a 403 insufficient_scope challenge. */
export interface McpAnswer {
  response: RpcResponse | null;
  stepUpScope?: string;
}

export const SERVER_NAME = "academorix";
export const SERVER_VERSION = "2.0.0";

/** What other services answer, behind one object so tests can stand in for one of them. */
export const mcpServerDeps = {
  /** Kill switches 1 and 2 (ACA-2746): the level that is off, or null when AI is on. */
  aiOff: async (a: Caller): Promise<Extract<AiKillLevel, "platform" | "academy"> | null> =>
    availabilityLevel(await ai.availability({ authData: a })),
  /** The academy's data region (ACA-2747): the refusal's words, or null when it is served here. */
  residency: (a: Caller): Promise<string | null> => residencyRefusal(a, "mcp"),
  /**
   * The academy's AI policy (ACA-2744): MCP on, and one of the person's roles may connect; read
   * on every message. Null while `ai.policies` is off there. A failed read fails the message.
   */
  aiPolicy: (a: Caller): Promise<"channel_off" | "role_cannot_connect" | null> =>
    policyConnectRefusal(a, "mcp"),
  /**
   * Kill switch 5: the operator's block list for this app, its registered id or one of its
   * origins (ACA-2895; fails closed).
   */
  clientBlock: (client: AiClientRef): Promise<AiClientRefusal | null> => aiClientBlock(client),
  /** One counted call against the grant, the academy and the app (ACA-2746). */
  takeLimit: (a: Caller, grantId: string, client: AiClientRef): Promise<AiLimitVerdict> =>
    takeAiLimit(a, {
      subject: mcpLimitSubject({ connectorGrantId: null, oauthGrantId: grantId, userId: a.userID }),
      client,
    }),
  minorAthlete: (a: Caller): Promise<boolean> => callerIsMinorAthlete(a),
  allowed: async (a: Caller): Promise<ReadonlySet<AiPermissionId> | null> =>
    (await aiPermissionsFor(a))?.allowed ?? null,
  policy: (tenantId: string): Promise<AcademyToolPolicy | null> => academyToolPolicy(tenantId),
  agentTools: (a: Caller): Promise<AgentMcpTool[]> => agentToolsFor(a),
  /** `ai.mcp.apps` for the caller's academy; anything but a clear yes is off. */
  appsOn: async (a: Caller): Promise<boolean> => {
    try {
      return (await config.capabilityFlag({ key: MCP_APPS_FLAG }, { authData: a })).on === true;
    } catch {
      return false;
    }
  },
  audit: (a: Caller, input: AuditInput): Promise<void> => recordAudit(a, a.tenantID, input),
  /**
   * ACA-2751: one outside-assistant call counted for the member (ran or refused), never charged:
   * the model is the person's own plan with that app. Best effort; never fails the call.
   */
  countOutside: (a: Caller, clientId: string, outcome: "ok" | "refused"): Promise<void> =>
    countOutsideCall(a, { clientId, clientName: null }, outcome),
};

/** The tools this session knows and the facts the four layers read. */
interface Registry {
  all: McpToolDef[];
  agent: Map<string, AgentMcpTool>;
  facts: VisibilityFacts;
}

async function registryFor(s: OAuthSession): Promise<Registry> {
  const [agentTools, allowed, policy] = await Promise.all([
    mcpServerDeps.agentTools(s.a),
    mcpServerDeps.allowed(s.a),
    mcpServerDeps.policy(s.a.tenantID),
  ]);
  return {
    all: uniqueTools([...BILLING_TOOL_DEFS, ...agentTools.map((t) => t.def)]),
    agent: new Map(agentTools.map((t) => [t.def.name, t])),
    facts: { scopes: s.scopes, profile: profileOf(s.a), allowed, policy },
  };
}

const auditScope = (a: AuthData): string => a.grantedPaths[0]?.split(".")[0] ?? "academy";

function auditInput(
  s: OAuthSession,
  action: "assistant.mcp_tool_called" | "assistant.mcp_tool_refused",
  changes: NonNullable<AuditInput["changes"]>,
): AuditInput {
  return {
    action,
    scopePath: auditScope(s.a),
    target: { type: "oauth_grant", id: s.grantId, label: s.clientId.slice(0, 120) },
    changes,
  };
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "The request failed");

/** The app behind this session: the grant's registered client and its origins (ACA-2895). */
const sessionClient = (s: OAuthSession): AiClientRef =>
  mcpAiClient({ oauth: { clientId: s.clientId, clientOrigins: s.clientOrigins } });

/** The OAuth grant as the asker of a write (ACA-2723): its approval is bound to the grant. */
function callContextOf(s: OAuthSession): CallContext {
  const oauth: McpOAuthStanding = {
    grantId: s.grantId,
    clientId: s.clientId,
    clientName: null,
    writeStepUp: s.writeStepUp,
  };
  return {
    standing: outsideStandingOf({ oauth, connectorsOn: false, grant: null, sessionRef: null }),
    transport: { oauth },
  };
}

/** One `tools/call`, after the switches. */
async function callTool(
  s: OAuthSession,
  reg: Registry,
  id: RpcRequest["id"],
  params: Record<string, unknown> | undefined,
): Promise<McpAnswer> {
  const name = callName(params);
  const args = callArguments(params);
  const def = reg.all.find((t) => t.name === name);
  if (!def) throw new RpcError(INVALID_PARAMS, `Unknown tool: ${name}`);
  const result = (r: ToolResult): McpAnswer => ({
    response: { jsonrpc: "2.0", id: id ?? null, result: r },
  });
  const refusal = toolRefusal(def, reg.facts);
  if (refusal) {
    await mcpServerDeps.countOutside(s.a, s.clientId, "refused");
    await mcpServerDeps.audit(
      s.a,
      auditInput(s, "assistant.mcp_tool_refused", [
        { field: "tool", after: name, class: "internal" },
        { field: "reason", after: refusal, class: "internal" },
      ]),
    );
    if (refusal === "scope_missing")
      return {
        response: rpcError(id ?? null, MCP_CONSENT_REQUIRED, SCOPE_MISSING),
        stepUpScope: def.scope,
      };
    return result(toolError(refusal === "not_permitted" ? NOT_PERMITTED : TOOL_UNAVAILABLE));
  }
  // Threat TI: the schema's `additionalProperties: false` is enforced, not just advertised, and a
  // tenant / academy / scope argument is refused whatever the tool.
  if (undeclaredArguments(def.inputSchema, args).length) {
    await mcpServerDeps.countOutside(s.a, s.clientId, "refused");
    await mcpServerDeps.audit(
      s.a,
      auditInput(s, "assistant.mcp_tool_refused", [
        { field: "tool", after: name, class: "internal" },
        { field: "reason", after: "argument_refused", class: "internal" },
      ]),
    );
    return result(toolError(ARGUMENT_REFUSED));
  }
  // ACA-2746: one call against the grant, the academy and the app; over any allowance nothing runs
  // and nothing is recorded as a use.
  const limited = await mcpServerDeps.takeLimit(s.a, s.grantId, sessionClient(s));
  if (!limited.ok) {
    await mcpServerDeps.countOutside(s.a, s.clientId, "refused");
    throw new RpcError(MCP_RATE_LIMITED, limited.message, { retryAfter: limited.retryAfter });
  }
  // ACA-2751: counted, never charged (the model runs on the person's own plan with this app).
  await mcpServerDeps.countOutside(s.a, s.clientId, "ok");
  await mcpServerDeps.audit(
    s.a,
    auditInput(s, "assistant.mcp_tool_called", [
      { field: "tool", after: name, class: "internal" },
      { field: "kind", after: def.kind, class: "internal" },
    ]),
  );
  const agentTool = reg.agent.get(name);
  const call = callContextOf(s);
  // ACA-2727: with the cards on, the result carries its card model (built from the result alone).
  const carded = async (r: ToolResult): Promise<McpAnswer> =>
    result((await mcpServerDeps.appsOn(s.a)) ? withCardModel(name, def.kind, r) : r);
  try {
    if (isBillingTool(name)) return carded(await callBillingTool(s.a, name, args, call));
    if (agentTool)
      return carded(
        await callAgentTool(s.a, { tenant: s.a.tenantID, grant: s.grantId }, agentTool, args, call),
      );
  } catch (e) {
    if (e instanceof RpcError) throw e;
    // ACA-2893: the confirmation store's refusal answers retryable, never "not confirmed".
    return result(toolErrorOf(e));
  }
  throw new RpcError(INVALID_PARAMS, `Unknown tool: ${name}`);
}

/**
 * One JSON-RPC message from an OAuth connection → its answer (null for a notification). Product
 * errors from a tool (not found, refused, permission) come back as a tool result with `isError`,
 * as MCP expects; protocol errors as JSON-RPC errors.
 */
export async function handleOAuthMcp(s: OAuthSession, msg: RpcRequest): Promise<McpAnswer> {
  const answer = await answerOAuthMcp(s, msg);
  // ACA-2717: each tool call is recorded with its channel (`mcp`) and how it ended.
  logMcpToolTurn(msg, answer.response);
  return answer;
}

async function answerOAuthMcp(s: OAuthSession, msg: RpcRequest): Promise<McpAnswer> {
  const id = msg.id ?? null;
  const notification = isNotification(msg);
  try {
    if (msg.method.startsWith("notifications/")) return { response: null };
    if (msg.method !== "ping") {
      // DPIA C11 and ACA-2746 kill switches 1 and 2: these tools are Academorix AI, so they obey
      // the platform's `ai.engine` and the academy's own switch like every other AI surface,
      // checked on every message and answered with the fixed words.
      const off = await mcpServerDeps.aiOff(s.a);
      if (off) throw new RpcError(MCP_AI_OFF, AI_KILL_MESSAGE[off]);
      // DPIA C10: no AI for athletes under 18, whatever the switches say.
      if (await mcpServerDeps.minorAthlete(s.a)) throw new RpcError(MCP_AI_OFF, MINOR_AI_OFF);
      // ACA-2747: the academy's data region, on every message (each tool call included).
      const away = await mcpServerDeps.residency(s.a);
      if (away) throw new RpcError(MCP_AI_OFF, away);
      // ACA-2744: the academy's AI policy, read on every message (the client never decides).
      const refused = await mcpServerDeps.aiPolicy(s.a);
      if (refused)
        throw new RpcError(
          MCP_POLICY_OFF,
          refused === "channel_off" ? POLICY_CHANNEL_OFF : POLICY_ROLE_CANNOT_CONNECT,
        );
      // Kill switch 5: the operator's block list for this app, read now (a failed read blocks).
      // ACA-2895: the registered client or one of its origins; a refusal is audited.
      const client = sessionClient(s);
      const refusal = await mcpServerDeps.clientBlock(client);
      if (refusal) {
        await recordAiClientRefused(
          s.a,
          {
            client: client === "invalid" ? null : client,
            refusal,
            surface: "mcp",
            grantId: s.grantId,
          },
          mcpServerDeps.audit,
        );
        throw new RpcError(MCP_CLIENT_BLOCKED, AI_KILL_MESSAGE.client);
      }
    }
    const ok = (result: unknown): McpAnswer => ({
      response: notification ? null : { jsonrpc: "2.0", id, result },
    });
    switch (msg.method) {
      case "ping":
        return ok({});
      case "initialize": {
        const [reg, apps] = await Promise.all([registryFor(s), mcpServerDeps.appsOn(s.a)]);
        const visible = visibleTools(reg.all, reg.facts);
        return ok({
          protocolVersion: negotiateVersion(msg.params?.protocolVersion),
          capabilities: {
            tools: { listChanged: false },
            prompts: { listChanged: false },
            ...(apps ? { resources: { listChanged: false } } : {}),
          },
          serverInfo: { name: SERVER_NAME, title: "Academorix", version: SERVER_VERSION },
          instructions: serverInstructions(visible),
        });
      }
      case "tools/list": {
        assertNoCursor(msg.params);
        const [reg, apps] = await Promise.all([registryFor(s), mcpServerDeps.appsOn(s.a)]);
        const tools = visibleTools(reg.all, reg.facts);
        return ok({
          tools: tools.map((t) => (apps ? withCard(listing(t), t.kind) : listing(t))),
        });
      }
      case "tools/call": {
        const reg = await registryFor(s);
        const answer = await callTool(s, reg, id, msg.params);
        return notification ? { response: null } : answer;
      }
      case "resources/list": {
        assertNoCursor(msg.params);
        return ok({ resources: (await mcpServerDeps.appsOn(s.a)) ? cardResources() : [] });
      }
      case "resources/templates/list": {
        assertNoCursor(msg.params);
        return ok({ resourceTemplates: [] });
      }
      case "resources/read": {
        if (!(await mcpServerDeps.appsOn(s.a)))
          throw new RpcError(RESOURCE_NOT_FOUND, "Resource not found");
        return ok(readCardResource(msg.params?.uri));
      }
      case "prompts/list": {
        assertNoCursor(msg.params);
        const reg = await registryFor(s);
        return ok({ prompts: visiblePrompts(visibleTools(reg.all, reg.facts)) });
      }
      case "prompts/get": {
        const reg = await registryFor(s);
        return ok(
          renderPrompt(visibleTools(reg.all, reg.facts), msg.params?.name, msg.params?.arguments),
        );
      }
      default:
        throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${msg.method}`);
    }
  } catch (e) {
    if (notification) return { response: null };
    const err = e instanceof RpcError ? e : new RpcError(INTERNAL_ERROR, messageOf(e));
    return { response: rpcError(id, err.code, err.message, err.data) };
  }
}
