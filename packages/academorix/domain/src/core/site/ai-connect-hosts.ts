/*
 * Connect buttons for outside assistants (ACA-2748): how Claude, ChatGPT, Cursor and Codex reach
 * the Academorix MCP server, per host. Pure: the server builds the list for one person in one
 * academy (services/academorix/assistant/src/modules/ai_consent/functions/connectors/connect-options.ts) after the academy's flags,
 * its AI policy (ACA-2744) and the person's own scopes said yes; a client only draws the buttons
 * the server answered and never decides which ones show (rule 5).
 *
 * Every host connects with OAuth to the one MCP address (`<api>/mcp`, `https://api.academorix.com/mcp`
 * in production until `mcp.<apex>` is routed, ACA-3137 FLAG 6): the host finds the sign-in host from the server's
 * challenge, the person signs in and picks what it may do on the consent screen. So no option
 * carries a key, a token, a code or an academy: only the address. `aiConnectHostOptions` refuses an
 * address that is not plain https (http only for a loopback address in local runs).
 *
 *   claude    open Claude's connector settings, add a custom connector with the copied address
 *   chatgpt   open ChatGPT's connector settings (developer mode), add the copied address
 *   cursor    Cursor's own install link (`cursor://anysphere.cursor-deeplink/mcp/install`) with
 *             the address as the server's only setting
 *   codex     the Codex command that adds the server, then `codex mcp login` signs in
 *
 * Each host also has "Copy address". The vendors' pages and link formats are theirs: when one
 * changes, this table is the only place to change.
 */

/**
 * An outside assistant with a connect button. Explicit unions (not `(typeof X)[number]`): the
 * Encore parser reads these on wire types.
 */
export type AiConnectHost = "claude" | "chatgpt" | "cursor" | "codex";

export const AI_CONNECT_HOSTS: readonly AiConnectHost[] = ["claude", "chatgpt", "cursor", "codex"];

export const isAiConnectHost = (v: unknown): v is AiConnectHost =>
  typeof v === "string" && AI_CONNECT_HOSTS.some((h) => h === v);

/** What a button does: open a page or an app link, or copy a text (an address or a command). */
export type AiConnectActionKind = "open" | "copy";

/** What a copied text is, so the button can say so ("Copy address", "Copy command"). */
export type AiConnectCopyFormat = "url" | "command";

export interface AiConnectAction {
  kind: AiConnectActionKind;
  /** `open`: the https page or the app link; `copy`: the text copied. */
  value: string;
  /** Set for `copy` only. */
  format: AiConnectCopyFormat | null;
}

export interface AiConnectHostOption {
  host: AiConnectHost;
  /** The main button first, "Copy address" last. */
  actions: AiConnectAction[];
}

/** The server's name for itself in a host's list (Cursor, Codex). */
export const AI_CONNECT_SERVER_NAME = "academorix";

/** Claude: Settings → Connectors → Add custom connector. */
export const CLAUDE_CONNECTORS_URL = "https://claude.ai/settings/connectors";
/** ChatGPT: Settings → Connectors (developer mode) → Create. */
export const CHATGPT_CONNECTORS_URL = "https://chatgpt.com/#settings/Connectors";
/** Cursor's MCP install link. */
export const CURSOR_INSTALL_LINK = "cursor://anysphere.cursor-deeplink/mcp/install";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Standard base64 of an ASCII text (the Cursor link's `config`); null for anything else. */
export function asciiBase64(text: string): string | null {
  const bytes: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp > 0x7e || cp < 0x20) return null;
    bytes.push(cp);
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64.charAt((n >> 18) & 63) + B64.charAt((n >> 12) & 63);
    out += i + 1 < bytes.length ? B64.charAt((n >> 6) & 63) : "=";
    out += i + 2 < bytes.length ? B64.charAt(n & 63) : "=";
  }
  return out;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The MCP address as the buttons may use it, or null: https with a host and a path, no user, no
 * query and no fragment (a credential never travels in a URL); http only for a loopback address
 * when `loopback` is allowed (local runs and tests).
 */
export function connectableMcpUrl(
  url: string | null | undefined,
  opts: { loopback?: boolean } = {},
): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.username || u.password || u.search || u.hash || url.includes("?") || url.includes("#"))
    return null;
  if (!u.hostname) return null;
  const https = u.protocol === "https:";
  const loopback =
    u.protocol === "http:" && opts.loopback === true && LOOPBACK_HOSTS.has(u.hostname);
  if (!https && !loopback) return null;
  const path = u.pathname.replace(/\/+$/, "");
  return `${u.protocol}//${u.host}${path}`;
}

const copyUrl = (mcpUrl: string): AiConnectAction => ({
  kind: "copy",
  value: mcpUrl,
  format: "url",
});

/** One host's buttons for this address (already checked with `connectableMcpUrl`). */
function hostOption(host: AiConnectHost, mcpUrl: string): AiConnectHostOption | null {
  switch (host) {
    case "claude":
      return {
        host,
        actions: [{ kind: "open", value: CLAUDE_CONNECTORS_URL, format: null }, copyUrl(mcpUrl)],
      };
    case "chatgpt":
      return {
        host,
        actions: [{ kind: "open", value: CHATGPT_CONNECTORS_URL, format: null }, copyUrl(mcpUrl)],
      };
    case "cursor": {
      const config = asciiBase64(JSON.stringify({ url: mcpUrl }));
      if (config === null) return null;
      const link = `${CURSOR_INSTALL_LINK}?name=${AI_CONNECT_SERVER_NAME}&config=${encodeURIComponent(config)}`;
      return { host, actions: [{ kind: "open", value: link, format: null }, copyUrl(mcpUrl)] };
    }
    case "codex":
      return {
        host,
        actions: [
          {
            kind: "copy",
            value: `codex mcp add ${AI_CONNECT_SERVER_NAME} --url ${mcpUrl}`,
            format: "command",
          },
          copyUrl(mcpUrl),
        ],
      };
  }
}

/**
 * The connect buttons for every host, in the fixed order, for an MCP address; none when the address
 * is not connectable. The server calls this only after it decided the person may connect at all.
 */
export function aiConnectHostOptions(
  mcpUrl: string | null | undefined,
  opts: { loopback?: boolean } = {},
): AiConnectHostOption[] {
  const url = connectableMcpUrl(mcpUrl, opts);
  if (url === null) return [];
  return AI_CONNECT_HOSTS.flatMap((h) => {
    const o = hostOption(h, url);
    return o ? [o] : [];
  });
}

/** Why the server shows no connect buttons (the person sees one line, never the reason's detail). */
export type AiConnectHiddenReason =
  | "server_off"
  | "oauth_off"
  | "mcp_off"
  | "policy_channel_off"
  | "policy_role_cannot_connect"
  | "nothing_to_share"
  | "no_address";

/** What the server read for one person in one academy before showing the buttons. */
export interface AiConnectFacts {
  /** This environment serves the MCP server and the OAuth authorization server. */
  serverOn: boolean;
  /** `ai.oauth` for the academy. */
  oauthOn: boolean;
  /** `ai.mcp.server` for the academy. */
  mcpOn: boolean;
  /** The academy's AI policy (null while `ai.policies` is off: no narrowing). */
  policyRefusal: "channel_off" | "role_cannot_connect" | null;
  /** How many area scopes a consent would offer this person now (layers 1 to 3, ACA-2716). */
  offeredScopes: number;
  /** The MCP address for this environment. */
  mcpUrl: string | null;
}

export type AiConnectVerdict =
  | { show: true; mcpUrl: string; hosts: AiConnectHostOption[] }
  | { show: false; reason: AiConnectHiddenReason };

/**
 * Whether the person sees the outside-assistant buttons, and which. Every gate must say yes; the
 * first no hides every button (a host that could not finish the consent is never offered).
 */
export function aiConnectVerdict(
  f: AiConnectFacts,
  opts: { loopback?: boolean } = {},
): AiConnectVerdict {
  if (!f.serverOn) return { show: false, reason: "server_off" };
  if (!f.oauthOn) return { show: false, reason: "oauth_off" };
  if (!f.mcpOn) return { show: false, reason: "mcp_off" };
  if (f.policyRefusal === "channel_off") return { show: false, reason: "policy_channel_off" };
  if (f.policyRefusal === "role_cannot_connect")
    return { show: false, reason: "policy_role_cannot_connect" };
  if (f.offeredScopes <= 0) return { show: false, reason: "nothing_to_share" };
  const mcpUrl = connectableMcpUrl(f.mcpUrl, opts);
  const hosts = aiConnectHostOptions(mcpUrl, opts);
  if (mcpUrl === null || hosts.length === 0) return { show: false, reason: "no_address" };
  return { show: true, mcpUrl, hosts };
}
