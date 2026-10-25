import {
  ACADEMORIX_SCOPE_PRESETS,
  SIGNUP_COUNTRY_CURRENCY,
  TRIAL_DAYS,
  TRIAL_PLAN,
  normalizeWorkspaceSlug,
  parseId,
  validateAcademySignup,
  workspaceSlugProblem,
  type SignupCountry,
} from "@academorix/domain";
import { withGlobal, withTenant } from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import log from "encore.dev/log";
import { iam, identity } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { hit, hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { authAs, grant } from "../../lib/synthetic-auth";
import { recordAudit } from "./audit-publish";
import { idempotencyStore, signupCounters } from "./cache";
import { upsertStaffOf } from "./console";
import { academySignedUp } from "./events";
import { AccountMemberRow, TenantPlanRow, TenantRow } from "./entities";
import { provisionTenant } from "./internal";
import { applyNewAcademyAccess } from "./org-access";
import { getOrm } from "./orm";
import { newTrial, planView, type AcademyPlanWire } from "./plans";
import { signupConversion, type SignupAttribution } from "./signup-conversion";
import { activateNode, publishScope, saveNode } from "./tree";
import { slugHeld } from "./workspace-slug";

/*
 * Self-serve sign-up — the academy half (identity's `POST /signup/account` is the account half).
 *
 *   GET  /signup/slug-availability   public, rate-limited: is `<slug>.academorix.com` free?
 *   POST /signup/academy             a signed-in, VERIFIED account founds an academy:
 *     1. tenant (country, language, currency, sports) + scope levels academy → branch → team
 *        and the root node (provisionTenant);
 *     2. one branch ("Main branch") and the plan record — a 15-day trial on Pro, no card
 *        (owner decision 2026-10-03; the plan is chosen later, `POST /tenancy/plan/choose`);
 *     3. the founder's membership (identity) and owner grant on the root (iam.grantFounder —
 *        only possible while the academy has no grants);
 *     4. the session enters the new academy (identity.switchTenant, membership-checked);
 *     5. audit: academy.created, plan.changed;
 *     6. only with the visitor's Advertising yes: `academy-signed-up` for server-side ad
 *        conversions (hashed email, click cookies; signup-conversion.ts).
 *   The call is deduped by its Idempotency-Key per user (a replay returns the first result).
 *   Ordering keeps a partial failure safe: until step 3 the academy has no member, so nobody
 *   can reach it; such an orphan keeps its slug until an operator removes it (open item).
 *
 * The tenant is never an input: steps 2–5 run with AuthData the server builds for the new
 * tenant (the founder's own user id), exactly as the dev seed does.
 *
 * The same flow (`foundAcademy`) serves `POST /academies` (a new organization + academy) and
 * `POST /organizations/:id/academies` (inside an organization, organizations.ts): there step 3
 * is the organization's access instead of the founder grant (org-access.ts, BL 2.12).
 */

export const RULES = {
  slugIp: { bucket: "slug-ip", max: 120, windowMs: 3_600_000 },
  academyUser: { bucket: "academy-user", max: 3, windowMs: 86_400_000 },
  /** Academies created inside an existing organization, per user per day. */
  orgAcademyUser: { bucket: "org-academy-user", max: 10, windowMs: 86_400_000 },
  /** Organizations created without an academy, per user per day. */
  organizationUser: { bucket: "organization-user", max: 5, windowMs: 86_400_000 },
  academyIp: { bucket: "academy-ip", max: 10, windowMs: 86_400_000 },
} as const satisfies Record<string, RateLimitRule>;

export interface SlugAvailabilityWire {
  slug: string;
  available: boolean;
  reason: "taken" | "reserved" | "invalid" | null;
  suggestion: string | null;
}

async function slugTaken(slug: string): Promise<boolean> {
  const orm = await getOrm();
  // An old address still redirecting (workspace-slug.ts) is taken too.
  return withGlobal(orm, (em) => slugHeld(em, slug));
}

async function suggestion(slug: string): Promise<string | null> {
  const base = slug.replace(/-\d+$/, "").slice(0, 28); // room for "-NN" under the 32-character limit
  for (let i = 2; i < 12; i++) {
    const s = `${base}-${i}`;
    if (!workspaceSlugProblem(s) && !(await slugTaken(s))) return s;
  }
  return null;
}

export async function slugAvailability(raw: string): Promise<SlugAvailabilityWire> {
  const slug = normalizeWorkspaceSlug(raw ?? "");
  const problem = workspaceSlugProblem(slug);
  if (problem) return { slug, available: false, reason: problem, suggestion: null };
  if (await slugTaken(slug))
    return { slug, available: false, reason: "taken", suggestion: await suggestion(slug) };
  return { slug, available: true, reason: null, suggestion: null };
}

export const workspaceSlugAvailability = api(
  // Public on purpose: the sign-up form checks the address as you type. Rate-limited per IP;
  // it only says whether a public workspace address is in use.
  { expose: true, auth: false, method: "GET", path: "/signup/slug-availability" },
  async (req: { slug: Query<"slug"> }): Promise<SlugAvailabilityWire> =>
    guard(async () => {
      await hitIp(signupCounters, RULES.slugIp);
      return slugAvailability(req.slug);
    }),
);

interface CreateAcademyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  sports: string[];
  country: string;
  language: string;
  slug: string;
  /** Optional ad attribution from the sign-up page; ignored without `advertising: true`. */
  attribution?: SignupAttribution;
  userAgent?: Header<"User-Agent">;
}

export interface CreatedAcademyWire {
  tenantId: string;
  slug: string;
  name: string;
  plan: AcademyPlanWire;
}

export const createAcademy = api(
  { expose: true, auth: true, method: "POST", path: "/signup/academy" },
  async (req: CreateAcademyRequest): Promise<CreatedAcademyWire> =>
    guard(async () => {
      const a = caller();
      const errors = validateAcademySignup(req);
      if (errors.length)
        throw APIError.invalidArgument(errors[0]!.message).withDetails({ fields: errors });
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `createAcademy:${a.userID}`, key: req.idempotencyKey },
        () => founderFlow(a, req),
      );
    }),
);

/** Founding an academy: on sign-up / `POST /academies` (a new organization) or inside one. */
export interface FoundAcademyInput {
  idempotencyKey: string;
  name: string;
  sports: string[];
  country: string;
  language: string;
  slug: string;
  attribution?: SignupAttribution;
  userAgent?: string;
}

async function founderFlow(a: AuthData, req: CreateAcademyRequest): Promise<CreatedAcademyWire> {
  return foundAcademy(a, req, { organizationId: null, userRule: RULES.academyUser });
}

/**
 * Found an academy for the signed-in, verified caller.
 *
 *   organizationId null  a NEW organization named after the academy; the caller owns it and
 *                        holds the founder's owner grant (self-serve sign-up, `POST /academies`).
 *   organizationId set   inside that organization (`POST /organizations/:id/academies`) — the
 *                        caller's organization role was checked by the caller of this function.
 *                        No founder grant: every member whose role reaches every academy (owners,
 *                        all-academy admins / viewers) gets the organization's grant on the new
 *                        academy (`applyNewAcademyAccess`); a creator with chosen academies gets
 *                        the new one added to their reach.
 *
 * `userRule` is the per-user rate limit of the entry point; the per-IP one is shared.
 */
export async function foundAcademy(
  a: AuthData,
  req: FoundAcademyInput,
  opts: { organizationId: string | null; userRule: RateLimitRule },
): Promise<CreatedAcademyWire> {
  const account = await identity.accountStatus();
  if (!account.emailVerified) throw APIError.failedPrecondition("verify your email address first");
  await hit(signupCounters, opts.userRule, a.userID);
  await hitIp(signupCounters, RULES.academyIp);

  const slug = normalizeWorkspaceSlug(req.slug);
  const free = await slugAvailability(slug);
  // CON-009: a retry after a founding that failed late (after the membership was written)
  // finds its own academy behind the slug — answer it instead of "taken".
  const resumed = !free.available && free.reason === "taken" ? await ownNewAcademy(a, slug) : null;
  if (resumed) return resumed;
  if (!free.available)
    throw free.reason === "taken"
      ? APIError.alreadyExists("that address is taken").withDetails({
          fields: [{ field: "slug", message: "taken" }],
        })
      : APIError.invalidArgument("that address can't be used");

  const country = req.country as SignupCountry;
  const name = req.name.trim();
  let t;
  try {
    t = await provisionTenant({
      accountId: opts.organizationId,
      accountName: name,
      slug,
      name,
      businessType: req.sports.length > 1 ? "multi_sport" : "academy",
      brandColor: "#0E7C66",
      reportingCurrency: SIGNUP_COUNTRY_CURRENCY[country],
      sports: req.sports.map((sportKey) => ({ sportKey, enabled: true })),
      flags: { multiBranch: false, aiPreview: false, onlinePayments: false },
      scopeConfig: { enabled: [...ACADEMORIX_SCOPE_PRESETS.branches.enabled] },
      country,
      defaultLocale: req.language,
      setupMode: true,
    });
  } catch (e) {
    // Two founders racing for one slug: the unique index answers for the loser.
    if ((e as { code?: string })?.code === "23505" || /duplicate key/i.test(String(e)))
      throw APIError.alreadyExists("that address is taken");
    throw e;
  }

  // The founder, bound to the new tenant by the server (never by a body).
  const founder = authAs({
    tenantID: t.tenantId,
    userID: a.userID,
    name: a.displayName,
    grants: [grant("owner", t.rootPath)],
  });
  founder.personID = account.personId;

  const orm = await getOrm();
  const now = new Date();
  // A new organization is the founder's alone: they own it.
  if (!opts.organizationId)
    await withGlobal(orm, async (em) => {
      em.create(AccountMemberRow, {
        accountId: t.accountId as never,
        userId: a.userID,
        role: "owner",
        academyIds: null,
        addedBy: null,
        createdAt: now,
        updatedAt: now,
      });
      await em.flush();
    });
  const branch = await withTenant(orm, { tenantID: t.tenantId }, async (em) => {
    if (!(await em.findOne(TenantPlanRow, {})))
      em.create(TenantPlanRow, {
        tenantId: parseId("tenant", t.tenantId),
        ...newTrial(now),
        source: "self_serve",
        startedAt: now,
        updatedAt: now,
      });
    await em.flush();
    return (
      await saveNode(em, t.tenantId, {
        type: "branch",
        parentId: t.rootScopeId,
        name: "Main branch",
      })
    ).node;
  });
  await publishScope(t.tenantId, branch, "created");
  const active =
    (await withTenant(orm, { tenantID: t.tenantId }, (em) => activateNode(em, branch.id))) ??
    branch;
  await publishScope(t.tenantId, active, "activated");

  await identity.addMembership({
    userId: a.userID,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  if (opts.organizationId) await applyNewAcademyAccess(a, opts.organizationId, t.tenantId);
  else {
    await iam.grantFounder({ authData: founder });
    // The founder is on the academy's staff (listed under People › Staff, pickable as a coach: CON-040
    // / CON-042). Best effort: a missing record never undoes a founded academy.
    await withTenant(orm, { tenantID: t.tenantId }, (em) =>
      upsertStaffOf(em, t.tenantId, a.userID, a.displayName, {
        name: a.displayName,
        title: "admin",
        email: account.email,
        office: true,
      }),
    ).catch((e: unknown) => log.warn("founder staff record not created", { error: String(e) }));
  }

  await recordAudit(founder, t.tenantId, {
    action: "academy.created",
    scopePath: t.rootPath,
    target: { type: "settings", id: `${t.tenantId}:academy`, label: name },
    changes: [
      { field: "slug", after: slug, class: "public" },
      { field: "country", after: country, class: "public" },
      { field: "language", after: req.language, class: "public" },
      { field: "sports", after: req.sports, class: "public" },
    ],
    idempotencyKey: req.idempotencyKey,
  });
  await recordAudit(founder, t.tenantId, {
    action: "plan.changed",
    scopePath: t.rootPath,
    target: { type: "settings", id: `${t.tenantId}:plan`, label: "Plan" },
    changes: [
      { field: "plan", after: TRIAL_PLAN, class: "public" },
      { field: "status", after: "trialing", class: "public" },
    ],
    reason: `Self-serve sign-up: ${TRIAL_DAYS}-day trial`,
  });

  await enterAcademy(a, t.tenantId);

  const conversion = signupConversion({
    tenantId: t.tenantId,
    email: account.email,
    occurredAt: now.toISOString(),
    attribution: req.attribution,
    userAgent: req.userAgent,
  });
  // A lost ad conversion never fails a sign-up that has already happened.
  if (conversion)
    await academySignedUp
      .publish(conversion)
      .catch(() => log.warn("academy-signed-up not published"));

  const plan = await withTenant(orm, { tenantID: t.tenantId }, (em) => planView(em));
  return { tenantId: t.tenantId, slug, name, plan };
}

/**
 * Enter the new academy on this session (membership-checked by identity). Best effort (CON-009):
 * the academy exists by now, and the console switches on its own after the redirect. A caller
 * without a session (an API key, a JWT minted before `sid`) switches on its next sign-in.
 */
async function enterAcademy(a: AuthData, tenantId: string): Promise<void> {
  if (!a.sessionID) return;
  try {
    await identity.switchTenant({ idempotencyKey: `signup-${tenantId}`, tenantId });
  } catch (e) {
    log.warn("signup: switching into the new academy failed; the console switches later", {
      tenantId,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/** How long a founding stays resumable by its founder (CON-009). */
export const RESUME_WINDOW_MS = 24 * 3_600_000;

/**
 * The caller's own academy behind `slug`, founded within RESUME_WINDOW_MS and already holding
 * the caller's membership (step 3 done) — answered as if just created; null otherwise.
 */
async function ownNewAcademy(a: AuthData, slug: string): Promise<CreatedAcademyWire | null> {
  const orm = await getOrm();
  const t = await withGlobal(orm, (em) => em.findOne(TenantRow, { slug }));
  if (!t || Date.now() - t.createdAt.getTime() > RESUME_WINDOW_MS) return null;
  const tenantId = t.id as string;
  const { memberships } = await identity.myMemberships();
  if (!memberships.some((m) => m.tenantId === tenantId)) return null;
  await enterAcademy(a, tenantId);
  const plan = await withTenant(orm, { tenantID: tenantId }, (em) => planView(em));
  return { tenantId, slug, name: t.name, plan };
}
