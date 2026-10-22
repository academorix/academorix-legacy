import { createHmac } from "node:crypto";

import type { Keyring } from "@academorix/backend-kit/token-crypto";
import type { GenericOAuthConfig } from "better-auth/plugins";

/*
 * UAE PASS (backlog 16.3, ADR 0030) as a Better Auth generic-OAuth provider.
 *
 *   authorize  GET  <host>/idshub/authorize   state (Better Auth, bound to the browser), the exact
 *                                              registered redirect URI, acr_values, scope
 *   token      POST <host>/idshub/token        back-channel, HTTP Basic client authentication; the
 *                                              client secret never reaches a browser or device
 *   userinfo   GET  <host>/idshub/userinfo     bearer access token → the verified profile
 *   logout     GET  <host>/idshub/logout       Better Auth's sign-out returns / redirects to it
 *
 * The profile is reduced to an allow-list here. The Emirates ID number (`idn`, special PII) is
 * sealed and hashed the moment it is read and never travels further: Better Auth, its hooks,
 * logs and clients only ever see the profile without it. The verified attributes are persisted
 * after Better Auth links / signs in the account (`uae-pass-store.ts`, account database hooks).
 *
 * Policy (ADR 0030):
 *   - sign-in to an account already linked to this UAE PASS uuid: any user type (SOP1 = login only);
 *   - link: only by a signed-in user (Settings → Security), only SOP2 / SOP3, never implicitly
 *     because an Academorix account has the same email (Better Auth would otherwise auto-link);
 *   - sign-up (explicit `requestSignUp` only): SOP2 / SOP3 only;
 *   - one Emirates ID verifies one Academorix account.
 */

export const UAE_PASS_PROVIDER_ID = "uaepass";

/** The one scope a private entity gets for authentication. */
export const UAE_PASS_SCOPE = "urn:uae:digitalid:profile:general";

/** Web login level (the mobile app-to-app `…mobileondevice` variant is backlog 16.5). */
export const UAE_PASS_WEB_ACR = "urn:safelayer:tws:policies:authentication:level:low";

export type UaePassUserType = "SOP1" | "SOP2" | "SOP3";

/** The userinfo response, as UAE PASS documents it (only the fields we read). */
export interface UaePassProfile {
  sub?: string;
  uuid?: string;
  email?: string;
  mobile?: string;
  fullnameEN?: string;
  fullnameAR?: string;
  firstnameEN?: string;
  lastnameEN?: string;
  firstnameAR?: string;
  lastnameAR?: string;
  nationalityEN?: string;
  nationalityAR?: string;
  gender?: string;
  /** SOP1 = mobile + email verified only; SOP2 / SOP3 = Emirates ID verified. */
  userType?: string;
  /** Emirates ID number: special PII, read once by `readUaePassProfile` and sealed. */
  idn?: string;
}

/** The verified attributes we keep (no Emirates ID: that is `SealedIdn`). */
export interface UaePassAttributes {
  fullNameEn: string | null;
  fullNameAr: string | null;
  firstNameEn: string | null;
  lastNameEn: string | null;
  firstNameAr: string | null;
  lastNameAr: string | null;
  nationalityEn: string | null;
  nationalityAr: string | null;
  gender: string | null;
  email: string | null;
  mobile: string | null;
}

/** The Emirates ID number as stored: sealed, hashed for the duplicate check, last 4 for display. */
export interface SealedIdn {
  keyId: string;
  sealed: string;
  hash: string;
  last4: string;
}

/** One UAE PASS userinfo response, reduced and with the Emirates ID already sealed. */
export interface UaePassIdentity {
  subject: string;
  userType: UaePassUserType;
  attributes: UaePassAttributes;
  idn: SealedIdn | null;
}

/**
 * The profile handed to Better Auth (`getUserInfo` → `data`, the `validateUserInfo` source and
 * the account subject). Never carries the Emirates ID.
 */
export interface UaePassPublicProfile {
  [key: string]: unknown;
  id: string;
  sub: string;
  uuid: string;
  userType: UaePassUserType;
  email: string | null;
  emailVerified: boolean;
  name: string;
}

export function uaePassHost(production: boolean): string {
  return production ? "https://id.uaepass.ae" : "https://stg-id.uaepass.ae";
}

export type UaePassLevel = "sop1" | "sop2" | "sop3";

/** `userType` → level; anything unknown counts as the lowest (sign-in only, not verified). */
export function uaePassLevel(userType: string | undefined): UaePassLevel {
  const t = userType?.trim().toLowerCase();
  return t === "sop2" || t === "sop3" ? t : "sop1";
}

/** "Verified identity" needs SOP2/3 (Emirates ID checked by UAE PASS); SOP1 is sign-in only. */
export function isVerifiedLevel(level: string | null | undefined): boolean {
  return level === "sop2" || level === "sop3";
}

/** The verified EN / AR names from a profile (null when UAE PASS sent none). */
export function verifiedNames(p: UaePassProfile): { en: string | null; ar: string | null } {
  const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" ").trim();
  return {
    en: p.fullnameEN?.trim() || join(p.firstnameEN, p.lastnameEN) || null,
    ar: p.fullnameAR?.trim() || join(p.firstnameAR, p.lastnameAR) || null,
  };
}

/** The level + names part of an identity, for `uae_pass_links` (ADR 0011, 16.6). No Emirates ID. */
export function levelProfileOf(i: UaePassIdentity): UaePassProfile {
  const a = i.attributes;
  const v = (x: string | null) => x ?? undefined;
  return {
    uuid: i.subject,
    userType: i.userType,
    fullnameEN: v(a.fullNameEn),
    fullnameAR: v(a.fullNameAr),
    firstnameEN: v(a.firstNameEn),
    lastnameEN: v(a.lastNameEn),
    firstnameAR: v(a.firstNameAr),
    lastnameAR: v(a.lastNameAr),
  };
}

/** Whether a user type has the Emirates ID verified (what "verified with UAE PASS" means). */
export function isIdVerified(userType: UaePassUserType): boolean {
  return userType === "SOP2" || userType === "SOP3";
}

const text = (v: unknown, max = 200): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

/** Unknown or missing user types fail closed to SOP1 (not ID-verified). */
export function normalizeUserType(v: unknown): UaePassUserType {
  const t = typeof v === "string" ? v.trim().toUpperCase() : "";
  return t === "SOP2" || t === "SOP3" ? t : "SOP1";
}

/** The 15 digits of an Emirates ID number (`784-1990-1234567-1` or `784199012345671`), or null. */
export function normalizeIdn(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const digits = v.replace(/[\s-]/g, "");
  return /^784\d{12}$/.test(digits) ? digits : null;
}

/** The display name Better Auth stores on a new account. */
export function displayNameOf(a: UaePassAttributes): string {
  return (
    a.fullNameEn ||
    [a.firstNameEn, a.lastNameEn].filter(Boolean).join(" ").trim() ||
    a.fullNameAr ||
    [a.firstNameAr, a.lastNameAr].filter(Boolean).join(" ").trim() ||
    "UAE PASS user"
  );
}

export interface IdnCrypto {
  keyring: () => Keyring;
  hashKey: () => string;
}

/** The HMAC used for the one-Emirates-ID-one-account check. */
export function idnHash(digits: string, hashKey: string): string {
  return createHmac("sha256", hashKey).update(`uaepass-idn:${digits}`).digest("hex");
}

/** Additional authenticated data binding a sealed number to its UAE PASS account. */
export const idnAad = (subject: string) => `uaepass-idn:${subject}`;

/**
 * Reduce a userinfo response to what we keep, sealing the Emirates ID on the way. Null when the
 * response has no stable subject. An Emirates ID on an SOP1 profile is ignored (it can't be one).
 */
export function readUaePassProfile(raw: unknown, crypto: IdnCrypto): UaePassIdentity | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as UaePassProfile;
  const subject = text(p.uuid, 128) ?? text(p.sub, 128);
  if (!subject) return null;
  const userType = normalizeUserType(p.userType);
  const attributes: UaePassAttributes = {
    fullNameEn: text(p.fullnameEN),
    fullNameAr: text(p.fullnameAR),
    firstNameEn: text(p.firstnameEN),
    lastNameEn: text(p.lastnameEN),
    firstNameAr: text(p.firstnameAR),
    lastNameAr: text(p.lastnameAR),
    nationalityEn: text(p.nationalityEN, 80),
    nationalityAr: text(p.nationalityAR, 80),
    gender: text(p.gender, 20),
    email: text(p.email, 254)?.toLowerCase() ?? null,
    mobile: text(p.mobile, 32),
  };
  const digits = isIdVerified(userType) ? normalizeIdn(p.idn) : null;
  let idn: SealedIdn | null = null;
  if (digits) {
    const s = crypto.keyring().seal(digits, idnAad(subject));
    idn = {
      keyId: s.keyId,
      sealed: s.blob,
      hash: idnHash(digits, crypto.hashKey()),
      last4: digits.slice(-4),
    };
  }
  return { subject, userType, attributes, idn };
}

/** The Better Auth-facing profile: no Emirates ID, nothing beyond the sign-in essentials. */
export function publicProfileOf(i: UaePassIdentity): UaePassPublicProfile {
  return {
    id: i.subject,
    sub: i.subject,
    uuid: i.subject,
    userType: i.userType,
    email: i.attributes.email,
    // UAE PASS verifies the email of every account type (SOP1 included).
    emailVerified: Boolean(i.attributes.email),
    name: displayNameOf(i.attributes),
  };
}

/** Maps the (public) profile to a Better Auth user. */
export function mapUaePassProfile(p: { email?: unknown; name?: unknown }) {
  const email = typeof p.email === "string" && p.email ? p.email : undefined;
  return {
    name: typeof p.name === "string" && p.name ? p.name : "UAE PASS user",
    email,
    emailVerified: Boolean(email),
  };
}

/* ---------------------------------------------------------------------------------------------
 * The hand-over between `getUserInfo` and the account database hooks. Both run inside the same
 * callback request on the same instance, milliseconds apart; the entry holds only the sealed
 * number and is taken (deleted) by the hook, or dropped after a minute when the sign-in was
 * refused before an account was written.
 * ------------------------------------------------------------------------------------------- */

const PENDING_TTL_MS = 60_000;
const pending = new Map<string, { identity: UaePassIdentity; at: number }>();

function sweep(now: number): void {
  for (const [k, v] of pending) if (now - v.at > PENDING_TTL_MS) pending.delete(k);
}

export function holdPendingIdentity(identity: UaePassIdentity, now = Date.now()): void {
  sweep(now);
  pending.set(identity.subject, { identity, at: now });
}

/** Read without consuming (the `validateUserInfo` gate). */
export function peekPendingIdentity(subject: string, now = Date.now()): UaePassIdentity | null {
  const e = pending.get(subject);
  return e && now - e.at <= PENDING_TTL_MS ? e.identity : null;
}

/** Read and consume (the account hooks, once the link is written). */
export function takePendingIdentity(subject: string, now = Date.now()): UaePassIdentity | null {
  const e = peekPendingIdentity(subject, now);
  pending.delete(subject);
  return e;
}

/* ---------------------------------------------------------------------------------------------
 * The `user.validateUserInfo` gate.
 * ------------------------------------------------------------------------------------------- */

export type UaePassGateAction = "create-user" | "link-account" | "sign-in";

export interface UaePassGateInput {
  action: UaePassGateAction;
  /** The local user id the identity is about to sign into / link to (absent on create-user). */
  userId: string | null;
  /** The raw provider profile Better Auth passes (our public profile). */
  profile: Record<string, unknown> | undefined;
  /** Whether the OAuth state names a signed-in user who asked to link (Settings → Security). */
  explicitLink: boolean;
}

export interface UaePassGateDeps {
  /** The user already verified by this Emirates ID hash, or null. */
  userWithIdnHash: (hash: string) => Promise<string | null>;
}

export const UAE_PASS_REFUSALS = {
  profileUnavailable: {
    error: "uaepass_profile_unavailable",
    errorDescription: "UAE PASS didn't return your profile. Try again in a moment.",
  },
  unverified: {
    error: "uaepass_unverified",
    errorDescription:
      "Your UAE PASS account isn't verified yet. Upgrade it to a verified account in the UAE PASS app, then try again.",
  },
  linkRequired: {
    error: "uaepass_link_required",
    errorDescription:
      "An Academorix account already uses this email. Sign in to it, then link UAE PASS in Settings → Security.",
  },
  identityInUse: {
    error: "uaepass_identity_in_use",
    errorDescription:
      "This Emirates ID is already verified on another Academorix account. Sign in to that account instead.",
  },
} as const;

export type UaePassRefusal = (typeof UAE_PASS_REFUSALS)[keyof typeof UAE_PASS_REFUSALS];

/** Decide whether a UAE PASS identity may sign in, link or sign up. Undefined = allowed. */
export async function uaePassGate(
  input: UaePassGateInput,
  deps: UaePassGateDeps,
  now = Date.now(),
): Promise<UaePassRefusal | undefined> {
  const subject =
    typeof input.profile?.uuid === "string"
      ? input.profile.uuid
      : typeof input.profile?.sub === "string"
        ? input.profile.sub
        : null;
  const identity = subject ? peekPendingIdentity(subject, now) : null;
  if (!identity) return UAE_PASS_REFUSALS.profileUnavailable;
  // Signing in to an account already linked to this UAE PASS uuid: login only, any user type.
  if (input.action === "sign-in") return undefined;
  // Linking because an account has the same email, without the user asking: never.
  if (input.action === "link-account" && !input.explicitLink) return UAE_PASS_REFUSALS.linkRequired;
  if (!isIdVerified(identity.userType)) return UAE_PASS_REFUSALS.unverified;
  if (identity.idn) {
    const owner = await deps.userWithIdnHash(identity.idn.hash);
    if (owner && owner !== input.userId) return UAE_PASS_REFUSALS.identityInUse;
  }
  return undefined;
}

/* ---------------------------------------------------------------------------------------------
 * The provider config.
 * ------------------------------------------------------------------------------------------- */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface UaePassOAuthOptions {
  /** Production uses id.uaepass.ae; every other environment the staging IdP. */
  production: boolean;
  /** Better Auth's base URL including its base path (`https://api…/auth`). */
  authBaseURL: string;
  /** Where UAE PASS returns the browser after its logout (the console's sign-in page). */
  postLogoutURL: string;
  crypto: IdnCrypto;
  /** Tests only: a fake IdP origin instead of the UAE PASS host. */
  hostOverride?: string;
  /** Tests only: the HTTP client for the userinfo call (the token call uses Better Auth's). */
  fetch?: FetchLike;
  /** Records the level + verified names (`uae_pass_links`, 16.6); never sees the Emirates ID. */
  onProfile?: (profile: UaePassProfile) => Promise<void>;
}

/** The exact redirect URI registered with UAE PASS for this environment. */
export function uaePassRedirectURI(authBaseURL: string): string {
  return `${authBaseURL.replace(/\/+$/, "")}/callback/${UAE_PASS_PROVIDER_ID}`;
}

/** The UAE PASS logout URL that returns the browser to `postLogoutURL`. */
export function uaePassLogoutURL(host: string, postLogoutURL: string): string {
  const u = new URL(`${host}/idshub/logout`);
  u.searchParams.set("redirect_uri", postLogoutURL);
  return u.toString();
}

/** Fetch and reduce the userinfo response; null on any failure (Better Auth then refuses). */
export async function fetchUaePassIdentity(
  userInfoUrl: string,
  accessToken: string | undefined,
  crypto: IdnCrypto,
  f: FetchLike,
): Promise<UaePassIdentity | null> {
  if (!accessToken) return null;
  let res: Response;
  try {
    res = await f(userInfoUrl, {
      method: "GET",
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return null;
  }
  try {
    return readUaePassProfile(body, crypto);
  } catch {
    // The Emirates ID keys are unset here: refuse rather than keep the number in the clear.
    return null;
  }
}

/** The provider config, or undefined when either credential is unset (the provider is off). */
export function uaePassOAuth(
  creds: { clientId?: string; clientSecret?: string },
  opts: UaePassOAuthOptions,
): GenericOAuthConfig | undefined {
  if (!creds.clientId || !creds.clientSecret) return undefined;
  const host = opts.hostOverride ?? uaePassHost(opts.production);
  const base = `${host}/idshub`;
  const userInfoUrl = `${base}/userinfo`;
  const f: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  return {
    providerId: UAE_PASS_PROVIDER_ID,
    name: "UAE PASS",
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
    authorizationUrl: `${base}/authorize`,
    tokenUrl: `${base}/token`,
    userInfoUrl,
    // UAE PASS logout takes `redirect_uri`; Better Auth's sign-out returns this URL (and sets
    // Location) for any user with a UAE PASS link. No id_token is kept, so none is sent.
    endSessionEndpoint: uaePassLogoutURL(host, opts.postLogoutURL),
    // Exactly the URI registered with UAE PASS: the same value in the authorize and token calls.
    redirectURI: uaePassRedirectURI(opts.authBaseURL),
    authentication: "basic",
    scopes: [UAE_PASS_SCOPE],
    // No `ui_locales`: the UAE PASS page follows the browser and has its own EN / AR switch.
    authorizationUrlParams: { acr_values: UAE_PASS_WEB_ACR },
    // UAE PASS's authorization-code flow has no PKCE; `state` (Better Auth) binds the callback.
    pkce: false,
    // A UAE PASS sign-in never creates an account unless the sign-up flow asks (`requestSignUp`).
    disableImplicitSignUp: true,
    // The account's own name / email stay the user's; the verified ones live in uae_pass_identities.
    overrideUserInfo: false,
    // The account key is the UAE PASS uuid (UAE PASS's stable subject), never the email.
    accountSubject: ({ profile }) => {
      const s = (profile as { uuid?: unknown; sub?: unknown }).uuid ?? profile.sub;
      if (typeof s !== "string" || !s) throw new Error("UAE PASS profile without a subject");
      return s;
    },
    getUserInfo: async (tokens) => {
      const identity = await fetchUaePassIdentity(userInfoUrl, tokens.accessToken, opts.crypto, f);
      if (!identity) return null;
      holdPendingIdentity(identity);
      await opts.onProfile?.(levelProfileOf(identity));
      return publicProfileOf(identity);
    },
    mapProfileToUser: (profile) => mapUaePassProfile(profile),
  };
}
