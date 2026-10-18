import { INTERCOM_ATTRIBUTE_KEYS, type IntercomAttributeKey } from "@academorix/api";
import { useFlag } from "@academorix/api/react";
import type { Persona } from "@academorix/domain";

/*
 * Support chat on mobile (spec 046, criterion 6.10). The app loads no Intercom Messenger unless
 * the platform flag `support.chat.mobile` is on (FLAG_CATALOGUE: off everywhere by default, an
 * operator flips it) — and then for Guardians only, after the Guardian's consent is recorded.
 */

/** Whether the app may load the support chat Messenger. Pure — the caller supplies each input. */
export function mobileChatAllowed(input: {
  flagOn: boolean;
  guardianConsent: boolean;
  persona: Persona | "guardian" | null;
}): boolean {
  const guardian = input.persona === "family" || input.persona === "guardian";
  return input.flagOn === true && input.guardianConsent === true && guardian;
}

/** The `support.chat.mobile` platform flag from the Member Config (catalogue default: off). */
export const useMobileChatFlag = (): boolean => useFlag("support.chat.mobile");

/*
 * The rest of the console's Messenger gate (`apps/console/src/lib/intercom-policy.ts`, criteria
 * 6.7–6.11), for the app. The native Intercom SDK is not wired yet (it needs a dev-client
 * rebuild); when it is, it boots only while `shouldLoadMobileChat` is true, with the JWT from
 * `intercomIdentity()` and `mobileChatAttributes` — nothing else.
 */

/** App routes showing special-category data (medical, pickup, incidents, concerns, access log). */
export const MOBILE_SENSITIVE_ROUTES = ["/medical", "/safety"] as const;

/** Whether an app pathname is (inside) a sensitive route. Segment-aware, like the console. */
export function isSensitiveMobileRoute(pathname: string): boolean {
  const clean = (pathname.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  return MOBILE_SENSITIVE_ROUTES.some((p) => clean === p || clean.startsWith(`${p}/`));
}

export interface MobileChatGateInput {
  flagOn: boolean;
  guardianConsent: boolean;
  persona: Persona | "guardian" | null;
  /** The server's answer (`intercomIdentity().enabled`). */
  enabled: boolean;
  appId: string | null | undefined;
  intercomUserJwt: string | null | undefined;
  pathname: string;
  /** An Impersonation Session is active: never chat as someone else. */
  impersonating: boolean;
}

/** Whether the Messenger may be booted (or stay booted) right now. */
export function shouldLoadMobileChat(i: MobileChatGateInput): boolean {
  return (
    mobileChatAllowed(i) &&
    i.enabled === true &&
    !i.impersonating &&
    typeof i.appId === "string" &&
    /^[a-z0-9]{4,32}$/i.test(i.appId) &&
    typeof i.intercomUserJwt === "string" &&
    i.intercomUserJwt.length > 0 &&
    !isSensitiveMobileRoute(i.pathname)
  );
}

/** Only the allow-listed attribute keys with non-empty string values: no names, no free text. */
export function mobileChatAttributes(
  attributes: Readonly<Record<string, unknown>> | null | undefined,
): Partial<Record<IntercomAttributeKey, string>> {
  const out: Partial<Record<IntercomAttributeKey, string>> = {};
  for (const key of INTERCOM_ATTRIBUTE_KEYS) {
    const v = attributes?.[key];
    if (typeof v === "string" && v.length > 0) out[key] = v;
  }
  return out;
}
