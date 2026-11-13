/*
 * Chatwoot widget policy (spec 046 criteria 6.7–6.11, self-hosted Chatwoot in the UAE) — pure and
 * import-free, so the console's node test (`scripts/chatwoot-policy.test.mjs`) runs it directly.
 *
 *   - The widget loads only while the server says so (`supportChatIdentity().enabled`, which
 *     already checked the provider, the academy setting, the token and the session), never on a
 *     sensitive route (`isSensitiveRoute`, shared with Intercom) and never while impersonating.
 *   - The script comes from the Chatwoot server itself (`<baseUrl>/packs/js/sdk.js`), loaded at
 *     run time: nothing of Chatwoot is in the console bundle. Only the PINNED origin
 *     (`pinnedChatwootOrigin`: support.academorix.com, or a support host under academorix.online
 *     for staging) is ever loaded, whatever the server answers.
 *   - Identity is the server's: `identifier` (user id) + `identifier_hash` (HMAC). The display
 *     name is built from allow-listed attributes only (role and academy name, never a person's
 *     name); custom attributes keep only `CHATWOOT_ATTRIBUTE_KEYS`.
 */
import { pinnedChatwootOrigin } from "@academorix/api";

import { isSensitiveRoute } from "./intercom-policy";

/** The pinned Chatwoot origin, or null: it becomes a script source, so nothing else passes. */
export const chatwootOrigin = (url: string | null | undefined): string | null =>
  pinnedChatwootOrigin(url);

/** Website tokens are short and URL-safe; anything else never reaches the SDK. */
export const isChatwootToken = (t: string | null | undefined): t is string =>
  typeof t === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(t);

/** The SDK script on the Chatwoot server. */
export const chatwootScriptUrl = (origin: string): string => `${origin}/packs/js/sdk.js`;

export interface ChatwootIdentityLike {
  baseUrl: string;
  websiteToken: string;
  identifier: string;
  identifierHash: string;
  attributes: Readonly<Record<string, unknown>> | null;
}

export interface ChatwootGateInput {
  /** The server's answer (`supportChatIdentity().enabled`). */
  enabled: boolean;
  chatwoot: ChatwootIdentityLike | null | undefined;
  pathname: string;
  /** An Impersonation Session is active: never chat as someone else. */
  impersonating: boolean;
  signedIn: boolean;
}

/** Whether the widget may be loaded (or stay visible) right now. */
export function shouldLoadChatwoot(i: ChatwootGateInput): boolean {
  const c = i.chatwoot;
  return (
    i.signedIn &&
    i.enabled &&
    !i.impersonating &&
    !!c &&
    chatwootOrigin(c.baseUrl) !== null &&
    isChatwootToken(c.websiteToken) &&
    typeof c.identifier === "string" &&
    c.identifier.length > 0 &&
    /^[0-9a-f]{64}$/.test(c.identifierHash) &&
    !isSensitiveRoute(i.pathname)
  );
}

/** Only the allow-listed keys with non-empty string values (no names, no free text). */
export function pickChatwootAttributes(
  attributes: Readonly<Record<string, unknown>> | null | undefined,
  allowed: readonly string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!attributes) return out;
  for (const key of allowed) {
    const v = attributes[key];
    if (typeof v === "string" && v.length > 0) out[key] = v;
  }
  return out;
}

/**
 * Chatwoot's SDK refuses a user without a name, email or avatar. The name is the role and the
 * academy ("owner · Falcons Academy"): allow-listed attributes only, never the person's name.
 */
export function chatwootDisplayName(
  attributes: Readonly<Record<string, unknown>> | null | undefined,
): string {
  const role = typeof attributes?.role === "string" ? attributes.role : "";
  const academy = typeof attributes?.academy_name === "string" ? attributes.academy_name : "";
  return [role, academy].filter(Boolean).join(" · ") || "Academorix member";
}

/** The `$chatwoot.setUser(identifier, …)` payload: the HMAC and the display name, nothing else. */
export function chatwootUser(identity: ChatwootIdentityLike): {
  identifier_hash: string;
  name: string;
} {
  return {
    identifier_hash: identity.identifierHash,
    name: chatwootDisplayName(identity.attributes),
  };
}

/** Every key a setUser payload may carry. */
export const CHATWOOT_USER_KEYS = ["identifier_hash", "name"] as const;
