import { randomBytes } from "node:crypto";

import {
  classifyHost,
  cleanHostname,
  defaultSignInPolicy,
  effectiveSignInPolicy,
  normalizeWorkspaceSlug,
  orgCan,
  parseSignInPolicy,
  policyWithoutSsoRequired,
  workspaceSlugProblem,
  type HostMap,
  type OrgRole,
  type ProfiledRealmKind,
  type RealmKind,
  type RealmSurface,
  type SignInContext,
  type SignInContextAnswer,
  type SignInPolicy,
} from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, uuidv7, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api, type Header, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { identity } from "~encore/clients";
import { info, warn } from "encore.dev/log";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { hostMap } from "../../lib/host-map";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { brandColorOf } from "./brand-color";
import { idempotencyStore, signupCounters } from "./cache";
import { customHostnames, type CustomHostnames } from "./cloudflare";
import {
  checkDomain,
  DnsLookupUnknown,
  normaliseHostname,
  systemResolver,
  tenantByCustomHost,
  txtNameOf,
  txtValueOf,
  type Resolver,
} from "./domains";
import { AccountMemberRow, TenantRow } from "./entities";
import { realmHostRemoved } from "./events";
import { assertSsoKeepsOwners } from "./org-lockout";
import { refuseApiKeyOnOrganization, refuseUntilOrgSignIn } from "./org-sign-in-gate";
import { getOrm } from "./orm";
import { hubSlugHeld, lockSlugNamespace, slugHeld } from "./workspace-slug";

/*
 * Sign-in by realm, step a (docs/plans/signin-by-realm-2026-11-16.md).
 *
 * The host a person came from decides the realm they sign in to. This file is the registry:
 *
 *   GET  /public/sign-in/context?host=        the sign-in page's context for a host: kind, name,
 *                                             brand, copy, languages, methods. Presentation-safe
 *                                             only; an unknown host answers `unknown_host`, the
 *                                             same answer for "no such host", "not verified",
 *                                             "suspended" and "not a hostname".
 *   POST /internal/tenancy/realm-by-host      the realm behind a host, with ids, for identity's
 *                                             redirect allow-list (never exposed).
 *   organization address, sign-in profile and hosts (owners / admins, `rename` in orgCan):
 *   PUT  /organizations/:id/address           the organization's `<slug>.<apex>`
 *   GET  /organizations/:id/sign-in           profile + hosts
 *   PUT  /organizations/:id/sign-in           policy + sign-in copy
 *   POST /organizations/:id/hosts             add a host (TXT + CNAME, like academy domains)
 *   POST /organizations/:id/hosts/verify      check its records
 *   POST /organizations/:id/hosts/remove      remove it (identity ends its sessions)
 *   authorities (Ops, through the support service which checks the roster and capability):
 *   POST /internal/ops/tenancy/authorities …  create, change, hosts, sign-in profile
 *
 * Academies and organizations share one slug namespace (one label under the apex). Every table
 * here is global (no tenant): each read is filtered on a realm the caller administers, or is the
 * presentation-safe public answer.
 */

export { hostMap };

/* ------------------------------------------------------------------------------ realms */

/** The realm behind a host, with ids (internal only). */
export interface RealmRef {
  kind: RealmKind;
  /** `ten_…`, `acc_…` or `aut_…`; null for platform and ops. */
  id: string | null;
  /** The academy for an academy realm; null otherwise. */
  tenantId: string | null;
  surface: RealmSurface | null;
  /** The cleaned host. */
  host: string;
}

interface AuthorityRow {
  id: string;
  slug: string;
  short_name: string;
  name: Record<string, string>;
  status: string;
  environment: string;
  brand: { accent?: string | null; logoUrl?: string | null; logoDarkUrl?: string | null };
  languages: string[];
}

/** Resolve a host to its realm; null for anything that isn't one (no reason given). */
export async function resolveRealm(input: string, map = hostMap()): Promise<RealmRef | null> {
  const c = classifyHost(input, map);
  if (!c) return null;
  const base = { host: c.host, surface: null, tenantId: null };
  if (c.kind === "platform") return { ...base, kind: "platform", id: null };
  if (c.kind === "ops") return { ...base, kind: "ops", id: null };
  const orm = await getOrm();
  if (c.kind === "slug") {
    const hit = await realmOfSlug(c.slug);
    if (!hit) return null;
    if (hit.kind === "academy")
      return { ...base, kind: "academy", id: hit.publicId, tenantId: hit.publicId };
    return { ...base, kind: "organization", id: hit.publicId };
  }
  // An academy's verified console domain first (only while the academy is active, as for its
  // slug host), then an organization's or authority's host.
  const customTenant = await tenantByCustomHost(c.host);
  const tenantId =
    customTenant &&
    (await withGlobal(orm, (em) =>
      em.findOne(TenantRow, { id: customTenant as never, status: "active" }),
    ))
      ? customTenant
      : null;
  if (tenantId) return { ...base, kind: "academy", id: tenantId, tenantId };
  const row = await withGlobal(orm, async (em) => {
    const [h] = await em.execute<{ realm_kind: string; realm_id: string; surface: string }[]>(
      `SELECT realm_kind, realm_id, surface FROM realm_hosts WHERE host = ? AND status = 'verified'`,
      [c.host],
    );
    if (!h) return null;
    if (h.realm_kind === "authority") {
      const [a] = await em.execute<{ status: string }[]>(
        `SELECT status FROM authorities WHERE id = ?`,
        [h.realm_id],
      );
      if (a?.status !== "active") return null;
    }
    return h;
  });
  if (!row) return null;
  return {
    ...base,
    kind: row.realm_kind as "organization" | "authority",
    id: toPublicId(row.realm_kind === "authority" ? "authority" : "account", row.realm_id),
    surface: row.surface as RealmSurface,
  };
}

/**
 * The academy (active) or organization that answers to a workspace slug, its current address or
 * an old one still inside its 90-day redirect window (ADR 0014 §2); null for anything else.
 */
export async function realmOfSlug(
  slug: string,
): Promise<{ kind: "academy" | "organization"; publicId: string } | null> {
  return withGlobal(await getOrm(), async (em) => {
    const t = await em.findOne(TenantRow, {
      $or: [{ slug }, { previousSlug: slug, previousSlugUntil: { $gt: new Date() } }],
      status: "active",
    });
    if (t) return { kind: "academy" as const, publicId: t.id as string };
    const [a] = await em.execute<{ id: string }[]>(
      `SELECT id FROM accounts
        WHERE slug = ? OR (previous_slug = ? AND previous_slug_until > now()) LIMIT 1`,
      [slug, slug],
    );
    return a ? { kind: "organization" as const, publicId: toPublicId("account", a.id) } : null;
  });
}

/** A DNS label as a slug may be one (lower case, 1–63 characters); anything else is nobody's. */
const SLUG_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * `workspaceSlugHeld` — internal (ACA-952, PL-2): does an active academy or an organization
 * answer to this slug? Identity's positive rule asks it before a `<slug>.` host may be an Origin
 * or a return address of sign-in. A yes or no only: no id, no name, no status leaves.
 */
export const workspaceSlugHeld = api(
  { expose: false, method: "POST", path: "/internal/tenancy/workspace-slug-held" },
  async (req: { slug: string }): Promise<{ held: boolean }> =>
    guard(async () => {
      const slug = normalizeWorkspaceSlug(req.slug ?? "");
      if (!SLUG_LABEL.test(slug)) return { held: false };
      return { held: (await realmOfSlug(slug)) !== null };
    }),
);

/** `realmByHost` — internal, for identity's allow-list (ids included; never exposed). */
export const realmByHost = api(
  { expose: false, method: "POST", path: "/internal/tenancy/realm-by-host" },
  async (req: { host: string }): Promise<{ realm: RealmRef | null }> =>
    guard(async () => ({ realm: await resolveRealm(req.host) })),
);

/* ---------------------------------------------------------------------------- profiles */

export interface SignInBranding {
  heading: string | null;
  welcome: string | null;
  privacyUrl: string | null;
  termsUrl: string | null;
  /** Language tags offered on the sign-in page; null = the realm's own. */
  languages: string[] | null;
}

export const EMPTY_BRANDING: SignInBranding = {
  heading: null,
  welcome: null,
  privacyUrl: null,
  termsUrl: null,
  languages: null,
};

const LANG = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/;
// Control and format characters (zero-width, bidi marks and overrides, soft hyphen, BOM).
const HIDDEN = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

function text(v: unknown, max: number, field: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || v.trim().length > max || HIDDEN.test(v))
    throw coded.invalidArgument(
      "tenancy_sign_in_branding_invalid",
      `${field}: up to ${max} characters`,
    );
  return v.trim() || null;
}

function httpsUrl(v: unknown, field: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || v.length > 300)
    throw coded.invalidArgument("tenancy_sign_in_branding_invalid", `${field}: an https address`);
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password) throw new Error("not https");
    return u.toString();
  } catch {
    throw coded.invalidArgument("tenancy_sign_in_branding_invalid", `${field}: an https address`);
  }
}

/** Check sign-in copy an administrator sends; throws `invalid_argument` naming the field. */
export function parseSignInBranding(input: unknown): SignInBranding {
  const b = (input ?? {}) as Partial<Record<keyof SignInBranding, unknown>>;
  let languages: string[] | null = null;
  if (b.languages !== null && b.languages !== undefined) {
    if (
      !Array.isArray(b.languages) ||
      !b.languages.length ||
      b.languages.length > 15 ||
      !b.languages.every((l) => typeof l === "string" && LANG.test(l))
    )
      throw coded.invalidArgument(
        "tenancy_sign_in_branding_invalid",
        "languages: up to 15 language tags",
      );
    languages = [...new Set(b.languages as string[])];
  }
  return {
    heading: text(b.heading, 80, "heading"),
    welcome: text(b.welcome, 240, "welcome"),
    privacyUrl: httpsUrl(b.privacyUrl, "privacyUrl"),
    termsUrl: httpsUrl(b.termsUrl, "termsUrl"),
    languages,
  };
}

export interface RealmProfile {
  policy: SignInPolicy;
  branding: SignInBranding;
  revision: number;
  updatedAt: string | null;
}

/** An organization's or authority's profile; the realm kind's defaults when none is saved. */
export async function profileOf(kind: ProfiledRealmKind, realmUuid: string): Promise<RealmProfile> {
  const [row] = await withGlobal(await getOrm(), (em) =>
    em.execute<{ policy: unknown; branding: unknown; revision: number; updated_at: Date }[]>(
      `SELECT policy, branding, revision, updated_at FROM realm_sign_in_profiles
        WHERE realm_kind = ? AND realm_id = ?`,
      [kind, realmUuid],
    ),
  );
  if (!row)
    return {
      policy: defaultSignInPolicy(kind),
      branding: EMPTY_BRANDING,
      revision: 0,
      updatedAt: null,
    };
  // A stored policy that no longer validates (limits tightened) falls back to the defaults.
  const p = parseSignInPolicy(row.policy, kind);
  return {
    policy: p.ok ? p.policy : defaultSignInPolicy(kind),
    branding: { ...EMPTY_BRANDING, ...(row.branding as Partial<SignInBranding>) },
    revision: row.revision,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/** Whether the realm has a single-sign-on connection whose last test passed (step d). */
async function hasTestedSso(kind: ProfiledRealmKind, realmUuid: string): Promise<boolean> {
  const id = toPublicId(kind === "authority" ? "authority" : "account", realmUuid);
  return (await identity.ssoReady({ kind, id })).ready;
}

/** Whether a policy requires single sign-on (its own switch or its required methods). */
const requiresSso = (policy: SignInPolicy): boolean =>
  policy.sso.required || !!policy.methods.required?.includes("sso");

/** Runs between turning single sign-on on's first check and its commit (tests stage a race). */
let betweenProfileCheckAndCommit: (() => Promise<void>) | null = null;

/** Tests stage a concurrent domain change in the window (null clears it). */
export const setProfileSaveRaceForTests = (f: (() => Promise<void>) | null) => {
  betweenProfileCheckAndCommit = f;
};

/** Runs between turning single sign-on on's commit and its second check (tests stage a save). */
let afterProfileCommit: (() => Promise<void>) | null = null;

/** Tests stage a later save of the profile in that window (null clears it). */
export const setProfileAfterCommitForTests = (f: (() => Promise<void>) | null) => {
  afterProfileCommit = f;
};

/**
 * Save a profile under optimistic concurrency (`revision` must match); answers the new one.
 * `mayNameMembers`: the caller may already see the organization's members, so an owner-lockout
 * refusal names them (else it counts them).
 */
export async function saveProfile(
  kind: ProfiledRealmKind,
  realmUuid: string,
  input: { revision: number; policy: unknown; branding: unknown },
  by: string,
  opts: { mayNameMembers?: boolean } = {},
): Promise<RealmProfile> {
  if (!Number.isInteger(input.revision) || input.revision < 0)
    throw coded.invalidArgument("tenancy_sign_in_policy_invalid", "revision: a whole number");
  const parsed = parseSignInPolicy(input.policy, kind);
  if (!parsed.ok)
    throw coded.invalidArgument(
      "tenancy_sign_in_policy_invalid",
      parsed.problems.map((p) => `${p.field}: ${p.message}`).join("; "),
    );
  // Requiring single sign-on with no tested connection would lock everyone out, the
  // administrator included. Until the realm has one (step d), it can't be required.
  if (requiresSso(parsed.policy) && !(await hasTestedSso(kind, realmUuid)))
    throw coded.failedPrecondition(
      "tenancy_sign_in_sso_not_ready",
      "connect and test single sign-on before requiring it",
    );
  // Owner lockout (CTO ruling, 28 Nov 2026): turning it on must not make an owner or admin a guest
  // (a guest holding those roles is refused every way in, break-glass included).
  const previous = kind === "organization" ? await profileOf(kind, realmUuid) : null;
  const turningOn =
    previous !== null && requiresSso(parsed.policy) && !requiresSso(previous.policy);
  const accountId = toPublicId("account", realmUuid);
  const mayName = opts.mayNameMembers === true;
  if (turningOn) await assertSsoKeepsOwners(accountId, mayName);
  if (turningOn && betweenProfileCheckAndCommit) await betweenProfileCheckAndCommit();
  const branding = parseSignInBranding(input.branding);
  const saved = await withGlobal(await getOrm(), async (em) => {
    const rows = await em.execute<{ revision: number }[]>(
      `INSERT INTO realm_sign_in_profiles (realm_kind, realm_id, policy, branding, revision, updated_by, updated_at)
       VALUES (?, ?, ?::jsonb, ?::jsonb, 1, ?, now())
       ON CONFLICT (realm_kind, realm_id) DO UPDATE
         SET policy = EXCLUDED.policy, branding = EXCLUDED.branding,
             revision = realm_sign_in_profiles.revision + 1,
             updated_by = EXCLUDED.updated_by, updated_at = now()
         WHERE realm_sign_in_profiles.revision = ?
       RETURNING revision`,
      [
        kind,
        realmUuid,
        JSON.stringify(parsed.policy),
        JSON.stringify(branding),
        by,
        input.revision,
      ],
    );
    return rows[0] ?? null;
  });
  // A new profile is revision 0 → 1; a stale revision updates nothing.
  if (!saved || (input.revision === 0 && saved.revision !== 1))
    throw coded.aborted(
      "tenancy_sign_in_profile_changed",
      "someone changed this; reload and try again",
    );
  // Commit, then check again (auth realm r3). Identity's verify and remove of a domain read this
  // policy uncached and check again after their own commit the same way (org-sso-lockout.ts), so of
  // a concurrent "require single sign-on" and a domain change, whichever commits second sees the
  // other and is undone: a lockout never lands from two checks that each passed alone. A check that
  // can't be made (identity down) undoes it too.
  if (turningOn && afterProfileCommit) await afterProfileCommit();
  if (turningOn && previous)
    try {
      await assertSsoKeepsOwners(accountId, mayName);
    } catch (e) {
      await restoreProfile(kind, realmUuid, previous, saved.revision, by);
      throw e;
    }
  return profileOf(kind, realmUuid);
}

/**
 * Undo a "require single sign-on" saved at `revision` whose after-commit lockout check refused it,
 * in one transaction with the row locked. While nobody saved since, the profile goes back to
 * `previous`. When someone did (their save already required it, so it made no lockout check of its
 * own), their changes stay and only single sign-on stops being required
 * (`policyWithoutSsoRequired`): the lockout never outlives the refusal.
 */
async function restoreProfile(
  kind: ProfiledRealmKind,
  realmUuid: string,
  previous: RealmProfile,
  revision: number,
  by: string,
): Promise<void> {
  const how = await withGlobal(await getOrm(), async (em) => {
    const [row] = await em.execute<{ policy: unknown; revision: number }[]>(
      `SELECT policy, revision FROM realm_sign_in_profiles
        WHERE realm_kind = ? AND realm_id = ? FOR UPDATE`,
      [kind, realmUuid],
    );
    if (!row) return "gone";
    if (row.revision === revision) {
      await em.execute(
        `UPDATE realm_sign_in_profiles
            SET policy = ?::jsonb, branding = ?::jsonb, revision = revision + 1,
                updated_by = ?, updated_at = now()
          WHERE realm_kind = ? AND realm_id = ?`,
        [JSON.stringify(previous.policy), JSON.stringify(previous.branding), by, kind, realmUuid],
      );
      return "restored";
    }
    const parsed = parseSignInPolicy(row.policy, kind);
    if (!parsed.ok || !requiresSso(parsed.policy)) return "already_off";
    await em.execute(
      `UPDATE realm_sign_in_profiles
          SET policy = ?::jsonb, revision = revision + 1, updated_by = ?, updated_at = now()
        WHERE realm_kind = ? AND realm_id = ?`,
      [JSON.stringify(policyWithoutSsoRequired(parsed.policy)), by, kind, realmUuid],
    );
    return "sso_off";
  });
  warn("sign-in profile save undone: it would lock out owners", { kind, revision, how });
}

/* -------------------------------------------------------------------------- the context */

/**
 * Single-sign-on buttons of a realm (label + protocol). Step d fills this from identity's
 * connections; until then no realm has one.
 */
export type SsoButtons = (realm: RealmRef) => Promise<SignInContext["methods"]["sso"]>;
const noSso: SsoButtons = async () => [];

/** A configured connection's button (identity sso.ts); organizations and authorities only. */
const liveSso: SsoButtons = async (realm) => {
  if ((realm.kind !== "organization" && realm.kind !== "authority") || !realm.id) return [];
  const { buttons } = await identity.ssoButtons({ kind: realm.kind, id: realm.id });
  return buttons.map((b) => ({ ...b, protocol: b.protocol === "oidc" ? "oidc" : "saml" }));
};

const pick = (name: Record<string, string> | null | undefined, lang = "en") =>
  (name && (name[lang] ?? Object.values(name)[0])) || "";

/**
 * The presentation-safe context of a host (no ids, plans or statuses). An organization's lists its
 * live academies by name, country and logo, as its sign-in page shows them (board AuthRealmSignIn B).
 */
export async function signInContextFor(
  input: string,
  opts: { map?: HostMap; sso?: SsoButtons } = {},
): Promise<SignInContextAnswer> {
  const realm = await resolveRealm(input, opts.map ?? hostMap());
  if (!realm) return { outcome: "unknown_host" };
  const sso = await (opts.sso ?? noSso)(realm);
  const base = (
    over: Partial<SignInContext> & Pick<SignInContext, "realm">,
    policy: SignInPolicy,
  ): SignInContext => ({
    outcome: "found",
    brand: { accent: null, logoUrl: null, logoDarkUrl: null },
    copy: { heading: null, welcome: null },
    languages: ["en"],
    defaultLocale: null,
    legal: { privacyUrl: null, termsUrl: null },
    environment: null,
    host: realm.host,
    ...over,
    methods: {
      // SSO is offered only where a connection exists.
      allowed: sso.length
        ? policy.methods.allowed
        : policy.methods.allowed.filter((m) => m !== "sso"),
      required: policy.methods.required,
      sso,
    },
    discovery: sso.length > 0,
  });
  const orm = await getOrm();
  switch (realm.kind) {
    case "platform":
    case "ops":
      return base(
        {
          realm: {
            kind: realm.kind,
            name: realm.kind === "ops" ? "Academorix Ops" : "Academorix",
            shortName: null,
            surface: null,
          },
        },
        defaultSignInPolicy(realm.kind),
      );
    case "academy": {
      const t = await withGlobal(orm, (em) =>
        em.findOne(TenantRow, { id: realm.tenantId! as never, status: "active" }),
      );
      if (!t) return { outcome: "unknown_host" };
      return base(
        {
          realm: { kind: "academy", name: t.name, shortName: null, surface: null },
          brand: { accent: brandColorOf(t), logoUrl: t.logoUrl ?? null, logoDarkUrl: null },
          languages: [t.defaultLocale ?? "en"],
          defaultLocale: t.defaultLocale ?? null,
        },
        // Step e reads the academy's own `security.signIn.*` settings here.
        defaultSignInPolicy("academy"),
      );
    }
    case "organization": {
      const uuid = fromPublicId("account", realm.id!);
      const [a] = await withGlobal(orm, (em) =>
        em.execute<{ name: string }[]>(`SELECT name FROM accounts WHERE id = ?`, [uuid]),
      );
      if (!a) return { outcome: "unknown_host" };
      const p = await profileOf("organization", uuid);
      // Live academies only (an academy in set-up, a sandbox or one closing is never named here).
      const academies = await withGlobal(orm, (em) =>
        em.execute<{ name: string; country: string | null; logo_url: string | null }[]>(
          `SELECT name, country, logo_url FROM tenants
            WHERE account_id = ? AND status = 'active' AND live_at IS NOT NULL AND sandbox_of IS NULL
            ORDER BY name LIMIT 12`,
          [uuid],
        ),
      );
      return base(
        {
          realm: { kind: "organization", name: a.name, shortName: null, surface: null },
          academies: academies.map((t) => ({
            name: t.name,
            country: t.country,
            logoUrl: t.logo_url,
          })),
          copy: { heading: p.branding.heading, welcome: p.branding.welcome },
          languages: p.branding.languages ?? ["en"],
          defaultLocale: p.branding.languages?.[0] ?? null,
          legal: { privacyUrl: p.branding.privacyUrl, termsUrl: p.branding.termsUrl },
        },
        p.policy,
      );
    }
    case "authority": {
      const uuid = fromPublicId("authority", realm.id!);
      const [a] = await withGlobal(orm, (em) =>
        em.execute<AuthorityRow[]>(
          `SELECT id, slug, short_name, name, status, environment, brand, languages
             FROM authorities WHERE id = ? AND status = 'active'`,
          [uuid],
        ),
      );
      if (!a) return { outcome: "unknown_host" };
      const saved = await profileOf("authority", uuid);
      const p = {
        ...saved,
        policy: effectiveSignInPolicy("authority", saved.policy, sso.length > 0),
      };
      const langs = p.branding.languages ?? a.languages;
      return base(
        {
          realm: {
            kind: "authority",
            name: pick(a.name, langs[0]),
            shortName: a.short_name,
            surface: realm.surface,
          },
          brand: {
            accent: a.brand.accent ?? null,
            logoUrl: a.brand.logoUrl ?? null,
            logoDarkUrl: a.brand.logoDarkUrl ?? null,
          },
          copy: { heading: p.branding.heading, welcome: p.branding.welcome },
          languages: langs,
          defaultLocale: langs[0] ?? null,
          legal: { privacyUrl: p.branding.privacyUrl, termsUrl: p.branding.termsUrl },
          environment: a.environment as SignInContext["environment"],
        },
        p.policy,
      );
    }
  }
}

const CONTEXT_IP = {
  bucket: "signin-context-ip",
  max: 600,
  windowMs: 3_600_000,
} as const satisfies RateLimitRule;

/**
 * `GET /public/sign-in/context?host=` — public on purpose: the sign-in page draws itself from it
 * before anyone is signed in. Rate-limited per address. Every refusal is `unknown_host`.
 */
export const signInContext = api(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/public/sign-in/context" },
  async (req: { host: Query<"host"> }): Promise<SignInContextWire> =>
    guard(async () => {
      await hitIp(signupCounters, CONTEXT_IP);
      return toWire(await signInContextFor(req.host ?? "", { sso: liveSso }));
    }),
);

/**
 * Wire shape: Encore needs one interface, so `unknown_host` is the same object with `outcome`
 * set and every other field null.
 */
export interface SignInContextWire {
  outcome: "found" | "unknown_host";
  realm: SignInContext["realm"] | null;
  brand: SignInContext["brand"] | null;
  copy: SignInContext["copy"] | null;
  languages: string[];
  defaultLocale: string | null;
  methods: {
    allowed: string[];
    required: string[] | null;
    sso: { key: string; label: string; protocol: string }[];
  } | null;
  discovery: boolean;
  legal: SignInContext["legal"] | null;
  environment: string | null;
  host: string | null;
  /** An organization's live academies (name, country, logo); empty otherwise. */
  academies: { name: string; country: string | null; logoUrl: string | null }[];
}

export function toWire(c: SignInContextAnswer): SignInContextWire {
  if (c.outcome === "unknown_host")
    return {
      outcome: "unknown_host",
      realm: null,
      brand: null,
      copy: null,
      languages: [],
      defaultLocale: null,
      methods: null,
      discovery: false,
      legal: null,
      environment: null,
      host: null,
      academies: [],
    };
  return { ...c, academies: c.academies ?? [] };
}

/* ----------------------------------------------------------------- organization address */

/**
 * The caller's role in an organization, or `not_found` (no existence leak). A member whose session
 * the organization's single sign-on rule refuses gets `tenancy_org_sign_in_required` (ACA-2778):
 * the organization's sign-in policy, hosts and address are its own endpoints too, so a session made
 * before the rule can't loosen the rule that refuses it. An academy API key is refused outright
 * (`api_key_not_allowed`, D5): it acts as its creator but is never judged by that rule.
 */
async function orgRole(a: AuthData, accountId: string): Promise<{ uuid: string; role: OrgRole }> {
  // ACA-2778 D5: an academy API key acts as its creator but is the academy's credential, never
  // judged by the organization's single sign-on rule; refused before the lookup, the same answer
  // for every organization id (nothing to learn).
  refuseApiKeyOnOrganization(a);
  const uuid = tryFromPublicId("account", accountId);
  const row = uuid
    ? await withGlobal(await getOrm(), (em) =>
        em.findOne(AccountMemberRow, { accountId: accountId as never, userId: a.userID }),
      )
    : null;
  if (!uuid || !row) throw coded.notFound("tenancy_not_found", "organization not found");
  // After the membership check: a stranger still gets not_found. The canonical id of the
  // organization the uuid names, never the path's spelling (acc_ in another letter case).
  refuseUntilOrgSignIn(a, toPublicId("account", uuid));
  return { uuid, role: row.role as OrgRole };
}

/** Owners / admins (`rename` in orgCan) manage an organization's sign-in and addresses. */
async function orgManager(accountId: string) {
  const a = caller();
  const r = await orgRole(a, accountId);
  if (!orgCan(r.role, "rename"))
    throw coded.permissionDenied(
      "tenancy_permission_denied",
      "your role in this organization can't do that — ask an owner",
    );
  return { a, uuid: r.uuid, role: r.role };
}

/** Whether a slug is held by an academy (now or redirecting) or another organization. */
export async function slugTakenAnywhere(
  em: EntityManager,
  slug: string,
  exceptAccountUuid?: string,
): Promise<boolean> {
  if (await slugHeld(em, slug, undefined, new Date(), { ignoreOrganizations: true })) return true;
  // An organization's hub (saved or published) holds its label in the same namespace; the
  // organization's own hub does not count against it (SI15).
  if (await hubSlugHeld(em, slug, exceptAccountUuid)) return true;
  // Another organization's address, or one it left in the last 90 days.
  const [a] = await em.execute<{ id: string }[]>(
    `SELECT id FROM accounts
      WHERE (slug = ? OR (previous_slug = ? AND previous_slug_until > now()))
        AND (?::uuid IS NULL OR id <> ?::uuid) LIMIT 1`,
    [slug, slug, exceptAccountUuid ?? null, exceptAccountUuid ?? null],
  );
  return !!a;
}

export interface OrganizationAddressWire {
  slug: string | null;
  host: string | null;
}

const hostOfSlug = (slug: string | null) => {
  const apex = hostMap().apex;
  return slug && apex ? `${slug}.${apex}` : null;
};

/** `PUT /organizations/:id/address` — the organization's `<slug>.<apex>`; null clears it. */
export const setOrganizationAddress = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/organizations/:id/address" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    slug: string | null;
  }): Promise<OrganizationAddressWire> =>
    guard(async () => {
      const { a, uuid } = await orgManager(req.id);
      const slug = req.slug === null ? null : normalizeWorkspaceSlug(req.slug ?? "");
      if (slug !== null) {
        const problem = workspaceSlugProblem(slug);
        if (problem)
          throw coded.invalidArgument("tenancy_address_invalid", `that address is ${problem}`);
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: req.id,
          actor: idempotencyActor(a),
          op: "setOrganizationAddress",
          key: req.idempotencyKey,
        },
        async () => {
          await withGlobal(await getOrm(), async (em) => {
            // One namespace: an academy slug (live or redirecting) or another organization's.
            await lockSlugNamespace(em);
            if (slug && (await slugTakenAnywhere(em, slug, uuid)))
              throw coded.alreadyExists("tenancy_that_address_is_taken", "that address is taken");
            // The address it leaves is held for 90 days (ADR 0014 §2, as an academy's).
            await em.execute(
              `UPDATE accounts SET
                 previous_slug = CASE WHEN slug IS NOT NULL AND slug IS DISTINCT FROM ? THEN slug ELSE previous_slug END,
                 previous_slug_until = CASE WHEN slug IS NOT NULL AND slug IS DISTINCT FROM ?
                   THEN now() + interval '90 days' ELSE previous_slug_until END,
                 slug = ?, updated_at = now()
               WHERE id = ?`,
              [slug, slug, slug, uuid],
            );
          });
          info("organization address changed", { organization: req.id, by: a.userID });
          return { slug, host: hostOfSlug(slug) };
        },
      );
    }),
);

/* ---------------------------------------------------------------------- realm hosts */

export interface RealmHostWire {
  host: string;
  surface: RealmSurface;
  status: "pending" | "verified";
  txtName: string;
  txtValue: string;
  cnameTarget: string;
  lastProblem: string | null;
  verifiedAt: string | null;
  live: boolean;
}

interface HostRow {
  id: string;
  host: string;
  surface: RealmSurface;
  status: "pending" | "verified";
  verification_token: string;
  last_problem: string | null;
  verified_at: Date | null;
  cf_hostname_id: string | null;
  live_at: Date | null;
  failed_checks: number;
}

const hostWire = (r: HostRow): RealmHostWire => ({
  host: r.host,
  surface: r.surface,
  status: r.status,
  txtName: txtNameOf(r.host),
  txtValue: txtValueOf(r.verification_token),
  cnameTarget: envConfig().customDomainTarget,
  lastProblem: r.last_problem,
  verifiedAt: r.verified_at ? new Date(r.verified_at).toISOString() : null,
  live: !!r.live_at,
});

const HOST_COLUMNS = `id, host, surface, status, verification_token, last_problem, verified_at, cf_hostname_id, live_at, failed_checks`;

/** Consecutive failed daily checks before a verified host goes back to pending. */
export const SWEEP_FAILURES = 3;

export async function hostsOf(
  kind: ProfiledRealmKind,
  realmUuid: string,
): Promise<RealmHostWire[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<HostRow[]>(
      `SELECT ${HOST_COLUMNS} FROM realm_hosts WHERE realm_kind = ? AND realm_id = ? ORDER BY created_at`,
      [kind, realmUuid],
    ),
  );
  return rows.map(hostWire);
}

const MAX_HOSTS = 10;

export async function addRealmHost(
  kind: ProfiledRealmKind,
  realmUuid: string,
  rawHost: string,
  surface: RealmSurface,
  by: string,
): Promise<RealmHostWire> {
  const host = normaliseHostname(rawHost ?? "");
  if (!host)
    throw coded.invalidArgument(
      "tenancy_host_invalid",
      "enter a hostname such as signin.example.com",
    );
  if (host.split(".").length < 3)
    throw coded.invalidArgument(
      "tenancy_host_apex_unsupported",
      "use a subdomain such as signin.example.com",
    );
  if (kind === "organization" && surface !== "console")
    throw coded.invalidArgument(
      "tenancy_host_surface_invalid",
      "an organization host serves the console",
    );
  if (kind === "authority" && surface === "console")
    throw coded.invalidArgument("tenancy_host_surface_invalid", "officials, register or portal");
  return withGlobal(await getOrm(), async (em) => {
    const [count] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM realm_hosts WHERE realm_kind = ? AND realm_id = ?`,
      [kind, realmUuid],
    );
    if ((count?.n ?? 0) >= MAX_HOSTS)
      throw coded.resourceExhausted("tenancy_host_limit", `at most ${MAX_HOSTS} addresses`);
    const [row] = await em.execute<HostRow[]>(
      `INSERT INTO realm_hosts (id, host, realm_kind, realm_id, surface, verification_token, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (host, realm_kind, realm_id) DO UPDATE SET surface = EXCLUDED.surface
       RETURNING ${HOST_COLUMNS}`,
      [uuidv7(), host, kind, realmUuid, surface, randomBytes(16).toString("hex"), by],
    );
    return hostWire(row!);
  });
}

export interface HostCheckDeps {
  resolver: Resolver;
  cloudflare: CustomHostnames | null;
  target: string;
}

const liveHostDeps = (): HostCheckDeps => ({
  resolver: systemResolver,
  cloudflare: customHostnames(),
  target: envConfig().customDomainTarget,
});

/** One more failed daily check on a verified host (a miss also stamps the time; an unknown does not). */
async function countFailedCheck(
  orm: Awaited<ReturnType<typeof getOrm>>,
  id: string,
  stamp = false,
): Promise<HostRow> {
  const [r] = await withGlobal(orm, (em) =>
    em.execute<HostRow[]>(
      `UPDATE realm_hosts SET failed_checks = failed_checks + 1${
        stamp ? ", last_checked_at = now()" : ""
      } WHERE id = ? RETURNING ${HOST_COLUMNS}`,
      [id],
    ),
  );
  return r!;
}

/**
 * Check a realm host's DNS (TXT ownership, then routing) and, once verified, its Cloudflare
 * certificate. A host verified by another realm or as an academy's custom domain stays pending
 * with `taken` (one answer: no detail about who holds it).
 */
export async function verifyRealmHost(
  kind: ProfiledRealmKind,
  realmUuid: string,
  rawHost: string,
  deps: HostCheckDeps = liveHostDeps(),
  opts: { sweep?: boolean } = {},
): Promise<RealmHostWire> {
  const host = cleanHostname(rawHost);
  const orm = await getOrm();
  const [row] = host
    ? await withGlobal(orm, (em) =>
        em.execute<HostRow[]>(
          `SELECT ${HOST_COLUMNS} FROM realm_hosts WHERE host = ? AND realm_kind = ? AND realm_id = ?`,
          [host, kind, realmUuid],
        ),
      )
    : [];
  if (!row) throw coded.notFound("tenancy_host_not_found", "address not found");
  // Both verify paths (this and domains.ts) check the other table under the host's lock.
  let problem: string | null;
  try {
    problem = await checkDomain(row.host, row.verification_token, deps.target, deps.resolver);
  } catch (e) {
    // The resolver could not answer (SERVFAIL, timeout, refused, try again): the record's state is
    // UNKNOWN, not missing, so a verified host is never judged on it at once and a manual verify
    // changes nothing. The daily sweep counts an unknown in `failed_checks`, and a host that stays
    // unanswered SWEEP_FAILURES sweeps in a row is treated as not routed (a lapsed domain whose
    // nameserver now answers SERVFAIL would otherwise keep its sign-in and sessions for ever).
    if (!(e instanceof DnsLookupUnknown)) throw e;
    if (!opts.sweep || row.status !== "verified") return hostWire(row);
    if (row.failed_checks + 1 < SWEEP_FAILURES)
      return hostWire(await countFailedCheck(orm, row.id));
    problem = "not_routed";
  }
  if (!problem && (await tenantByCustomHost(row.host))) problem = "taken";
  // The daily sweep: a verified host whose record seems gone (an unanswered lookup never gets here:
  // it returned above) keeps working until it failed SWEEP_FAILURES checks in a row. A wrong
  // TXT value or `taken` is a definite answer and applies at once.
  if (
    opts.sweep &&
    row.status === "verified" &&
    (problem === "txt_missing" || problem === "not_routed") &&
    row.failed_checks + 1 < SWEEP_FAILURES
  ) {
    const kept = await countFailedCheck(orm, row.id, true);
    return hostWire(kept);
  }
  let cf: { id: string | null; live: boolean; error: string | null } = {
    id: row.cf_hostname_id,
    live: !!row.live_at,
    error: null,
  };
  if (!problem && deps.cloudflare) {
    try {
      const h =
        (row.cf_hostname_id ? await deps.cloudflare.get(row.cf_hostname_id) : null) ??
        (await deps.cloudflare.create(row.host));
      cf = { id: h.id, live: h.sslStatus === "active" && h.status === "active", error: h.error };
    } catch (e) {
      warn("tenancy: realm host certificate not refreshed", {
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  const wasVerified = row.status === "verified";
  const markTaken = () =>
    withGlobal(orm, async (em) => {
      const [r] = await em.execute<HostRow[]>(
        `UPDATE realm_hosts SET status = 'pending', last_problem = 'taken', last_checked_at = now(),
           verified_at = NULL, live_at = NULL WHERE id = ? RETURNING ${HOST_COLUMNS}`,
        [row.id],
      );
      return r!;
    });
  let updated: HostRow;
  try {
    updated = await withGlobal(orm, async (em) => {
      // Re-check, under the host's lock, that no academy verified it as a console domain since.
      if (!problem && (await hostHeldByAcademy(em, row.host))) problem = "taken";
      const [r] = await em.execute<HostRow[]>(
        `UPDATE realm_hosts SET status = ?, last_problem = ?, last_checked_at = now(), failed_checks = 0,
           verified_at = CASE WHEN ? = 'verified' THEN coalesce(verified_at, now()) ELSE NULL END,
           cf_hostname_id = ?, cf_error = ?,
           live_at = CASE WHEN ? THEN coalesce(live_at, now()) ELSE NULL END
         WHERE id = ? RETURNING ${HOST_COLUMNS}`,
        [
          problem ? "pending" : "verified",
          problem,
          problem ? "pending" : "verified",
          cf.id,
          cf.error,
          !problem && cf.live,
          row.id,
        ],
      );
      return r!;
    });
  } catch (e) {
    // Another realm verified the host first (unique verified index): a fresh transaction.
    if (!isUniqueViolation(e)) throw e;
    updated = await markTaken();
  }
  if (wasVerified && updated.status !== "verified")
    await announceRemoved(kind, realmUuid, row.host);
  return hostWire(updated);
}

/** Serialise the two verify paths of one host (here and domains.ts) until the transaction ends. */
export async function lockHost(em: EntityManager, host: string): Promise<void> {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`tenancy:host:${host}`]);
}

/**
 * Takes the host's lock, then answers whether an academy holds it as a verified console domain.
 * The verified-lookup policy (migration 16) admits verified rows of any academy for this.
 */
async function hostHeldByAcademy(em: EntityManager, host: string): Promise<boolean> {
  await lockHost(em, host);
  await em.execute(`SELECT set_config('app.domain_lookup', 'on', true)`);
  const [hit] = await em.execute<{ x: number }[]>(
    `SELECT 1 AS x FROM custom_domains WHERE hostname = ? AND status = 'verified' AND purpose = 'console' LIMIT 1`,
    [host],
  );
  await em.execute(`SELECT set_config('app.domain_lookup', '', true)`);
  return !!hit;
}

const isUniqueViolation = (e: unknown) =>
  (e as { code?: string }).code === "23505" ||
  (e as { constructor?: { name?: string } }).constructor?.name ===
    "UniqueConstraintViolationException";

async function announceRemoved(kind: ProfiledRealmKind, realmUuid: string, host: string) {
  await realmHostRemoved.publish({
    version: 1,
    realmKind: kind,
    realmId: toPublicId(kind === "authority" ? "authority" : "account", realmUuid),
    host,
    occurredAt: new Date().toISOString(),
  });
}

export async function removeRealmHost(
  kind: ProfiledRealmKind,
  realmUuid: string,
  rawHost: string,
  cloudflare: CustomHostnames | null = customHostnames(),
): Promise<{ removed: boolean }> {
  const host = cleanHostname(rawHost);
  if (!host) return { removed: false };
  const gone = await withGlobal(await getOrm(), (em) =>
    em.execute<{ cf_hostname_id: string | null }[]>(
      `DELETE FROM realm_hosts WHERE host = ? AND realm_kind = ? AND realm_id = ? RETURNING cf_hostname_id`,
      [host, kind, realmUuid],
    ),
  );
  if (!gone.length) throw coded.notFound("tenancy_host_not_found", "address not found");
  if (gone[0]!.cf_hostname_id && cloudflare)
    await cloudflare.remove(gone[0]!.cf_hostname_id).catch((e: unknown) =>
      warn("tenancy: realm host not removed from Cloudflare", {
        error: e instanceof Error ? e.message : "unknown",
      }),
    );
  await announceRemoved(kind, realmUuid, host);
  return { removed: true };
}

/* --------------------------------------------------------- organization sign-in profile */

export interface OrganizationSignInWire {
  address: OrganizationAddressWire;
  policy: SignInPolicy;
  branding: SignInBranding;
  revision: number;
  hosts: RealmHostWire[];
}

async function organizationSignIn(uuid: string): Promise<OrganizationSignInWire> {
  const [[a], profile, hosts] = await Promise.all([
    withGlobal(await getOrm(), (em) =>
      em.execute<{ slug: string | null }[]>(`SELECT slug FROM accounts WHERE id = ?`, [uuid]),
    ),
    profileOf("organization", uuid),
    hostsOf("organization", uuid),
  ]);
  const slug = a?.slug ?? null;
  return {
    address: { slug, host: hostOfSlug(slug) },
    policy: profile.policy,
    branding: profile.branding,
    revision: profile.revision,
    hosts,
  };
}

/** `GET /organizations/:id/sign-in` — address, sign-in profile and hosts (owners / admins). */
export const getOrganizationSignIn = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/organizations/:id/sign-in" },
  async (req: { id: string }): Promise<OrganizationSignInWire> =>
    guard(async () => organizationSignIn((await orgManager(req.id)).uuid)),
);

/** `PUT /organizations/:id/sign-in` — policy and sign-in copy, optimistic on `revision`. */
export const saveOrganizationSignIn = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/organizations/:id/sign-in" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    revision: number;
    policy: SignInPolicy;
    branding: SignInBranding;
  }): Promise<OrganizationSignInWire> =>
    guard(async () => {
      const { a, uuid, role } = await orgManager(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: req.id,
          actor: idempotencyActor(a),
          op: "saveOrganizationSignIn",
          key: req.idempotencyKey,
        },
        async () => {
          await saveProfile("organization", uuid, req, a.userID, {
            mayNameMembers: orgCan(role, "manage_members"),
          });
          info("organization sign-in profile changed", { organization: req.id, by: a.userID });
          return organizationSignIn(uuid);
        },
      );
    }),
);

/** `POST /organizations/:id/hosts` — add an address (records to set up follow). */
export const addOrganizationHost = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/organizations/:id/hosts" },
  async (req: { id: string; host: string }): Promise<RealmHostWire> =>
    guard(async () => {
      const { a, uuid } = await orgManager(req.id);
      return addRealmHost("organization", uuid, req.host, "console", a.userID);
    }),
);

/** `POST /organizations/:id/hosts/verify` — check an address's records now. */
export const verifyOrganizationHost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/hosts/verify",
  },
  async (req: { id: string; host: string }): Promise<RealmHostWire> =>
    guard(async () => verifyRealmHost("organization", (await orgManager(req.id)).uuid, req.host)),
);

/** `POST /organizations/:id/hosts/remove` — remove an address; its sessions end. */
export const removeOrganizationHost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/hosts/remove",
  },
  async (req: { id: string; host: string }): Promise<{ removed: boolean }> =>
    guard(async () => removeRealmHost("organization", (await orgManager(req.id)).uuid, req.host)),
);

/* --------------------------------------------------------------------- authorities (Ops) */

export interface AuthorityWire {
  id: string;
  slug: string;
  shortName: string;
  name: Record<string, string>;
  status: string;
  environment: string;
  brand: { accent: string | null; logoUrl: string | null; logoDarkUrl: string | null };
  languages: string[];
  hosts: RealmHostWire[];
}

const ACCENT = /^#[0-9a-f]{6}$/i;

function authorityInput(req: {
  shortName?: string;
  name?: Record<string, string>;
  environment?: string;
  brand?: { accent?: string | null; logoUrl?: string | null; logoDarkUrl?: string | null };
  languages?: string[];
}) {
  const out: Partial<{
    short_name: string;
    name: Record<string, string>;
    environment: string;
    brand: AuthorityWire["brand"];
    languages: string[];
  }> = {};
  if (req.shortName !== undefined) {
    const s = text(req.shortName, 24, "shortName");
    if (!s) throw coded.invalidArgument("tenancy_authority_invalid", "shortName is required");
    out.short_name = s;
  }
  if (req.name !== undefined) {
    const entries = Object.entries(req.name ?? {});
    if (
      !entries.length ||
      entries.length > 15 ||
      !entries.every(([k, v]) => LANG.test(k) && text(v, 160, "name"))
    )
      throw coded.invalidArgument("tenancy_authority_invalid", "name: a name per language");
    out.name = Object.fromEntries(entries.map(([k, v]) => [k, v.trim()]));
  }
  if (req.environment !== undefined) {
    if (!["beta", "staging", "production"].includes(req.environment))
      throw coded.invalidArgument(
        "tenancy_authority_invalid",
        "environment: beta, staging or production",
      );
    out.environment = req.environment;
  }
  if (req.brand !== undefined) {
    const accent = req.brand?.accent ?? null;
    if (accent !== null && !ACCENT.test(accent))
      throw coded.invalidArgument("tenancy_authority_invalid", "accent: a colour like #1f6feb");
    out.brand = {
      accent,
      logoUrl: httpsUrl(req.brand?.logoUrl, "logoUrl"),
      logoDarkUrl: httpsUrl(req.brand?.logoDarkUrl, "logoDarkUrl"),
    };
  }
  if (req.languages !== undefined) {
    if (
      !Array.isArray(req.languages) ||
      !req.languages.length ||
      req.languages.length > 15 ||
      !req.languages.every((l) => LANG.test(l))
    )
      throw coded.invalidArgument("tenancy_authority_invalid", "languages: up to 15 language tags");
    out.languages = [...new Set(req.languages)];
  }
  return out;
}

async function authorityWire(uuid: string): Promise<AuthorityWire> {
  const [a] = await withGlobal(await getOrm(), (em) =>
    em.execute<AuthorityRow[]>(
      `SELECT id, slug, short_name, name, status, environment, brand, languages FROM authorities WHERE id = ?`,
      [uuid],
    ),
  );
  if (!a) throw coded.notFound("tenancy_authority_not_found", "authority not found");
  return {
    id: toPublicId("authority", a.id),
    slug: a.slug,
    shortName: a.short_name,
    name: a.name,
    status: a.status,
    environment: a.environment,
    brand: {
      accent: a.brand.accent ?? null,
      logoUrl: a.brand.logoUrl ?? null,
      logoDarkUrl: a.brand.logoDarkUrl ?? null,
    },
    languages: a.languages,
    hosts: await hostsOf("authority", a.id),
  };
}

function authorityUuid(id: string): string {
  const uuid = tryFromPublicId("authority", id);
  if (!uuid) throw coded.notFound("tenancy_authority_not_found", "authority not found");
  return uuid;
}

const requireOperatorId = (operatorId: string | undefined) => {
  if (!operatorId || !tryFromPublicId("user", operatorId))
    throw coded.invalidArgument("tenancy_operator_is_required", "the operator is required");
  return operatorId;
};

interface AuthorityBody {
  /** The operator (`usr_…`), set by the support service from its own session. */
  operatorId: string;
  shortName?: string;
  name?: Record<string, string>;
  environment?: string;
  brand?: { accent?: string | null; logoUrl?: string | null; logoDarkUrl?: string | null };
  languages?: string[];
}

/**
 * Ops creates an authority (internal: the support service checks the roster, the capability,
 * step-up and the reason before calling, as for every operator write). The slug is a stable
 * handle (never a host: an authority signs in on its own verified hosts).
 */
export const createAuthority = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/authorities" },
  async (req: AuthorityBody & { slug: string }): Promise<AuthorityWire> =>
    guard(async () => {
      const by = requireOperatorId(req.operatorId);
      const slug = normalizeWorkspaceSlug(req.slug ?? "");
      if (workspaceSlugProblem(slug))
        throw coded.invalidArgument(
          "tenancy_authority_invalid",
          "slug: lowercase letters, digits and dashes",
        );
      const v = authorityInput(req);
      if (!v.short_name || !v.name)
        throw coded.invalidArgument("tenancy_authority_invalid", "shortName and name are required");
      const uuid = uuidv7();
      await withGlobal(await getOrm(), async (em) => {
        try {
          await em.execute(
            `INSERT INTO authorities (id, slug, short_name, name, environment, brand, languages, created_by)
             VALUES (?, ?, ?, ?::jsonb, ?, ?::jsonb, string_to_array(?, ','), ?)`,
            [
              uuid,
              slug,
              v.short_name,
              JSON.stringify(v.name),
              v.environment ?? "production",
              JSON.stringify(v.brand ?? {}),
              (v.languages ?? ["en"]).join(","),
              by,
            ],
          );
        } catch (e) {
          if (isUniqueViolation(e))
            throw coded.alreadyExists("tenancy_authority_slug_taken", "that slug is taken");
          throw e;
        }
      });
      return authorityWire(uuid);
    }),
);

/** Ops changes an authority's public facts or status. */
export const updateAuthority = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/authorities/:id" },
  async (req: AuthorityBody & { id: string; status?: string }): Promise<AuthorityWire> =>
    guard(async () => {
      requireOperatorId(req.operatorId);
      const uuid = authorityUuid(req.id);
      const v = authorityInput(req);
      if (req.status !== undefined && !["active", "suspended", "closed"].includes(req.status))
        throw coded.invalidArgument(
          "tenancy_authority_invalid",
          "status: active, suspended or closed",
        );
      const sets: string[] = [];
      const args: unknown[] = [];
      const set = (sql: string, value: unknown) => {
        sets.push(sql);
        args.push(value);
      };
      if (v.short_name) set("short_name = ?", v.short_name);
      if (v.name) set("name = ?::jsonb", JSON.stringify(v.name));
      if (v.environment) set("environment = ?", v.environment);
      if (v.brand) set("brand = ?::jsonb", JSON.stringify(v.brand));
      if (v.languages) set("languages = string_to_array(?, ',')", v.languages.join(","));
      if (req.status) set("status = ?", req.status);
      if (sets.length)
        await withGlobal(await getOrm(), (em) =>
          em.execute(`UPDATE authorities SET ${sets.join(", ")}, updated_at = now() WHERE id = ?`, [
            ...args,
            uuid,
          ]),
        );
      return authorityWire(uuid);
    }),
);

/** Ops reads one authority (with its hosts). */
export const getAuthority = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/authorities/:id/read" },
  async (req: { id: string }): Promise<AuthorityWire> =>
    guard(async () => authorityWire(authorityUuid(req.id))),
);

/** Ops adds, checks or removes an authority host. */
export const authorityHost = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/authorities/:id/hosts" },
  async (req: {
    operatorId: string;
    id: string;
    action: "add" | "verify" | "remove";
    host: string;
    surface?: RealmSurface;
  }): Promise<{ host: RealmHostWire | null }> =>
    guard(async () => {
      const by = requireOperatorId(req.operatorId);
      const uuid = authorityUuid(req.id);
      await authorityWire(uuid); // not_found for an unknown authority
      if (req.action === "add")
        return {
          host: await addRealmHost("authority", uuid, req.host, req.surface ?? "officials", by),
        };
      if (req.action === "verify")
        return { host: await verifyRealmHost("authority", uuid, req.host) };
      if (req.action === "remove") {
        await removeRealmHost("authority", uuid, req.host);
        return { host: null };
      }
      throw coded.invalidArgument("tenancy_host_action_invalid", "add, verify or remove");
    }),
);

/**
 * An authority's sign-in profile. Read by identity (policy) and Ops; saved by Ops here and by the
 * authority's own administrators through `saveAuthoritySignInAsOfficial` (step c).
 */
export const authoritySignIn = api(
  { expose: false, method: "POST", path: "/internal/tenancy/authorities/:id/sign-in" },
  async (req: {
    id: string;
    /** Present = save (the operator or the official saving it, `usr_…`). */
    save?: { by: string; revision: number; policy: SignInPolicy; branding: SignInBranding };
  }): Promise<RealmProfile> =>
    guard(async () => {
      const uuid = authorityUuid(req.id);
      await authorityWire(uuid);
      if (!req.save) return profileOf("authority", uuid);
      requireOperatorId(req.save.by);
      return saveProfile("authority", uuid, req.save, req.save.by);
    }),
);

/** The sign-in policy of a realm (identity's resolver); defaults for an unknown one. */
export const realmPolicy = api(
  { expose: false, method: "POST", path: "/internal/tenancy/realm-policy" },
  async (req: { kind: string; id: string }): Promise<{ policy: SignInPolicy }> =>
    guard(async () => {
      if (req.kind === "organization" || req.kind === "authority") {
        const uuid = tryFromPublicId(req.kind === "authority" ? "authority" : "account", req.id);
        if (uuid) {
          const { policy } = await profileOf(req.kind, uuid);
          // An authority with a configured connection requires single sign-on (owner, 16 Nov).
          const connected =
            req.kind === "authority" &&
            (await identity.ssoButtons({ kind: req.kind, id: req.id })).buttons.length > 0;
          return { policy: effectiveSignInPolicy(req.kind, policy, connected) };
        }
      }
      const kind =
        (["platform", "academy", "ops"] as const).find((k) => k === req.kind) ?? "platform";
      return { policy: defaultSignInPolicy(kind) };
    }),
);

/**
 * The caller's role in an organization, for identity's realm-host allow-list (internal): null for
 * a non-member or an unknown organization (one answer).
 */
export const organizationRoleOf = api(
  { expose: false, method: "POST", path: "/internal/tenancy/organization-role" },
  async (req: { accountId: string; userId: string }): Promise<{ role: string | null }> =>
    guard(async () => {
      if (!tryFromPublicId("account", req.accountId)) return { role: null };
      const row = await withGlobal(await getOrm(), (em) =>
        em.findOne(AccountMemberRow, { accountId: req.accountId as never, userId: req.userId }),
      );
      return { role: row?.role ?? null };
    }),
);

/**
 * Daily re-check of every verified organization / authority host (and pending ones added in the
 * last 72 hours): a host whose TXT record or routing is gone goes back to pending, and identity
 * ends its sessions (`realm-host-removed`). So a lapsed domain never stays verified and its next
 * owner can prove it.
 */
export const sweepRealmHosts = api(
  { expose: false, method: "POST", path: "/internal/tenancy/realm-hosts/sweep" },
  async (): Promise<{ checked: number }> =>
    guard(async () => {
      const due = await withGlobal(await getOrm(), (em) =>
        em.execute<{ host: string; realm_kind: ProfiledRealmKind; realm_id: string }[]>(
          `SELECT host, realm_kind, realm_id FROM realm_hosts
            WHERE status = 'verified' OR created_at > now() - interval '72 hours'
            ORDER BY last_checked_at NULLS FIRST LIMIT 500`,
        ),
      );
      let checked = 0;
      for (const h of due) {
        try {
          await verifyRealmHost(h.realm_kind, h.realm_id, h.host, undefined, { sweep: true });
          checked++;
        } catch (e) {
          warn("tenancy: realm host re-check failed", {
            error: e instanceof Error ? e.name : "unknown",
          });
        }
      }
      return { checked };
    }),
);

export const _realmHostSweep = new CronJob("tenancy-realm-host-sweep", {
  title: "Re-check organization and authority sign-in hosts",
  every: "24h",
  endpoint: sweepRealmHosts,
});

/**
 * LOCAL ONLY (Encore's local cloud, development or test): the authority `slug` with its three
 * hosts written as verified, no DNS. identity's `/dev/seed-authority` calls it for the Oversight
 * end-to-end fixture. Idempotent. Everywhere else `not_found`.
 */
export const devSeedAuthority = api(
  { expose: false, method: "POST", path: "/internal/dev/tenancy/authority" },
  async (req: {
    slug: string;
    operatorId: string;
    hosts: { officials: string; register: string; portal: string };
  }): Promise<{ authorityId: string }> =>
    guard(async () => {
      const env = appMeta().environment;
      if (!(env.cloud === "local" && (env.type === "development" || env.type === "test")))
        throw coded.notFound("tenancy_not_found", "not found");
      const orm = await getOrm();
      let [row] = await withGlobal(orm, (em) =>
        em.execute<{ id: string }[]>(`SELECT id FROM authorities WHERE slug = ?`, [req.slug]),
      );
      if (!row) {
        const id = uuidv7();
        await withGlobal(orm, (em) =>
          em.execute(
            `INSERT INTO authorities (id, slug, short_name, name, environment, brand, languages, created_by)
             VALUES (?, ?, ?, ?::jsonb, 'beta', ?::jsonb, string_to_array('en,ar', ','), ?)
             ON CONFLICT (slug) DO NOTHING`,
            [
              id,
              req.slug,
              req.slug.toUpperCase(),
              JSON.stringify({ en: "National Youth Sports Authority" }),
              JSON.stringify({ accent: "#1f6feb" }),
              req.operatorId,
            ],
          ),
        );
        [row] = await withGlobal(orm, (em) =>
          em.execute<{ id: string }[]>(`SELECT id FROM authorities WHERE slug = ?`, [req.slug]),
        );
      }
      const surfaces = [
        ["officials", req.hosts.officials],
        ["register", req.hosts.register],
        ["portal", req.hosts.portal],
      ] as const;
      for (const [surface, host] of surfaces)
        await withGlobal(orm, (em) =>
          em.execute(
            `INSERT INTO realm_hosts (id, host, realm_kind, realm_id, surface, verification_token,
               status, verified_at, live_at, created_by)
             VALUES (?, ?, 'authority', ?, ?, 'dev', 'verified', now(), now(), ?)
             ON CONFLICT (host, realm_kind, realm_id) DO UPDATE SET status = 'verified'`,
            [uuidv7(), host.toLowerCase(), row!.id, surface, req.operatorId],
          ),
        );
      return { authorityId: toPublicId("authority", row!.id) };
    }),
);
