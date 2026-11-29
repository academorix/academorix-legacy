import type { AiPermissionId } from "@academorix/domain";
import { ai, config } from "~encore/clients";

import type { AuditInput } from "../../../lib/audit";
import type { AuthData } from "../../../lib/auth-data";
import { profileOf } from "../agent/profile";
import { recordAudit } from "../audit-publish";
import { callerIsMinorAthlete, MINOR_AI_OFF } from "../minors";
import { aiPermissionsFor, NOT_PERMITTED } from "../permissions";
import { ARGUMENT_REFUSED, undeclaredArguments } from "../security/deputy-rules";
import { agentToolsFor, callAgentTool, type AgentMcpTool } from "./agent-tools";
import { BILLING_TOOL_DEFS, callBillingTool, isBillingTool } from "./billing-tools";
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
  MCP_CONSENT_REQUIRED,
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
 */

type Caller = AuthData & { tenantID: string; userID: string };

/** A connection as the grant defines it (endpoint.ts builds it from the introspection). */
export interface OAuthSession {
  a: Caller;
  grantId: string;
  clientId: string;
  scopes: readonly string[];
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
  aiOn: async (a: Caller): Promise<{ on: boolean; message: string | null }> => {
    const r = await ai.availability({ authData: a });
    return { on: r.on, message: r.message ?? null };
  },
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
    await mcpServerDeps.audit(
      s.a,
      auditInput(s, "assistant.mcp_tool_refused", [
        { field: "tool", after: name, class: "internal" },
        { field: "reason", after: "argument_refused", class: "internal" },
      ]),
    );
    return result(toolError(ARGUMENT_REFUSED));
  }
  await mcpServerDeps.audit(
    s.a,
    auditInput(s, "assistant.mcp_tool_called", [
      { field: "tool", after: name, class: "internal" },
      { field: "kind", after: def.kind, class: "internal" },
    ]),
  );
  const agentTool = reg.agent.get(name);
  // ACA-2727: with the cards on, the result carries its card model (built from the result alone).
  const carded = async (r: ToolResult): Promise<McpAnswer> =>
    result((await mcpServerDeps.appsOn(s.a)) ? withCardModel(name, def.kind, r) : r);
  try {
    if (isBillingTool(name)) return carded(await callBillingTool(s.a, name, args));
    if (agentTool)
      return carded(
        await callAgentTool(s.a, { tenant: s.a.tenantID, grant: s.grantId }, agentTool, args),
      );
  } catch (e) {
    if (e instanceof RpcError) throw e;
    return result(toolError(messageOf(e)));
  }
  throw new RpcError(INVALID_PARAMS, `Unknown tool: ${name}`);
}

/**
 * One JSON-RPC message from an OAuth connection → its answer (null for a notification). Product
 * errors from a tool (not found, refused, permission) come back as a tool result with `isError`,
 * as MCP expects; protocol errors as JSON-RPC errors.
 */
export async function handleOAuthMcp(s: OAuthSession, msg: RpcRequest): Promise<McpAnswer> {
  const id = msg.id ?? null;
  const notification = isNotification(msg);
  try {
    if (msg.method.startsWith("notifications/")) return { response: null };
    if (msg.method !== "ping") {
      // DPIA C11: these tools are Academorix AI, so they obey the platform kill switch and the
      // academy's own switch like every other AI surface (checked on every message).
      const on = await mcpServerDeps.aiOn(s.a);
      if (!on.on) throw new RpcError(MCP_AI_OFF, on.message ?? "Academorix AI is turned off");
      // DPIA C10: no AI for athletes under 18, whatever the switches say.
      if (await mcpServerDeps.minorAthlete(s.a)) throw new RpcError(MCP_AI_OFF, MINOR_AI_OFF);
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
    return { response: rpcError(id, err.code, err.message) };
  }
}
