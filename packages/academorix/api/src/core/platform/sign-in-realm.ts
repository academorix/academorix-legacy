import {
  isSignInMethod,
  REALM_KINDS,
  REALM_SURFACES,
  type RealmKind,
  type RealmSurface,
  type SignInContext,
  type SignInContextAnswer,
  type SignInMethod,
} from "@academorix/domain";

/*
 * Sign-in by realm on the auth pages (ADR 0056, cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md).
 *
 * The HOST decides the realm, never what the visitor types: the sign-in page asks what a host
 * stands for (`signInContext`), before anyone is signed in, and draws its brand and its ways in
 * from the answer. After the email, an organization's or an authority's page asks whether that
 * address signs in through the realm's own identity provider (`discoverSignIn`). Both are public
 * and rate-limited, and both answer the same shape whatever exists: an unknown, paused or removed
 * host is `unknown_host`, and an address with no single sign-on here is `methods`.
 */

/** What discovery answers after the email: the realm's other ways in, or its single sign-on. */
export type SignInDiscovery =
  | { next: "methods" }
  | {
      next: "sso";
      /** The connection's label ("Microsoft Entra ID"), never an issuer, client id or URL. */
      label: string;
      protocol: "saml" | "oidc";
      /** Single sign-on is the only way in for this address (the realm requires it). */
      required: boolean;
      /** The provider round trip, starting at the API (`GET /public/sso/start`). */
      startUrl: string;
    };

/** The kind of a place a person holds: each opens on its own address (AuthRealmStates E). */
export type MyRealmKind = "academy" | "organization" | "authority";

/**
 * One place the signed-in person holds (`GET /me/realms`): only their own, never anyone else's.
 * An authority place carries its public facts only (no reach, office or record).
 */
export interface MyRealm {
  kind: MyRealmKind;
  /** `ten_…`, `acc_…` or `aut_…`. */
  id: string;
  name: string;
  /** An authority's name in its languages; null for the others. */
  names: Readonly<Record<string, string>> | null;
  /**
   * The person's role there as a key the console words: an academy persona (`coach`, `staff`,
   * `family`, `athlete`, `member`), an organization role (`owner`, `admin`, `viewer`) or an
   * official's role (`inspector` …).
   */
  role: string;
  /** The address it opens on, or null when it has none yet. */
  host: string | null;
  /** A public https logo, or null. */
  logoUrl: string | null;
}

export interface SignInRealmApi {
  /**
   * `GET /me/realms` (signed in, no academy needed): the caller's own academies, organizations
   * and authority places, academies first, each with the address it opens on (board AuthRealmStates
   * E, "Choose where to go").
   */
  myRealms(): Promise<readonly MyRealm[]>;
  /**
   * `GET /public/sign-in/context?host=` (public, rate-limited): what a host stands for. `found`
   * carries the realm (kind, name), its published brand, copy, languages, methods and the single
   * sign-on buttons (a label and a protocol); everything else is `unknown_host`.
   */
  signInContext(host: string): Promise<SignInContextAnswer>;
  /**
   * `POST /public/sign-in/discover` (public, rate-limited): email-first home-realm discovery for
   * `host`. `sso` when the address's domain signs in through the realm's provider; otherwise
   * `methods`, which never says whether an account exists.
   */
  discoverSignIn(input: { host: string; email: string }): Promise<SignInDiscovery>;
}

/** The context's wire shape (tenancy `SignInContextWire`): one object, nulls for `unknown_host`. */
export interface SignInContextWireLike {
  outcome: string;
  realm: { kind: string; name: string; shortName: string | null; surface: string | null } | null;
  brand: { accent: string | null; logoUrl: string | null; logoDarkUrl: string | null } | null;
  copy: { heading: string | null; welcome: string | null } | null;
  languages: readonly string[] | null;
  defaultLocale: string | null;
  methods: {
    allowed: readonly string[];
    required: readonly string[] | null;
    sso: readonly { key: string; label: string; protocol: string }[];
  } | null;
  discovery: boolean;
  legal: { privacyUrl: string | null; termsUrl: string | null } | null;
  environment: string | null;
  host: string | null;
  /** An organization's live academies; older servers send none. */
  academies?: readonly { name: string; country: string | null; logoUrl: string | null }[] | null;
}

const UNKNOWN: SignInContextAnswer = { outcome: "unknown_host" };

const isKind = (v: unknown): v is RealmKind => REALM_KINDS.some((k) => k === v);
const isSurface = (v: unknown): v is RealmSurface => REALM_SURFACES.some((k) => k === v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const methodsOf = (list: readonly string[] | null | undefined): SignInMethod[] =>
  (list ?? []).filter(isSignInMethod);
const ENVIRONMENTS = ["beta", "staging", "production"] as const;
const isEnvironment = (v: unknown): v is NonNullable<SignInContext["environment"]> =>
  ENVIRONMENTS.some((e) => e === v);

/**
 * A provider round trip's first hop: https, or plain http only to this machine (local
 * development's API); never a relative, protocol-relative or script address.
 */
const COUNTRY = /^[A-Z]{2}$/;
const httpsUrl = (v: unknown): string | null =>
  typeof v === "string" && v.startsWith("https://") ? v : null;

const START_URL = /^(?:https:\/\/|http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/)/;
/**
 * The wire answer in the contract's words. Anything that is not a well-formed `found` (an unknown
 * kind, no realm, no host) reads as `unknown_host`: the page then says nothing about what exists.
 * Unknown method words and protocols are dropped, never guessed.
 */
export function signInContextFromWire(w: SignInContextWireLike): SignInContextAnswer {
  const host = text(w.host);
  if (w.outcome !== "found" || !w.realm || !isKind(w.realm.kind) || !host) return UNKNOWN;
  const allowed = methodsOf(w.methods?.allowed);
  const required = w.methods?.required ? methodsOf(w.methods.required) : null;
  const context: SignInContext = {
    outcome: "found",
    realm: {
      kind: w.realm.kind,
      name: w.realm.name,
      shortName: text(w.realm.shortName),
      surface: isSurface(w.realm.surface) ? w.realm.surface : null,
    },
    brand: {
      accent: text(w.brand?.accent),
      logoUrl: text(w.brand?.logoUrl),
      logoDarkUrl: text(w.brand?.logoDarkUrl),
    },
    copy: { heading: text(w.copy?.heading), welcome: text(w.copy?.welcome) },
    languages: [...(w.languages ?? [])],
    defaultLocale: text(w.defaultLocale),
    methods: {
      allowed,
      required: required && required.length ? required : null,
      sso: (w.methods?.sso ?? []).flatMap((s) =>
        (s.protocol === "saml" || s.protocol === "oidc") && text(s.key) && text(s.label)
          ? [{ key: s.key, label: s.label, protocol: s.protocol }]
          : [],
      ),
    },
    discovery: w.discovery === true,
    legal: { privacyUrl: text(w.legal?.privacyUrl), termsUrl: text(w.legal?.termsUrl) },
    environment: isEnvironment(w.environment) ? w.environment : null,
    host,
    // An organization's academies: a name each, a two-letter country and an https logo or nothing.
    academies:
      w.realm.kind === "organization"
        ? (w.academies ?? []).slice(0, 12).flatMap((a) => {
            const name = text(a.name);
            return name
              ? [
                  {
                    name,
                    country: a.country && COUNTRY.test(a.country) ? a.country : null,
                    logoUrl: httpsUrl(a.logoUrl),
                  },
                ]
              : [];
          })
        : [],
  };
  return context;
}

/** The discovery wire (identity `DiscoverWire`). */
export interface SignInDiscoveryWireLike {
  next: string;
  sso: { label: string; protocol: string; required: boolean } | null;
  startUrl: string | null;
}

/**
 * `sso` only with a label, a known protocol and an https start address (plain http only to this
 * machine, for local development); anything else is `methods`.
 */
export function signInDiscoveryFromWire(w: SignInDiscoveryWireLike): SignInDiscovery {
  const s = w.sso;
  if (
    w.next !== "sso" ||
    !s ||
    !text(s.label) ||
    (s.protocol !== "saml" && s.protocol !== "oidc") ||
    !w.startUrl ||
    !START_URL.test(w.startUrl)
  )
    return { next: "methods" };
  return {
    next: "sso",
    label: s.label,
    protocol: s.protocol,
    required: s.required === true,
    startUrl: w.startUrl,
  };
}
