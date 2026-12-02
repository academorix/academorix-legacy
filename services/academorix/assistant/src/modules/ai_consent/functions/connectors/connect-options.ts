import {
  aiConnectVerdict,
  offeredAreaScopes,
  type AiConnectFacts,
  type AiConnectHiddenReason,
  type AiConnectHostOption,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { tenantCaller } from "../../../../../../../platform/service-kit/authz";
import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import { guard } from "../../../../../../../platform/service-kit/errors";
import {
  oauthDiscoveryOn,
  oauthResources,
} from "../../../../../../../id/identity/src/modules/identity/actions/oauth/config";
import type { AiChatStartOption } from "../channels/chat-start-rule";
import { chatStartOptionsFor } from "../channels/link";
import { MCP_SERVER_FLAG } from "../mcp/endpoint";
import { loopbackAllowed, mcpServerOn, resourceForHost } from "../mcp/resource";
import { policyConnectRefusal } from "../policy/store";
import { connectorScopesFor } from "./layers";

/*
 * Connect buttons for outside assistants (ACA-2748): which of Claude, ChatGPT, Cursor and Codex
 * the person sees under Settings → AI → Connected apps (console) and AI → Connected apps (app),
 * and what each button opens or copies.
 *
 *   GET /assistant/ai/connect-options   for the caller in the session's academy (rule 10): the
 *                                       buttons, or none and why
 *
 * Read on the server on every call, never cached, never from a client field. Every gate must say
 * yes, else no button shows (the person can't use what they can't finish):
 *
 *   1. this environment serves the MCP server and the OAuth authorization server (production stays
 *      dark until the AI day-1 switch-on: `MCP_SERVER_ON`, `OAUTH_DISCOVERY_ON`);
 *   2. `ai.oauth` on for the academy (every host connects with OAuth, never a pasted key);
 *   3. `ai.mcp.server` on for the academy;
 *   4. the academy's AI policy (ACA-2744): MCP on and a role of the caller may connect;
 *   5. the consent would offer the person at least one area scope now (ACA-2716 layers 1 to 3: the
 *      academy's AI switch and region, either side's switch, the role, a minor athlete or a role
 *      with no AI excluded, their AI permissions).
 *
 * `chats` (ACA-2748): the WhatsApp and Telegram buttons, decided apart from the MCP gates (a chat
 * needs no MCP server): each shows only when this environment has the assistant's bot or number,
 * the academy's AI and the channel's flag are on (`ai.channels.whatsapp`, `ai.channels.telegram`,
 * OFF in production), the person may use AI and the academy's AI policy lets the channel and a role
 * of theirs through (channels/link.ts `chatStartOptionsFor`). A button only starts a link: the
 * person still sends the start code in the chat and confirms the chat in the app.
 *
 * A flag or policy read that fails hides the buttons (fail closed). The buttons only point at the
 * MCP address (`mcp.<apex>/mcp`; the API's own `/mcp` where there is no apex): the consent screen,
 * the grant and every call enforce all of this again, so a button never decides anything.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export interface AiConnectOptionsWire {
  /** Whether any button shows. */
  available: boolean;
  /** Why none shows (null when they do): a client may say "not switched on here", nothing more. */
  hiddenReason: AiConnectHiddenReason | null;
  /** The address the buttons point at (null when none shows). */
  mcpUrl: string | null;
  /** Claude, ChatGPT, Cursor and Codex, in that order (empty when none shows). */
  hosts: AiConnectHostOption[];
  /**
   * ACA-2748: the WhatsApp and Telegram buttons the person may use here, in that order, whatever
   * the MCP gates said (empty when none). `available` and `hiddenReason` are the MCP hosts' only.
   */
  chats: AiChatStartOption[];
}

/** A flag for the caller's academy; a read that fails is off. */
async function flagOn(a: AuthData, key: string): Promise<boolean> {
  try {
    return (await config.capabilityFlag({ key }, { authData: a })).on;
  } catch {
    return false;
  }
}

/** The policy's answer for MCP; a policy that cannot be read refuses (never the open default). */
async function mcpPolicyRefusal(a: Caller): Promise<AiConnectFacts["policyRefusal"]> {
  try {
    return await policyConnectRefusal(a, "mcp");
  } catch {
    return "channel_off";
  }
}

/** How many area scopes the consent would offer now; unreadable is none. */
async function offeredNow(a: Caller): Promise<number> {
  try {
    return offeredAreaScopes(await connectorScopesFor(a)).length;
  } catch {
    return 0;
  }
}

/** What the server reads for one person in one academy (exported for the Encore tests). */
export async function connectFacts(a: Caller): Promise<AiConnectFacts> {
  const env = envConfig();
  const serverOn = mcpServerOn(env) && oauthDiscoveryOn(env);
  if (!serverOn)
    return {
      serverOn,
      oauthOn: false,
      mcpOn: false,
      policyRefusal: null,
      offeredScopes: 0,
      mcpUrl: null,
    };
  const [oauthOn, mcpOn, policyRefusal, offeredScopes] = await Promise.all([
    flagOn(a, "ai.oauth"),
    flagOn(a, MCP_SERVER_FLAG),
    mcpPolicyRefusal(a),
    offeredNow(a),
  ]);
  return {
    serverOn,
    oauthOn,
    mcpOn,
    policyRefusal,
    offeredScopes,
    // The primary resource (the MCP host where there is one), never one a request names.
    mcpUrl: resourceForHost(oauthResources(env), undefined, { loopback: loopbackAllowed(env) }),
  };
}

/** The buttons for one caller. */
export async function connectOptionsFor(a: Caller): Promise<AiConnectOptionsWire> {
  const [facts, chats] = await Promise.all([
    connectFacts(a),
    chatStartOptionsFor(a).catch((): AiChatStartOption[] => []),
  ]);
  const verdict = aiConnectVerdict(facts, { loopback: loopbackAllowed(envConfig()) });
  if (!verdict.show)
    return { available: false, hiddenReason: verdict.reason, mcpUrl: null, hosts: [], chats };
  return {
    available: true,
    hiddenReason: null,
    mcpUrl: verdict.mcpUrl,
    hosts: verdict.hosts,
    chats,
  };
}

export const aiConnectOptions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/ai/connect-options",
  },
  async (): Promise<AiConnectOptionsWire> => guard(async () => connectOptionsFor(tenantCaller())),
);
