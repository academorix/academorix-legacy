/*
 * Sign-in by realm (cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md).
 *
 * The HOST a person came from decides which realm they sign in to (platform, academy,
 * organization, authority, ops), and from it the sign-in page, the methods and the policy. Never
 * anything the visitor types. This file holds the pure parts: host classification, the method
 * words, the sign-in policy shape with its defaults, floors and validator. Services own storage.
 */

export type RealmKind = "platform" | "academy" | "organization" | "authority" | "ops";
export const REALM_KINDS: readonly RealmKind[] = [
  "platform",
  "academy",
  "organization",
  "authority",
  "ops",
];

/** Realms that keep a sign-in profile of their own outside the settings service. */
export type ProfiledRealmKind = "organization" | "authority";
export const PROFILED_REALM_KINDS: readonly ProfiledRealmKind[] = ["organization", "authority"];

/** Which of an authority's addresses a host is (the Oversight contract's `HostSurface`). */
export type RealmSurface = "console" | "officials" | "register" | "portal";
export const REALM_SURFACES: readonly RealmSurface[] = [
  "console",
  "officials",
  "register",
  "portal",
];

/** Every way into a session. `sso` means the realm's own SAML or OIDC connection. */
export type SignInMethod =
  | "email_link"
  | "email_code"
  | "password"
  | "passkey"
  | "google"
  | "apple"
  | "uae_pass"
  | "sso";
export const SIGN_IN_METHODS: readonly SignInMethod[] = [
  "email_link",
  "email_code",
  "password",
  "passkey",
  "google",
  "apple",
  "uae_pass",
  "sso",
];

export const isSignInMethod = (v: unknown): v is SignInMethod =>
  typeof v === "string" && (SIGN_IN_METHODS as readonly string[]).includes(v);

/* ------------------------------------------------------------------------------- hosts */

/** The environment's host map (ADR 0014 §1), from the service's EnvConfig. */
export interface HostMap {
  /** The apex `<slug>.` hosts live under (`academorix.com`); "" = slug hosts are not offered. */
  apex: string;
  /** Hosts of the platform realm (`console.`, `auth.`, and the retired `app.` that 301s to `console.`). */
  platformHosts: readonly string[];
  /** The Ops host (`ops.`); "" = none. */
  opsHost: string;
}

/** A hostname as a browser sends it: lower case, no port, no trailing dot; null when not one. */
export function cleanHostname(input: string | null | undefined): string | null {
  if (typeof input !== "string") return null;
  const h = input
    .trim()
    .toLowerCase()
    .replace(/:\d{1,5}$/, "")
    .replace(/\.$/, "");
  if (h === "localhost") return h;
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h) ? h : null;
}

/** The host part of an origin or URL (`https://console.academorix.com` → `console.academorix.com`). */
export function hostOfUrl(url: string): string | null {
  try {
    return cleanHostname(new URL(url).host);
  } catch {
    return null;
  }
}

/**
 * What a host is before any database read:
 * - `platform` / `ops`: one of the environment's own hosts;
 * - `slug`: one label under the apex (`kouta.academorix.com` → `kouta`), an academy or an
 *   organization; the registry decides which;
 * - `custom`: anything else that is a hostname, a registered custom host or nothing;
 * - null: not a hostname.
 */
export type HostClass =
  | { kind: "platform"; host: string }
  | { kind: "ops"; host: string }
  | { kind: "slug"; host: string; slug: string }
  | { kind: "custom"; host: string };

export function classifyHost(input: string | null | undefined, map: HostMap): HostClass | null {
  const host = cleanHostname(input);
  if (!host) return null;
  if (map.platformHosts.includes(host)) return { kind: "platform", host };
  if (map.opsHost && host === map.opsHost) return { kind: "ops", host };
  const apex = map.apex.toLowerCase();
  if (apex && host.endsWith(`.${apex}`)) {
    const label = host.slice(0, -(apex.length + 1));
    // One level only (ADR 0014 §2): `a.b.academorix.com` is nobody's.
    if (label && !label.includes(".")) return { kind: "slug", host, slug: label };
  }
  if (apex && host === apex) return null; // the landing, never a sign-in realm
  return { kind: "custom", host };
}

/* ------------------------------------------------------------------------------ policy */

export type SecondFactorRule = "off" | "staff" | "everyone";

export interface SignInPolicy {
  methods: {
    /** Methods offered on this realm's hosts. */
    allowed: SignInMethod[];
    /**
     * When set, a session for this realm must have been made with one of these (for example
     * `["sso"]`); null = any allowed method. Always a subset of `allowed`.
     */
    required: SignInMethod[] | null;
  };
  secondFactor: SecondFactorRule;
  session: { idleMinutes: number; absoluteHours: number };
  stepUp: { minutes: number; forRecords: boolean };
  invitations: {
    /** Invitations go only to these email domains; null = any. */
    emailDomains: string[] | null;
    expiresDays: number;
    whoMayInvite: "admins" | "managers";
  };
  sso: {
    /** Verified domains of this realm's connection must sign in through it. */
    required: boolean;
    /** Make an account at the first single sign-on (just in time). */
    jit: boolean;
  };
}

/** Floors and ceilings every realm's values are clamped to (stricter-only above the floor). */
export const SIGN_IN_POLICY_LIMITS = {
  idleMinutes: { min: 5, max: 7 * 24 * 60 },
  absoluteHours: { min: 1, max: 30 * 24 },
  stepUpMinutes: { min: 1, max: 60 },
  invitationDays: { min: 1, max: 30 },
  emailDomains: 50,
} as const;

const ALL_BUT_SSO: SignInMethod[] = SIGN_IN_METHODS.filter((m) => m !== "sso");

/**
 * The only ways into an authority's hosts (owner, 16 Nov 2026, replacing "passwords too"): single
 * sign-on where the authority connected it (then required), otherwise a passkey. An email link or
 * code serves only to enrol or recover a passkey on the auth host, never as a way in here; no
 * password, no social sign-in, and no policy can switch one on.
 */
export const AUTHORITY_METHODS: readonly SignInMethod[] = ["passkey", "sso"];

/** Defaults per realm kind. */
export function defaultSignInPolicy(kind: RealmKind): SignInPolicy {
  if (kind === "authority")
    return {
      methods: {
        allowed: [...AUTHORITY_METHODS],
        required: null,
      },
      secondFactor: "everyone",
      session: { idleMinutes: 30, absoluteHours: 12 },
      stepUp: { minutes: 10, forRecords: true },
      invitations: { emailDomains: null, expiresDays: 7, whoMayInvite: "admins" },
      sso: { required: false, jit: false },
    };
  if (kind === "ops")
    return {
      methods: { allowed: ["email_link", "email_code", "passkey"], required: null },
      secondFactor: "everyone",
      session: { idleMinutes: 30, absoluteHours: 12 },
      stepUp: { minutes: 10, forRecords: true },
      invitations: { emailDomains: null, expiresDays: 7, whoMayInvite: "admins" },
      sso: { required: false, jit: false },
    };
  return {
    methods: {
      allowed: kind === "organization" ? [...ALL_BUT_SSO, "sso"] : [...ALL_BUT_SSO],
      required: null,
    },
    secondFactor: "off",
    session: { idleMinutes: 7 * 24 * 60, absoluteHours: 30 * 24 },
    stepUp: { minutes: 10, forRecords: false },
    invitations: { emailDomains: null, expiresDays: 14, whoMayInvite: "managers" },
    sso: { required: false, jit: kind === "organization" },
  };
}

export interface PolicyProblem {
  field: string;
  message: string;
}

const EMAIL_DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const int = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) ? v : null;

/**
 * Check a policy a realm's administrator sends. Answers the cleaned policy, or the problems (each
 * names its field). Unknown fields are dropped; nothing is guessed.
 */
export function parseSignInPolicy(
  input: unknown,
  kind: RealmKind,
): { ok: true; policy: SignInPolicy } | { ok: false; problems: PolicyProblem[] } {
  const d = defaultSignInPolicy(kind);
  const p = (input ?? {}) as Partial<Record<keyof SignInPolicy, unknown>>;
  const problems: PolicyProblem[] = [];
  const L = SIGN_IN_POLICY_LIMITS;

  const m = (p.methods ?? d.methods) as { allowed?: unknown; required?: unknown };
  const allowed = Array.isArray(m.allowed) ? [...new Set(m.allowed)] : null;
  if (!allowed || !allowed.length || !allowed.every(isSignInMethod))
    problems.push({ field: "methods.allowed", message: "choose at least one known method" });
  else if (
    kind === "authority" &&
    !allowed.every((method) => AUTHORITY_METHODS.includes(method as SignInMethod))
  )
    problems.push({
      field: "methods.allowed",
      message: "officials sign in with single sign-on or a passkey only",
    });
  let required: SignInMethod[] | null = null;
  if (m.required !== null && m.required !== undefined) {
    const r = Array.isArray(m.required) ? [...new Set(m.required)] : null;
    if (!r || !r.length || !r.every(isSignInMethod))
      problems.push({ field: "methods.required", message: "choose known methods or none" });
    else if (allowed && !r.every((x) => allowed.includes(x)))
      problems.push({ field: "methods.required", message: "a required method must be allowed" });
    else required = r as SignInMethod[];
  }

  const sf = p.secondFactor ?? d.secondFactor;
  if (sf !== "off" && sf !== "staff" && sf !== "everyone")
    problems.push({ field: "secondFactor", message: "off, staff or everyone" });

  const s = (p.session ?? d.session) as { idleMinutes?: unknown; absoluteHours?: unknown };
  const idle = int(s.idleMinutes);
  const abs = int(s.absoluteHours);
  if (idle === null || idle < L.idleMinutes.min || idle > L.idleMinutes.max)
    problems.push({
      field: "session.idleMinutes",
      message: `between ${L.idleMinutes.min} and ${L.idleMinutes.max}`,
    });
  if (abs === null || abs < L.absoluteHours.min || abs > L.absoluteHours.max)
    problems.push({
      field: "session.absoluteHours",
      message: `between ${L.absoluteHours.min} and ${L.absoluteHours.max}`,
    });
  if (idle !== null && abs !== null && idle > abs * 60)
    problems.push({ field: "session.idleMinutes", message: "not longer than the session itself" });

  const su = (p.stepUp ?? d.stepUp) as { minutes?: unknown; forRecords?: unknown };
  const sum = int(su.minutes);
  if (sum === null || sum < L.stepUpMinutes.min || sum > L.stepUpMinutes.max)
    problems.push({
      field: "stepUp.minutes",
      message: `between ${L.stepUpMinutes.min} and ${L.stepUpMinutes.max}`,
    });
  if (typeof su.forRecords !== "boolean")
    problems.push({ field: "stepUp.forRecords", message: "yes or no" });

  const inv = (p.invitations ?? d.invitations) as {
    emailDomains?: unknown;
    expiresDays?: unknown;
    whoMayInvite?: unknown;
  };
  let domains: string[] | null = null;
  if (inv.emailDomains !== null && inv.emailDomains !== undefined) {
    const list = Array.isArray(inv.emailDomains)
      ? [
          ...new Set(
            inv.emailDomains.map((x) => (typeof x === "string" ? x.trim().toLowerCase() : "")),
          ),
        ]
      : null;
    if (
      !list ||
      !list.length ||
      list.length > L.emailDomains ||
      !list.every((x) => EMAIL_DOMAIN.test(x))
    )
      problems.push({ field: "invitations.emailDomains", message: "list of email domains" });
    else domains = list;
  }
  const days = int(inv.expiresDays);
  if (days === null || days < L.invitationDays.min || days > L.invitationDays.max)
    problems.push({
      field: "invitations.expiresDays",
      message: `between ${L.invitationDays.min} and ${L.invitationDays.max}`,
    });
  if (inv.whoMayInvite !== "admins" && inv.whoMayInvite !== "managers")
    problems.push({ field: "invitations.whoMayInvite", message: "admins or managers" });

  const sso = (p.sso ?? d.sso) as { required?: unknown; jit?: unknown };
  if (typeof sso.required !== "boolean" || typeof sso.jit !== "boolean")
    problems.push({ field: "sso", message: "yes or no" });
  if (sso.required === true && allowed && !allowed.includes("sso"))
    problems.push({ field: "sso.required", message: "allow single sign-on first" });

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    policy: {
      methods: { allowed: allowed as SignInMethod[], required },
      secondFactor: sf as SecondFactorRule,
      session: { idleMinutes: idle!, absoluteHours: abs! },
      stepUp: { minutes: sum!, forRecords: su.forRecords as boolean },
      invitations: {
        emailDomains: domains,
        expiresDays: days!,
        whoMayInvite: inv.whoMayInvite as "admins" | "managers",
      },
      sso: { required: sso.required as boolean, jit: sso.jit as boolean },
    },
  };
}

/**
 * The policy that applies on a realm's hosts: an authority with a configured single-sign-on
 * connection requires it (owner, 16 Nov 2026); everyone else's policy is as saved.
 */
export function effectiveSignInPolicy(
  kind: RealmKind,
  policy: SignInPolicy,
  ssoConfigured: boolean,
): SignInPolicy {
  if (kind !== "authority" || !ssoConfigured) return policy;
  return {
    ...policy,
    methods: { allowed: ["sso"], required: ["sso"] },
    sso: { ...policy.sso, required: true },
  };
}

/** Whether an email's domain may be invited under the policy. */
export function emailDomainAllowed(policy: SignInPolicy, email: string): boolean {
  const list = policy.invitations.emailDomains;
  if (!list) return true;
  const at = email.lastIndexOf("@");
  const domain =
    at > 0
      ? email
          .slice(at + 1)
          .trim()
          .toLowerCase()
      : "";
  return !!domain && list.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/*
 * Guests of an organization that requires single sign-on (owner decision, option A, FIG-88,
 * 28 Nov 2026; board OrgSignInPolicy "People outside elitegroup.ae"). The single sign-on rule binds
 * the identities on the organization's VERIFIED single sign-on domains. Anyone else the
 * organization added is a guest: a guest signs in with a passkey or an email code, and never holds
 * an owner or admin role there (refused when granted, and refused at sign-in if found). An
 * organization with no verified domain has no guests: the rule then binds every member, as before
 * (single sign-on, or an owner's break-glass passkey), so losing a domain never opens a way in.
 * Classified on every check from the domains verified at that moment: a domain verified or removed
 * re-classifies the next sign-in and the next grant.
 */

/** The ways in an off-domain guest has while single sign-on is required. */
export const ORG_GUEST_SIGN_IN_METHODS: readonly SignInMethod[] = ["passkey", "email_code"];

/** Organization roles a guest can never hold while single sign-on is required. */
export const ORG_GUEST_FORBIDDEN_ROLES: readonly string[] = ["owner", "admin"];

/** The domain of an address, lower case, or null when it has none. */
export function emailDomainOf(email: string | null | undefined): string | null {
  const e = (email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  const domain = at > 0 ? e.slice(at + 1).replace(/\.$/, "") : "";
  return domain || null;
}

/**
 * Whether an address is a guest's: the organization verified at least one domain and this address
 * is on none of them (exact domain match, as single sign-on itself checks). No address is never on
 * a domain, so it is a guest's too.
 */
export function isOrganizationGuest(
  email: string | null | undefined,
  verifiedDomains: readonly string[],
): boolean {
  const verified = verifiedDomains.map((d) => d.trim().toLowerCase()).filter(Boolean);
  if (verified.length === 0) return false;
  const domain = emailDomainOf(email);
  return !domain || !verified.includes(domain);
}

/** Whether an organization role may be held by a guest of an organization requiring single sign-on. */
export const guestMayHoldRole = (role: string): boolean =>
  !ORG_GUEST_FORBIDDEN_ROLES.includes(role);

/*
 * Owner lockout (CTO ruling, 28 Nov 2026; auth realm r2). A guest holding an owner or admin role is
 * refused every way in, the owner's break-glass passkey included, so turning "single sign-on
 * required" on, or changing the verified domains while it is on, must never turn an owner or admin
 * into a guest: if every owner sat on an off-domain address, nobody could sign in to fix it. The
 * change is refused while anyone would be locked out, and the refusal says who (names only to a
 * caller who may already see the members, else a count) and what to do.
 */

/** An owner or admin as the lockout check sees them (names and addresses read per check). */
export interface OrgLockoutMember {
  /** usr_… */
  userId: string;
  name: string;
  email: string | null;
  role: string;
}

/** A domain list as the rule reads it: lower case, trimmed, blanks left out. */
const domainsOf = (list: readonly string[]): string[] =>
  list.map((d) => d.trim().toLowerCase()).filter(Boolean);

/**
 * Whether a domain change (or a lapse) takes an organization that had verified domains to none
 * (auth realm r4). Single sign-on signs in only addresses on a verified domain, so while it is
 * required that change locks out every owner and admin, though nobody "becomes a guest".
 * `before` null (turning single sign-on on) is not a domain change.
 */
export function leavesNoVerifiedDomain(
  after: readonly string[],
  before: readonly string[] | null,
): boolean {
  return before !== null && domainsOf(before).length > 0 && domainsOf(after).length === 0;
}

/**
 * The owners and admins a change would lock out: a guest under the domains `after`, and not one
 * under `before` (`null`: the rule did not bind them yet, as when single sign-on is turned on).
 * A change that leaves no verified domain (`leavesNoVerifiedDomain`, auth realm r4) locks out
 * every owner and admin: single sign-on then signs nobody in, and every other way in is refused
 * to a member it binds (the owners' break-glass passkey aside).
 */
export function guestLockout(
  members: readonly OrgLockoutMember[],
  after: readonly string[],
  before: readonly string[] | null,
): OrgLockoutMember[] {
  if (leavesNoVerifiedDomain(after, before))
    return members.filter((m) => !guestMayHoldRole(m.role));
  return members.filter(
    (m) =>
      !guestMayHoldRole(m.role) &&
      isOrganizationGuest(m.email, after) &&
      (before === null || !isOrganizationGuest(m.email, before)),
  );
}

/**
 * The refusal for requiring single sign-on while the organization has no verified domain (CTO
 * ruling, 28 Nov 2026; auth realm r5), or null once it has at least one. Single sign-on signs in
 * only addresses on a verified domain, so requiring it with none would sign nobody in and bind
 * every owner and admin, locking them out. Blank entries don't count.
 */
export function ssoRequiredDomainProblem(verified: readonly string[]): string | null {
  if (domainsOf(verified).length > 0) return null;
  return "Verify at least one domain before requiring single sign-on: it signs in only addresses on a verified domain, so with none it would sign nobody in and lock out every owner and admin. Add your organization's domain, verify it, then turn it on.";
}

/** Which change the lockout check refuses. */
export type OrgLockoutChange = "require_sso" | "domains";

/**
 * The refusal for a lockout, or null when nobody would be locked out. `mayName`: the caller may
 * already see the organization's members, so the people are named; otherwise only counted.
 * `noDomainLeft`: the change leaves no verified domain (`leavesNoVerifiedDomain`), which says why.
 */
export function guestLockoutProblem(
  locked: readonly OrgLockoutMember[],
  opts: { mayName: boolean; change: OrgLockoutChange; noDomainLeft?: boolean },
): string | null {
  if (locked.length === 0) return null;
  const n = locked.length;
  const counted = n === 1 ? "1 owner or admin" : `${n} owners or admins`;
  const names = locked
    .map((m) => m.name.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  const who = opts.mayName && names.length === n ? `${counted} (${names.join(", ")})` : counted;
  if (opts.noDomainLeft)
    return `This domain change would leave no verified domain while single sign-on is required, which would lock out ${who}: single sign-on only signs in addresses on a verified domain. Verify another domain first, or stop requiring single sign-on, then try again.`;
  const what =
    opts.change === "require_sso"
      ? "Requiring single sign-on now would lock out"
      : "This domain change would lock out";
  const fix =
    opts.change === "require_sso"
      ? "Give them an address on a verified domain, or make them viewers, then turn it on."
      : "Give them an address on a domain that stays verified, or make them viewers, then try again.";
  return `${what} ${who}: their address is on none of the organization's verified domains, and a guest can't hold an owner or admin role. ${fix}`;
}

/**
 * One organization the Ops floor's "single sign-on required" would lock out (ACA-2677 item 2):
 * ids and counts only, never a name or an address (the operator sees no member).
 */
export interface SsoFloorLockout {
  /** The organization, `acc_…`. */
  accountId: string;
  /** Owners and admins (organization- or academy-level) it would lock out. */
  lockedOut: number;
  /** The organization has no verified domain, so every owner and admin is locked out. */
  noDomain: boolean;
}

/** How many organizations the floor refusal names by id before it only counts the rest. */
export const SSO_FLOOR_LOCKOUT_NAMED = 5;

/**
 * The refusal for turning the platform floor's "single sign-on required" on (Ops sets
 * `security.signIn.sso.required` at the platform scope; identity holds every organization's
 * policy to it), or null when no organization would lock out an owner or admin. The floor turns
 * single sign-on on for every organization that allows it at once, so the same owner-lockout rule
 * as an organization's own switch applies to each of them (CTO ruling, 28 Nov 2026). Organizations
 * with nobody locked out are left out.
 */
export function ssoFloorLockoutProblem(orgs: readonly SsoFloorLockout[]): string | null {
  const hit = orgs
    .filter((o) => o.lockedOut > 0)
    .sort((a, b) => a.accountId.localeCompare(b.accountId));
  if (hit.length === 0) return null;
  const people = hit.reduce((n, o) => n + o.lockedOut, 0);
  const noDomain = hit.filter((o) => o.noDomain).length;
  const counted = people === 1 ? "1 owner or admin" : `${people} owners or admins`;
  const where = hit.length === 1 ? "1 organization" : `${hit.length} organizations`;
  const named = hit.slice(0, SSO_FLOOR_LOCKOUT_NAMED).map((o) => o.accountId);
  const more = hit.length - named.length;
  const ids = more > 0 ? `${named.join(", ")} and ${more} more` : named.join(", ");
  const why =
    noDomain > 0
      ? ` (${noDomain === 1 ? "1 has" : `${noDomain} have`} no verified domain, so single sign-on would sign nobody in there)`
      : "";
  return `Requiring single sign-on for every organization would lock out ${counted} in ${where}: ${ids}${why}. Single sign-on signs in only addresses on a verified domain, and a guest can't hold an owner or admin role. Have each of them verify a domain and give its owners and admins an address on it, or leave the floor off and let each organization require it itself.`;
}

/**
 * An organization's single sign-on connection as the Ops floor reads it (ACA-2677, CTO ruling 2 Dec
 * 2026): none, one that hasn't passed a test sign-in (a draft, a failing one, or one changed since
 * its last test), or one whose last test sign-in passed.
 */
export type SsoConnectionState = "none" | "untested" | "tested";

/** Every connection state, checked against the written-out union. */
export const SSO_CONNECTION_STATES = [
  "none",
  "untested",
  "tested",
] as const satisfies readonly SsoConnectionState[];

/**
 * Whether the Ops floor's "single sign-on required" binds an organization (CTO ruling 2 Dec 2026,
 * ACA-2677 finding 1): only one whose connection passed a test sign-in. An organization with no
 * connection, or one not yet tested, keeps its own way in: the floor would otherwise refuse its
 * owners and admins every other way while single sign-on can't sign them in.
 */
export function ssoFloorBinds(connection: SsoConnectionState): boolean {
  return connection === "tested";
}

/**
 * Whether an organization's owners and admins see the "finish single sign-on setup" notice: the
 * Ops floor requires single sign-on, the organization allows it, and its connection exists but
 * hasn't passed a test sign-in, so the floor doesn't bind it yet. No connection: nothing changes
 * and no notice (the floor never asked anything of it); a tested one is bound, no notice.
 */
export function ssoFloorSetupPending(input: {
  floorRequiresSso: boolean;
  allowsSso: boolean;
  connection: SsoConnectionState;
}): boolean {
  return input.floorRequiresSso && input.allowsSso && input.connection === "untested";
}

/**
 * A privileged holder as the lockout checks count them (auth realm r3): an organization's owners
 * and admins AND the academy-level holders of a grant a guest may not hold (the academy's owner or
 * admin role, a custom role ranking at admin or holding a management permission, a management
 * permission) in each of its academies. A guest holding either is refused every way in, so both
 * count. One entry per person: the academy word is folded to the organization's (`owner` for an
 * academy owner, else `admin`), so `guestLockout` binds them like an organization's own.
 */
export function privilegedHolders(
  organization: readonly { userId: string; role: string }[],
  academy: readonly { userId: string; role: string }[],
): { userId: string; role: string }[] {
  const out = new Map<string, string>();
  for (const m of organization) if (!guestMayHoldRole(m.role)) out.set(m.userId, m.role);
  for (const h of academy) {
    const role = h.role === "owner" ? "owner" : "admin";
    const known = out.get(h.userId);
    if (!known || (known !== "owner" && role === "owner")) out.set(h.userId, role);
  }
  return [...out.entries()]
    .map(([userId, role]) => ({ userId, role }))
    .sort((a, b) => a.userId.localeCompare(b.userId));
}

/*
 * The daily DNS re-check of a verified single sign-on domain (auth realm r3; CTO default 3, pending
 * confirmation). After its failed checks a lapsed domain drops to pending, unless dropping it would
 * lock out an owner or admin (organization- or academy-level) of an organization that requires
 * single sign-on: nobody chose that change, and a guest holding those roles is refused every way
 * in, break-glass included. Then the domain stays verified with a warning (`lapsed_protected`),
 * the organization's owners and admins and Ops are told, and nothing is reclassified until a human
 * acts (re-proves the record, or moves the people off the domain, after which the next check
 * drops it). The organization's last verified domain locks out every owner and admin when it goes
 * (`leavesNoVerifiedDomain`, auth realm r4), so it is always protected while single sign-on is
 * required.
 *
 * CTO ruling (28 Nov 2026, auth realm r4): a `lapsed_protected` domain keeps ONLY the lockout
 * protection, the single sign-on requirement and its existing members' access. Everything else it
 * grants is suspended (identity sso.ts / scim.ts): no new account is made or taken over through
 * it, no one joins through it without an invitation, and (r5) single sign-on through it accepts
 * only a provider subject already linked to the connection, never an address matched by email;
 * whoever buys the lapsed domain gains nothing.
 * The owners and admins are warned daily; Ops gets a high alert once it has lasted
 * `DOMAIN_LAPSE_HIGH_ALERT_DAYS`; it is never removed automatically.
 */

/** Days a protected lapse lasts before Ops gets a high alert (CTO ruling, 28 Nov 2026). */
export const DOMAIN_LAPSE_HIGH_ALERT_DAYS = 14;

/**
 * How long a protected lapse has lasted (whole days since `since`, at least 0) and whether Ops
 * gets the high alert for it. A lapse with no start recorded counts from now.
 */
export function domainLapseAge(
  since: Date | string | null,
  now: number = Date.now(),
): { days: number; high: boolean } {
  const at = since === null ? Number.NaN : new Date(since).getTime();
  const days = Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 86_400_000)) : 0;
  return { days, high: days >= DOMAIN_LAPSE_HIGH_ALERT_DAYS };
}

/**
 * Whether single sign-on through a `lapsed_protected` domain may go on (CTO rulings, 28 Nov 2026;
 * auth realm r4 and r5): only for a provider subject already linked to the connection whose
 * account already belongs to the realm. A new account, an account not yet in the realm, a group
 * mapping that would make a newcomer a member, and a subject the connection has not linked yet (an
 * address is never matched by email, so whoever bought the domain can't claim a member's mailbox)
 * are refused: the domain grants no joins and no links while it lapses. An owner or admin who never
 * used single sign-on is refused too and uses break-glass. A domain in good standing grants as
 * before.
 */
export function lapsedDomainAllows(input: {
  lapsed: boolean;
  /** The provider subject is already linked to this connection (`sso_identities`). */
  linkedSubject: boolean;
  /** The linked account already belongs to the realm. */
  existingMember: boolean;
}): boolean {
  return !input.lapsed || (input.linkedSubject && input.existingMember);
}

/** What the re-check does with a domain that failed its checks. */
export type DomainLapseVerdict = { kind: "drop" } | { kind: "protect"; locked: OrgLockoutMember[] };

export function domainLapseVerdict(input: {
  /** The realm is an organization whose policy requires single sign-on. */
  ssoRequired: boolean;
  /** Its privileged holders (`privilegedHolders`), with the addresses read now. */
  members: readonly OrgLockoutMember[];
  /** Its verified domains now, the lapsed one included. */
  verified: readonly string[];
  /** The lapsed domain. */
  domain: string;
}): DomainLapseVerdict {
  if (!input.ssoRequired) return { kind: "drop" };
  const lapsed = input.domain.trim().toLowerCase();
  const after = input.verified.filter((d) => d.trim().toLowerCase() !== lapsed);
  const locked = guestLockout(input.members, after, input.verified);
  return locked.length ? { kind: "protect", locked } : { kind: "drop" };
}

/**
 * The refusal for moving an academy into an organization that requires single sign-on while
 * `count` of the academy's privileged holders would be its guests (counted, never named: the caller
 * may not see the academy's grants). Null when nobody would be.
 */
export function guestMoveProblem(count: number, organization: string): string | null {
  if (!Number.isInteger(count) || count <= 0) return null;
  const org = organization.trim() || "That organization";
  const who =
    count === 1
      ? "1 person holding an owner, admin or settings-managing role"
      : `${count} people holding owner, admin or settings-managing roles`;
  return `${org} requires single sign-on, and moving this academy into it would make ${who} here a guest: their address is on none of its verified domains, and a guest can't hold those roles. Give them an address on a verified domain, or change their roles, then move the academy.`;
}

/**
 * The policy with single sign-on no longer required (its switch off, `sso` out of the required
 * methods; none left = any allowed method), every other value kept. Undoing a "require single
 * sign-on" whose after-commit lockout check failed when someone saved the profile since (auth realm
 * r3, tenancy realms.ts): their other changes stay, only the lockout goes.
 */
export function policyWithoutSsoRequired(policy: SignInPolicy): SignInPolicy {
  const required = policy.methods.required?.filter((m) => m !== "sso") ?? null;
  return {
    ...policy,
    methods: { ...policy.methods, required: required && required.length > 0 ? required : null },
    sso: { ...policy.sso, required: false },
  };
}

/** Whether a session made with `method` satisfies the policy's required methods. */
export function methodSatisfies(policy: SignInPolicy, method: SignInMethod | null): boolean {
  if (!method || !policy.methods.allowed.includes(method)) return false;
  return !policy.methods.required || policy.methods.required.includes(method);
}

/* ------------------------------------------------------------------------- public context */

/** Presentation-safe sign-in context of a host. No ids, counts, plans or statuses. */
/**
 * One academy an organization's sign-in page lists (board AuthRealmSignIn B, "One sign-in for every
 * academy"): its name, the country it is based in and its logo. Live academies only; no id.
 */
export interface SignInAcademy {
  name: string;
  /** ISO 3166-1 alpha-2 ("AE"), or null when the academy didn't say. */
  country: string | null;
  /** A public https logo, or null. */
  logoUrl: string | null;
}

export interface SignInContext {
  outcome: "found";
  realm: {
    kind: RealmKind;
    /** The realm's display name ("Elite Sports Group"). */
    name: string;
    shortName: string | null;
    /** For an authority host: which of its addresses this is. */
    surface: RealmSurface | null;
  };
  brand: {
    accent: string | null;
    logoUrl: string | null;
    logoDarkUrl: string | null;
  };
  copy: { heading: string | null; welcome: string | null };
  languages: string[];
  defaultLocale: string | null;
  methods: {
    allowed: SignInMethod[];
    required: SignInMethod[] | null;
    /** Single-sign-on buttons: a label and a protocol, never an issuer, client id or URL. */
    sso: { key: string; label: string; protocol: "saml" | "oidc" }[];
  };
  /** Run email-first home-realm discovery after the email is typed. */
  discovery: boolean;
  legal: { privacyUrl: string | null; termsUrl: string | null };
  environment: "beta" | "staging" | "production" | null;
  /** The cleaned host the context is for; the auth page returns there after sign-in. */
  host: string;
  /** An organization's live academies, by name (at most 12); empty for any other realm. */
  academies?: SignInAcademy[];
}

export type SignInContextAnswer = SignInContext | { outcome: "unknown_host" };

/* ------------------------------------------------------------------- authority officials */

/** The Oversight contract's OfficialRole. */
export type AuthorityRole =
  | "chairman"
  | "head_of_licensing"
  | "inspector"
  | "safeguarding_lead"
  | "analyst"
  | "technical_director"
  | "call_centre"
  | "auditor";

export const AUTHORITY_ROLES: readonly AuthorityRole[] = [
  "chairman",
  "head_of_licensing",
  "inspector",
  "safeguarding_lead",
  "analyst",
  "technical_director",
  "call_centre",
  "auditor",
];

export const isAuthorityRole = (v: unknown): v is AuthorityRole =>
  typeof v === "string" && (AUTHORITY_ROLES as readonly string[]).includes(v);

/** English role names for invitation emails (Oversight's screens use its own catalogue). */
export const AUTHORITY_ROLE_LABELS: Readonly<Record<AuthorityRole, string>> = {
  chairman: "Chair",
  head_of_licensing: "Head of licensing",
  inspector: "Inspector",
  safeguarding_lead: "Safeguarding lead",
  analyst: "Analyst",
  technical_director: "Technical director",
  call_centre: "Call centre",
  auditor: "Auditor",
};

/** An official's reach: all of the jurisdiction, or chosen offices / areas, and sports. */
export interface AuthorityReach {
  allReach: boolean;
  officeIds: string[];
  areaIds: string[];
  /** null = every sport. */
  sports: string[] | null;
}

const REF = /^[A-Za-z0-9_.:-]{1,64}$/;

/** Check a reach an administrator sends; null when it is not a valid one. */
export function parseAuthorityReach(input: unknown): AuthorityReach | null {
  const r = (input ?? {}) as Partial<Record<keyof AuthorityReach, unknown>>;
  const list = (v: unknown, max: number) =>
    Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && REF.test(x))
      ? [...new Set(v as string[])]
      : null;
  const allReach = r.allReach === true;
  const officeIds = list(r.officeIds ?? [], 200);
  const areaIds = list(r.areaIds ?? [], 500);
  const sports = r.sports === null || r.sports === undefined ? null : list(r.sports, 50);
  if (!officeIds || !areaIds || (r.sports != null && !sports)) return null;
  if (!allReach && officeIds.length + areaIds.length === 0) return null;
  return allReach
    ? { allReach, officeIds: [], areaIds: [], sports }
    : { allReach, officeIds, areaIds, sports };
}
