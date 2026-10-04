/*
 * Intercom + sensitive-route policy (spec 046, criteria 6.7–6.11) — pure, import-free, so the
 * console's node test (`scripts/intercom-policy.test.mjs`) runs it directly.
 *
 *   - SENSITIVE_ROUTES is the ONE list of console routes that show special-category data
 *     (medical, safeguarding cases, injuries, the audit log where PII is revealed). The
 *     Intercom Messenger never loads on them (and shuts down when you navigate onto one), and
 *     a screenshot attached to a support ticket from one asks first.
 *   - pickIntercomAttributes keeps ONLY the allow-listed keys (`INTERCOM_ATTRIBUTE_KEYS` from
 *     the contract): no names of athletes or guardians, no free text, ever.
 */

/** Path prefixes (segment-aware: "/health/medical" covers "/health/medical/…"). */
export const SENSITIVE_ROUTES = [
  // Medical & clearances (special category).
  "/health/medical",
  // Safeguarding cases (special category; DSL rota only).
  "/health/safeguarding",
  // Incidents, injuries and return-to-play clearances (health data).
  "/health/incidents",
  // The audit log, where personal and special-category values can be revealed.
  "/settings/audit",
] as const;

/** Whether a console pathname is (inside) a sensitive route. */
export function isSensitiveRoute(pathname: string): boolean {
  const clean = (pathname.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  return SENSITIVE_ROUTES.some((p) => clean === p || clean.startsWith(`${p}/`));
}

export type IntercomRegion = "us" | "eu" | "au";

/** The Messenger's API host for the workspace's data region (default: US). */
export function intercomApiBase(region: IntercomRegion | string | null | undefined): string {
  if (region === "eu") return "https://api-iam.eu.intercom.io";
  if (region === "au") return "https://api-iam.au.intercom.io";
  return "https://api-iam.intercom.io";
}

/**
 * Only the allow-listed keys, and only string values — anything else (a name, an email, a
 * nested object, free text under an unknown key) is dropped.
 */
export function pickIntercomAttributes(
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

/** An Intercom app id is short and alphanumeric; anything else never reaches a script URL. */
export const isIntercomAppId = (id: string | null | undefined): id is string =>
  typeof id === "string" && /^[a-z0-9]{4,32}$/i.test(id);

export interface IntercomGateInput {
  /** The server's answer (`intercomIdentity().enabled`) — chat switched on for this staff member. */
  enabled: boolean;
  appId: string | null | undefined;
  userHash: string | null | undefined;
  pathname: string;
  /** An Impersonation Session is active: never chat as someone else. */
  impersonating: boolean;
  signedIn: boolean;
}

/** Whether the Messenger may be loaded (or stay booted) right now. */
export function shouldLoadIntercom(i: IntercomGateInput): boolean {
  return (
    i.signedIn &&
    i.enabled &&
    !i.impersonating &&
    isIntercomAppId(i.appId) &&
    typeof i.userHash === "string" &&
    i.userHash.length > 0 &&
    !isSensitiveRoute(i.pathname)
  );
}

export interface IntercomIdentityLike {
  appId: string | null;
  userHash: string | null;
  region: string;
  attributes: Readonly<Record<string, unknown>> | null;
}

/** The `Intercom("boot", …)` settings: app id, identity verification, region + allow-list. */
export function intercomBootSettings(
  identity: IntercomIdentityLike,
  allowed: readonly string[],
): Record<string, string> {
  return {
    ...pickIntercomAttributes(identity.attributes, allowed),
    app_id: identity.appId ?? "",
    user_hash: identity.userHash ?? "",
    api_base: intercomApiBase(identity.region),
  };
}

/** Every key a boot payload may carry: the allow-list plus Intercom's own settings. */
export const INTERCOM_SETTING_KEYS = ["app_id", "user_hash", "api_base"] as const;
