import {
  AUTHORITY_METHODS,
  cleanHostname,
  defaultSignInPolicy,
  type SignInContextAnswer,
  type SignInMethod as RealmMethod,
} from "@academorix/domain";
import type { SignInMethod, SocialProvider } from "@academorix/identity";

import { isCustomHost } from "../worker/custom-host";
import { authHost, consoleHost } from "../worker/hosts";
import { OAUTH_AUTHORIZE_NEXT } from "./oauth-authorize";
import { isWorkspaceSlug } from "./workspace-host.function";

/*
 * Sign-in by realm on the console's auth pages (ADR 0056, cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md,
 * ui.md 5e "Sign-in by realm"). Pure, so every rule is tested without a browser.
 *
 *   1. Which host the page is for (`realmHostOf`): the page's own host when it is an academy's or
 *      an organization's `<slug>.<apex>` or a custom domain; on the sign-in host, the address a
 *      realm host's hand-off asked to return to (`/custom-host?return=…`, also inside `next`),
 *      else the academy the host was opened for (`?workspace=`, set by the Worker). Never what the
 *      visitor types, and never more than a hint: the session decides the tenant after a
 *      membership check (ADR 0014), and the server checks every realm host again.
 *   2. What the page draws (`realmView`): the public sign-in context for that host, with the
 *      academy's bootstrap branding (spec 044 2.6) filling what the context leaves empty. An
 *      unknown host is one plain state, the same for a host that never existed, a paused academy
 *      and a removed one. A realm host whose context could not be read offers no way in at all
 *      ("try again"): it may be an authority, whose officials never see a password.
 *   3. Which ways in it offers (`realmWays`): an authority's officials never get a password, a
 *      social sign-in or an email link, whatever a context says (owner, 16 Nov: single sign-on,
 *      else a passkey); academies and organizations follow their allowed methods.
 *   4. Where a finished sign-in may go (`safeReturnOrigin`, `afterSsoTarget`): this console, an
 *      academy's or organization's `<slug>.<apex>`, or a host the server answered `found` for;
 *      never anywhere else (no open redirect).
 */

/* ----------------------------------------------------------------------------- the host */

export interface RealmHostInput {
  /** `location.host` of the page. */
  host: string;
  /** `location.pathname`. */
  pathname: string;
  /** `location.search`. */
  search: string;
  /** The apex workspaces live under (`CONSOLE_APEX`); "" = none in this environment. */
  apex: string;
}

/**
 * A realm host's hand-off request, exactly as its Worker builds it (worker/custom-host.ts; the same
 * shape `safeNext` accepts as `CUSTOM_HOST_NEXT` in lib/safe-next.ts).
 */
const HANDOFF =
  /^\/custom-host\?return=[a-z0-9.-]+&state=[\w-]{16,128}&code_challenge=[\w.~-]{43,128}$/;

/**
 * A destination a note may carry: a plain console path, a realm host's hand-off, or an outside
 * assistant's OAuth request on this sign-in host (ACA-2715: an academy that signs its people in
 * through its identity provider sends the consent there and back); else `/`.
 */
function plainNext(path: string): string {
  return (/^(\/[\w-]+)*\/?$/.test(path) && !path.startsWith("//") && path !== "/sign-in") ||
    HANDOFF.test(path) ||
    OAUTH_AUTHORIZE_NEXT.test(path)
    ? path
    : "/";
}

/** The `return` host of a realm host's hand-off request, when `path` is one. */
function handoffReturn(path: string | null): string | null {
  if (!path || !HANDOFF.test(path)) return null;
  return cleanHostname(new URLSearchParams(path.slice("/custom-host".length)).get("return"));
}

/** Our own hosts: never a realm (the platform's sign-in). */
function ownHost(host: string, apex: string): boolean {
  return !!apex && (host === apex || host === authHost(apex) || host === consoleHost(apex));
}

/** The host this auth page is for, or null for the platform's own sign-in. */
export function realmHostOf(i: RealmHostInput): string | null {
  const page = cleanHostname(i.host);
  if (!page) return null;
  const apex = i.apex.toLowerCase();
  // 1. The realm's own host: `<slug>.<apex>` (one label, never a reserved word) or a custom domain.
  if (apex && page.endsWith(`.${apex}`)) {
    const label = page.slice(0, -(apex.length + 1));
    if (!label.includes(".") && isWorkspaceSlug(label)) return page;
  } else if (isCustomHost(page)) return page;
  // 2. A realm host's hand-off: `/custom-host?return=…` itself, or the sign-in it led to.
  const q = new URLSearchParams(i.search);
  const back =
    i.pathname === "/custom-host"
      ? handoffReturn(`/custom-host${i.search}`)
      : handoffReturn(q.get("next"));
  if (back && !ownHost(back, apex)) return back;
  // 3. The academy (or organization) the sign-in host was opened for.
  const w = q.get("workspace")?.trim().toLowerCase();
  return apex && w && isWorkspaceSlug(w) ? `${w}.${apex}` : null;
}

/* ----------------------------------------------------------------------------- the view */

export type RealmShownKind = "academy" | "organization" | "authority";

export interface RealmBrand {
  /** Public https logos per background; either may be null. */
  logo: { light: string | null; dark: string | null };
  /** `#rrggbb`, an accent only (never under text), or null. */
  accent: string | null;
}

/** The academy branding the bootstrap payload gives a workspace hint (`useAuthAcademy`). */
export interface FallbackAcademy {
  /** The academy's public slug: its branding stands in only for its own `<slug>.<apex>`. */
  slug: string;
  name: string;
  logo: { light: string | null; dark: string | null };
  brandColor: string | null;
}

export type RealmView =
  /** No realm host: Academorix's own sign-in, as today. */
  | { status: "platform" }
  /** The context is on its way and nothing else brands the page yet. */
  | { status: "pending"; host: string }
  /**
   * The context could not be read (offline, rate-limited, a server error): no way in is offered,
   * only "try again". Never the platform's page: the host may be an authority's.
   */
  | { status: "unavailable"; host: string }
  /** The host is nobody's (or paused, or removed): one plain page, nothing disclosed. */
  | { status: "unknown"; host: string }
  | {
      status: "found";
      /** The realm host (null for a bootstrap-only academy: no host map in this environment). */
      host: string | null;
      /** The server answered `found` for `host` (false: the academy's bootstrap stands in). */
      checked: boolean;
      kind: RealmShownKind;
      name: string;
      shortName: string | null;
      brand: RealmBrand;
      heading: string | null;
      welcome: string | null;
      methods: { allowed: readonly RealmMethod[]; required: readonly RealmMethod[] | null };
      sso: readonly { key: string; label: string; protocol: "saml" | "oidc" }[];
      /** Email-first home-realm discovery runs after the email. */
      discovery: boolean;
      legal: { privacyUrl: string | null; termsUrl: string | null };
      /** An organization's live academies (board AuthRealmSignIn B); empty for any other realm. */
      academies: readonly RealmAcademy[];
    };

/** One academy on an organization's panel: name, country (ISO alpha-2) and logo, presentation only. */
export interface RealmAcademy {
  name: string;
  country: string | null;
  logo: string | null;
}

const HEX = /^#[0-9a-f]{6}$/i;
const https = (v: string | null | undefined): string | null =>
  typeof v === "string" && v.startsWith("https://") ? v : null;
const hex = (v: string | null | undefined): string | null =>
  typeof v === "string" && HEX.test(v) ? v : null;

const ACADEMY_METHODS = defaultSignInPolicy("academy").methods;

/** An academy drawn from the bootstrap payload alone (no context for its host). */
function fromAcademy(a: FallbackAcademy, host: string | null): RealmView {
  return {
    status: "found",
    host,
    checked: false,
    kind: "academy",
    name: a.name,
    shortName: null,
    brand: {
      logo: { light: https(a.logo.light), dark: https(a.logo.dark) },
      accent: hex(a.brandColor),
    },
    heading: null,
    welcome: null,
    methods: { allowed: ACADEMY_METHODS.allowed, required: null },
    sso: [],
    discovery: false,
    legal: { privacyUrl: null, termsUrl: null },
    academies: [],
  };
}

/**
 * The page's realm. The context wins where it says something; for an academy the bootstrap's
 * branding fills a missing logo or colour. While the context loads, the bootstrap's academy
 * brands the page only on that academy's own `<slug>.<apex>` (any other host may be an
 * authority's); anything else waits. A context that could not be read (offline, rate-limited, a
 * server error) is "try again" with no way in, never the platform's page with every way.
 */
export function realmView(input: {
  host: string | null;
  answer: SignInContextAnswer | undefined;
  failed: boolean;
  academy: FallbackAcademy | null;
  /** The apex workspaces live under (`CONSOLE_APEX`); "" = none in this environment. */
  apex: string;
}): RealmView {
  const { host, answer, academy } = input;
  if (!host) return academy ? fromAcademy(academy, null) : { status: "platform" };
  if (!answer) {
    if (input.failed) return { status: "unavailable", host };
    const own = academy && input.apex ? `${academy.slug}.${input.apex.toLowerCase()}` : null;
    return academy && own === host ? fromAcademy(academy, host) : { status: "pending", host };
  }
  if (answer.outcome === "unknown_host") return { status: "unknown", host };
  const kind = answer.realm.kind;
  if (kind !== "academy" && kind !== "organization" && kind !== "authority")
    return { status: "platform" };
  const fill = kind === "academy" ? academy : null;
  return {
    status: "found",
    host: answer.host,
    checked: true,
    kind,
    name: answer.realm.name,
    shortName: answer.realm.shortName,
    brand: {
      logo: {
        light: https(answer.brand.logoUrl) ?? https(fill?.logo.light),
        dark: https(answer.brand.logoDarkUrl) ?? https(fill?.logo.dark),
      },
      accent: hex(answer.brand.accent) ?? hex(fill?.brandColor),
    },
    heading: answer.copy.heading,
    welcome: answer.copy.welcome,
    methods: { allowed: answer.methods.allowed, required: answer.methods.required },
    sso: answer.methods.sso,
    discovery: answer.discovery,
    legal: answer.legal,
    academies:
      kind === "organization"
        ? (answer.academies ?? []).map((a) => ({
            name: a.name,
            country: a.country,
            logo: https(a.logoUrl),
          }))
        : [],
  };
}

/* ----------------------------------------------------------------------------- the ways in */

export interface RealmWays {
  /** The page signs in through the console session (`me`, academies). False for officials. */
  console: boolean;
  password: boolean;
  /** "Email me a link and a code". */
  emailLink: boolean;
  passkey: boolean;
  /** Social providers the realm allows (the server still says which are configured). */
  providers: readonly SocialProvider[];
  /** The realm's single sign-on buttons. */
  sso: readonly { key: string; label: string; protocol: "saml" | "oidc" }[];
  /** Single sign-on is the only way in. */
  ssoOnly: boolean;
}

/** A realm still loading, unreadable or unknown: nothing is drawn, so nothing is offered. */
const NO_WAY: RealmWays = {
  console: false,
  password: false,
  emailLink: false,
  passkey: false,
  providers: [],
  sso: [],
  ssoOnly: false,
};

const EVERY_WAY: RealmWays = {
  console: true,
  password: true,
  emailLink: true,
  passkey: true,
  providers: ["google", "apple", "uaepass"],
  sso: [],
  ssoOnly: false,
};

const PROVIDER_OF: Partial<Record<RealmMethod, SocialProvider>> = {
  google: "google",
  apple: "apple",
  uae_pass: "uaepass",
};

/** What the page offers on this realm: every way only on the platform's own sign-in. */
export function realmWays(view: RealmView): RealmWays {
  if (view.status === "platform") return EVERY_WAY;
  if (view.status !== "found") return NO_WAY;
  const { allowed, required } = view.methods;
  const ssoOnly =
    !!required && required.length > 0 && required.every((m) => m === "sso") && view.sso.length > 0;
  if (view.kind === "authority") {
    // Officials never use passwords (owner, 16 Nov): single sign-on, else a passkey. An email
    // link or code only enrols or recovers a passkey, never a way in; no policy turns one on.
    const ok = allowed.filter((m) => AUTHORITY_METHODS.includes(m));
    return {
      console: false,
      password: false,
      emailLink: false,
      passkey: ok.includes("passkey") && !ssoOnly,
      providers: [],
      sso: ok.includes("sso") ? view.sso : [],
      ssoOnly,
    };
  }
  // An organization that requires its single sign-on keeps the passkey on its page: its owners'
  // one break-glass way in (CTO ruling, 28 Nov 2026). The server refuses it to everyone else
  // (identity org-sso-sign-in.ts), so offering it discloses nothing.
  const breakGlass = view.kind === "organization" && ssoOnly;
  return {
    console: true,
    password: !ssoOnly && allowed.includes("password"),
    emailLink: !ssoOnly && (allowed.includes("email_link") || allowed.includes("email_code")),
    passkey: (!ssoOnly || breakGlass) && allowed.includes("passkey"),
    providers: ssoOnly
      ? []
      : allowed.flatMap((m) => {
          const p = PROVIDER_OF[m];
          return p ? [p] : [];
        }),
    sso: allowed.includes("sso") ? view.sso : [],
    ssoOnly,
  };
}

/**
 * The words for a sign-in the server refused because the account's organization signs in only
 * through its single sign-on (identity `ORGANIZATION_SSO_REQUIRED`): its name and its sign-in's
 * label when the answer carried them, the plainest sentence when it didn't.
 */
export function orgSsoRefusal(realm: {
  name: string;
  sso: string | null;
}):
  | { key: "auth.realm.orgSso.refused"; values: { name: string; label: string } }
  | { key: "auth.realm.orgSso.refusedNoLabel"; values: { name: string } }
  | { key: "auth.realm.orgSso.refusedNoName"; values: Record<string, never> } {
  const name = realm.name.trim();
  const label = realm.sso?.trim() ?? "";
  if (!name) return { key: "auth.realm.orgSso.refusedNoName", values: {} };
  if (!label) return { key: "auth.realm.orgSso.refusedNoLabel", values: { name } };
  return { key: "auth.realm.orgSso.refused", values: { name, label } };
}

/**
 * The refusal's words when a guest of an organization that requires single sign-on holds an owner
 * or admin role there (identity `ORGANIZATION_GUEST_ROLE_REFUSED`, option A).
 */
export function orgGuestRoleRefusal(realm: {
  name: string;
}):
  | { key: "auth.realm.orgSso.guestRole"; values: { name: string } }
  | { key: "auth.realm.orgSso.guestRoleNoName"; values: Record<string, never> } {
  const name = realm.name.trim();
  return name
    ? { key: "auth.realm.orgSso.guestRole", values: { name } }
    : { key: "auth.realm.orgSso.guestRoleNoName", values: {} };
}

/** The lookup's methods and providers, narrowed to what the realm allows. */
export function narrowLookup(
  ways: RealmWays,
  found: { methods: readonly SignInMethod[]; providers: readonly SocialProvider[] },
): { methods: SignInMethod[]; providers: SocialProvider[] } {
  return {
    methods: found.methods.filter(
      (m) =>
        (m !== "password" || ways.password) &&
        (m !== "magic_link" || ways.emailLink) &&
        (m !== "passkey" || ways.passkey) &&
        (m !== "social" || ways.providers.length > 0),
    ),
    providers: found.providers.filter((p) => ways.providers.includes(p)),
  };
}

/* ----------------------------------------------------------------------------- the way back */

/**
 * The origin a finished sign-in may continue on, or null (stay here): this console, an academy's
 * or organization's `<slug>.<apex>` (one label, never a reserved word), or a host the server
 * answered `found` for (`verified`: a verified custom domain or realm host). Anything else, a
 * port, a path or a scheme in the host, is refused.
 */
export function safeReturnOrigin(
  host: string | null | undefined,
  o: { apex: string; verified: readonly (string | null | undefined)[] },
): string | null {
  if (typeof host !== "string" || /[/:@\\?#]/.test(host)) return null;
  const h = cleanHostname(host);
  if (!h) return null;
  const apex = o.apex.toLowerCase();
  if (apex) {
    if (h === consoleHost(apex)) return `https://${h}`;
    if (h.endsWith(`.${apex}`)) {
      const label = h.slice(0, -(apex.length + 1));
      return !label.includes(".") && isWorkspaceSlug(label) ? `https://${h}` : null;
    }
  }
  const verified = o.verified.map((v) => cleanHostname(v)).filter(Boolean);
  return isCustomHost(h) && verified.includes(h) ? `https://${h}` : null;
}

/* ------------------------------------------------------------------------- single sign-on */

/** Why a single sign-on did not end in a session (the provider callback's words, plus ours). */
export const SSO_FAILURES = [
  "no_account",
  "no_role",
  "not_allowed",
  "email_not_on_domain",
  "no_group_gives_a_role",
  "sso_refused",
  "sso_failed",
  "expired",
  "signed_in_as_other",
] as const;
export type SsoFailure = (typeof SSO_FAILURES)[number];

const isSsoFailure = (v: string): v is SsoFailure => SSO_FAILURES.some((f) => f === v);

export type SsoAnswer =
  | { kind: "code"; code: string }
  | { kind: "failed"; reason: SsoFailure; reference: string | null }
  | { kind: "test"; passed: boolean }
  | { kind: "none" };

/**
 * What the provider callback left in `/sso/complete`'s fragment (identity `completePage`): a
 * one-time hand-off code, a failure with its reference, or an administrator's test result. An
 * unknown failure word reads as `sso_failed`; a reference is shown only in its own shape.
 */
export function readSsoAnswer(hash: string): SsoAnswer {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const code = p.get("code");
  if (code && /^[\w-]{8,256}$/.test(code)) return { kind: "code", code };
  const test = p.get("test");
  if (test === "passed" || test === "failed") return { kind: "test", passed: test === "passed" };
  const error = p.get("error");
  if (error !== null) {
    const ref = p.get("ref");
    return {
      kind: "failed",
      reason: isSsoFailure(error) ? error : "sso_failed",
      reference: ref && /^[a-z0-9]{1,16}$/i.test(ref) ? `SSO-${ref.toUpperCase()}` : null,
    };
  }
  return { kind: "none" };
}

/**
 * What the sign-in page keeps (this tab only) while the person is at their provider: the realm
 * host, where to continue and the sign-in address to try again from. Read back on
 * `/sso/complete`; anything malformed is dropped.
 */
export interface SsoNote {
  host: string;
  next: string;
  back: string;
}

/** Where the note lives: this tab's sessionStorage, read once on `/sso/complete`. */
export const SSO_NOTE_KEY = "academorix.sso.note";

export function encodeSsoNote(note: SsoNote): string {
  return JSON.stringify(note);
}

export function decodeSsoNote(raw: string | null | undefined): SsoNote | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  const n = new Map<string, unknown>(typeof v === "object" && v ? Object.entries(v) : []);
  const field = (k: keyof SsoNote): string | null => {
    const f = n.get(k);
    return typeof f === "string" ? f : null;
  };
  const rawHost = field("host");
  const host = rawHost === null ? null : cleanHostname(rawHost);
  const rawNext = field("next");
  const next = rawNext === null ? "/" : plainNext(rawNext);
  const rawBack = field("back");
  const back =
    rawBack !== null && /^\/sign-in(?:\?[\w%=&.~+-]*)?$/.test(rawBack) ? rawBack : "/sign-in";
  return host ? { host, next, back } : null;
}

/**
 * Where the browser goes once the hand-off code became a session on the sign-in host: a realm
 * host's own hand-off finishes here first (`/custom-host?…`, which mints that host's code);
 * otherwise the address the sign-in started from when it is a safe one, else this origin.
 */
export function afterSsoTarget(input: {
  returnHost: string | null;
  note: SsoNote | null;
  apex: string;
}): string {
  const next = input.note?.next ?? "/";
  // The hand-off and the OAuth consent both live on this sign-in host: never another origin.
  if (next.startsWith("/custom-host?") || OAUTH_AUTHORIZE_NEXT.test(next)) return next;
  const origin = safeReturnOrigin(input.returnHost ?? input.note?.host, {
    apex: input.apex,
    verified: [input.note?.host],
  });
  return origin ? `${origin}${next}` : next;
}

/** The help centre beside the auth pages, or null without a host map. */
export const helpCentreUrl = (apex: string): string | null =>
  apex ? `https://help.${apex}` : null;
