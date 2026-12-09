import {
  ACADEMORIX_SCOPE_PRESETS,
  DPA_VERSION,
  isLegalLocale,
  SIGNUP_COUNTRY_CURRENCY,
  FOUNDING_OFFER_KEY,
  normalizeWorkspaceSlug,
  parseId,
  validateAcademySignup,
  workspaceSlugProblem,
  type SignupCountry,
  foundingOffer,
  offerLockedUntil,
  offerPriceFor,
  type FoundingOffer,
  type FoundingOfferKey,
  type OfferGrantRefusal,
} from "@academorix/domain";
import { withGlobal, withTenant } from "@academorix/db";
import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { appMeta } from "encore.dev";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { emailLocale, renderEmail } from "@academorix/emails";
import { config, iam, identity, notifications } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { consoleRoleOf } from "#lib/audit";
import { caller } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit, hitIp, type RateLimitRule } from "#lib/rate-limit";
import { firstNameOf } from "#lib/academy-mail";
import { authAs, grant } from "#lib/synthetic-auth";
import { currentRegion, envConfig } from "#lib/env-config";
import {
  credentialOf,
  type SessionCredential,
} from "../../../../../service-kit/session-credential";
import { redeemAcademyInvite, releaseAcademyInvite } from "./academy-invites.action";
import { billingCatalogue } from "../../billing/services/billing-catalogue.service";
import { ensureOwnStaffRecord, type Caller } from "./console.action";
import { isInviteRefusal } from "../functions/invite-refusal.function";
import {
  attachClaimToTenant,
  attachGrantToTenant,
  autoFoundingOn,
  claimFoundingPlace,
  releaseClaim,
  takeDevFoundingChoice,
} from "../../founding/services/founding-grants.service";
import { foundingTerms } from "../../founding/services/founding-terms.service";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore, signupCounters } from "../../../infra/cache";
import { academySignedUp } from "../../../infra/topics";
import { AccountMemberRow, TenantPlanRow } from "../../../database/entities/entities";
import { assertDataRegionServed, provisionTenant } from "./internal.action";
import { applyNewAcademyAccess } from "../../org/services/org-access.service";
import { getOrm } from "../../../database/orm";
import { newTrial, planView, pricingQuoteOf, type AcademyPlanWire } from "./plans.action";
import { insertSignUpDpaAcceptance } from "../../requirements/services/requirements-store.service";
import { subscriptionRow } from "../functions/subscription-row.function";
import { signupConversion, type SignupAttribution } from "../functions/signup-conversion.function";
import { saveNode } from "../services/tree.service";
import { driveProvision, startProvisionIn } from "../services/workflows.service";
import { slugHeld } from "./workspace-slug.action";
import { callerName } from "./caller-name";

/*
 * Self-serve sign-up — the academy half (identity's `POST /signup/account` is the account half).
 *
 *   GET  /signup/slug-availability   public, rate-limited: is `<slug>.academorix.com` free?
 *   POST /signup/academy             a signed-in, VERIFIED account founds an academy:
 *     1. tenant (country, language, currency, sports) + scope levels academy → branch → team
 *        and the root node (provisionTenant); the record keeps the data processing agreement the
 *        founder accepts for the academy by founding it (`DPA_VERSION`, when, the founder's id);
 *     2. one branch (named after the academy) and the plan record — no card, no checkout:
 *        while founding places remain (ACA-2135, `foundingOffer.places`) a founding academy, on the
 *        offer's plan with its free months running from now (a trial to the end of them, never
 *        read-only inside them); once they are used up, the standard 15-day trial on Pro (owner
 *        decision 2026-10-03). The place is claimed under the offer's lock (claimFoundingPlace),
 *        so two sign-ups never both take the last one. The card is asked for only before the
 *        first charge (founding-notice.ts); without one the trial rule makes it read-only;
 *     3. the founder's membership (identity) and owner grant on the root (iam.grantFounder —
 *        only possible while the academy has no grants);
 *     4. audit: academy.created (with the DPA version the founder accepted), plan.changed;
 *     5. only with the visitor's Advertising yes: `academy-signed-up` for server-side ad
 *        conversions (hashed email, click cookies; signup-conversion.ts);
 *     6. LAST, outside the replay store: the session enters the new academy
 *        (identity.switchTenant, membership-checked), which replaces the session's token
 *        (ACA-2769, flag `identity.sessionRotation`). The answer hands the new token on exactly as
 *        switch-tenant does: a new `Set-Cookie` for a cookie session, `sessionToken` for a bearer
 *        app (`enterFoundedAcademy`). Nothing that can fail runs after the token is replaced, and
 *        a switch that fails leaves the founder signed in on the token they had (the academy is
 *        made; they enter it from the switcher or a retry). The token is never in the replay store.
 *   The call is deduped by its Idempotency-Key per user (a replay returns the first academy and
 *   enters it again, with a fresh token, like a repeated switch).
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
  return withGlobal(orm, (em) => slugHeld(em, slug, undefined, new Date(), { readOnly: true }));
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
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/signup/slug-availability" },
  async (req: { slug: Query<"slug"> }): Promise<SlugAvailabilityWire> =>
    guard(async () => {
      await hitIp(signupCounters, RULES.slugIp);
      return slugAvailability(req.slug);
    }),
);

/** The flag that shows the data-region step at sign-up (ADR 0046 Phase 0; off by default). */
export const REGION_PICKER_FLAG = "tenancy.signup.regionPicker";

/**
 * The interim EU entry a cell runs in, on the wire (ACA-3137): written out for Encore's parser, the
 * same members as the domain's `InterimRegionKey`. The handler returns the domain key into it, so a
 * new interim entry fails the typecheck until the wire names it too.
 */
export type CellInterimWire = "eu-milan" | "fi-helsinki" | "eu-paris";

export interface SignupDataRegionsWire {
  /** This cell's region: the only one an academy created here can live in. */
  cellRegion: string;
  /** Show the "where should your data be stored?" choice (flag `tenancy.signup.regionPicker`). */
  pickerEnabled: boolean;
  /**
   * The interim EU entry this cell runs in (ACA-3137: `eu-milan` Milan eu-south-1, `eu-paris` Paris
   * eu-west-3), or null. The console shows where `cellRegion`'s data is hosted from it
   * (`hostedDataRegion`), so an EU cell never reads as Doha.
   */
  cellInterim?: CellInterimWire | null;
}

/**
 * `GET /signup/data-regions` — what the sign-up form needs to offer a data region (ADR 0046):
 * this cell's region and whether the choice is shown. The regions themselves (names, flags,
 * live / coming soon) are the registry the console bundles; only `cellRegion` is selectable.
 */
export const signupDataRegions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/signup/data-regions" },
  async (): Promise<SignupDataRegionsWire> =>
    guard(async () => {
      caller();
      const { on } = await config.capabilityFlag({ key: REGION_PICKER_FLAG });
      const cell = currentRegion();
      return { cellRegion: cell.id, pickerEnabled: on, cellInterim: cell.interim?.key ?? null };
    }),
);

interface CreateAcademyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  sports: string[];
  country: string;
  language: string;
  slug: string;
  /**
   * Where the academy's data is stored (ADR 0046): a region id. Optional — omitted means this
   * cell's region. Any other region, or one that is not live, is refused
   * (`tenancy_data_region_not_served`): a cell never stores another region's academy.
   */
  dataRegion?: string;
  /** Optional ad attribution from the sign-up page; ignored without `advertising: true`. */
  attribution?: SignupAttribution;
  /**
   * Operator-issued invitation code: required while sign-up is by invitation only (the Ops setting
   * `signup.inviteOnly`); optional otherwise (an invite carrying the founding offer still grants it).
   */
  inviteCode?: string;
  /**
   * The language of the DPA the page linked (en | ar; T16): the acceptance records that text's hash.
   * Omitted or any other value: Arabic for an Arabic academy, otherwise English.
   */
  documentLocale?: string;
  userAgent?: Header<"User-Agent">;
}

/** The academy just founded: what the replay store keeps (never a token). */
export interface FoundedAcademyWire {
  tenantId: string;
  slug: string;
  name: string;
  plan: AcademyPlanWire;
  /**
   * The ad conversion's dedupe id (a hash of the tenant id), only when the request carried the
   * visitor's Advertising yes: the sign-up page fires its pixel with the same id, so the ad
   * platform counts the browser and the server event once. Null otherwise.
   */
  conversionEventId: string | null;
}

/**
 * The answer of the three academy-founding endpoints: the academy, and the session's new
 * credential (ACA-2769) after the founder's session entered it, handed on as switch-tenant does.
 */
export interface CreatedAcademyWire extends FoundedAcademyWire {
  /**
   * Always set: a cookie session's new session cookie, or an already-expired cookie of another
   * name when nothing rotated or the caller is not a cookie session. Optional in the type only (the
   * API contract's shapes fit the wire); every answer sets it.
   */
  setCookie?: Header<"Set-Cookie">;
  /**
   * A bearer app's new session token (the phone app, the frozen desktop console); never for a
   * cookie session. The API client hands it to the app's token store; the old token is refused.
   */
  sessionToken?: string;
}

/**
 * The founder's session enters the academy just founded (identity.switchTenant, which checks the
 * membership and replaces the session's token, ACA-2769), and the new credential comes back for the
 * answer. Run LAST, after everything that can fail and outside the replay store, so:
 *   - a founding that fails earlier rotates nothing: the founder keeps the token they had;
 *   - a switch that fails (before or inside identity) never fails the founding that has already
 *     happened: the answer carries no new token and the founder keeps the token they had (the
 *     rotation inside identity hands back its token once the row is written, session-rotation.ts);
 *   - only the credential is taken from the switch's answer, never the rest of it, and nothing
 *     here logs it.
 * A caller without a session (an API key, a JWT minted before `sid`) switches on its next sign-in.
 *
 * @param a - the founder (the caller of the founding endpoint)
 * @param tenantId - the academy just founded (made by this request, never a client's input)
 * @param switchTo - the switch (identity.switchTenant); a test passes its own
 */
export async function enterFoundedAcademy(
  a: Pick<AuthData, "sessionRef">,
  tenantId: string,
  switchTo: (req: {
    idempotencyKey: string;
    tenantId: string;
  }) => Promise<{ setCookie?: string; sessionToken?: string }> = (req) =>
    identity.switchTenant(req),
): Promise<SessionCredential> {
  if (!a.sessionRef) return credentialOf(null);
  try {
    return credentialOf(await switchTo({ idempotencyKey: `signup-${tenantId}`, tenantId }));
  } catch (e) {
    warn("academy founded; the session did not enter it", {
      tenant: tenantId,
      error: e instanceof Error ? e.name : "error",
    });
    return credentialOf(null);
  }
}

/**
 * Found the academy under the request's Idempotency-Key, then enter it on the caller's session
 * (outside the replay store: a token is never kept there). Every founding endpoint answers here.
 *
 * @param a - the founder
 * @param op - the replay store's key: the endpoint's operation and its Idempotency-Key
 * @param found - the founding itself (run once per key; a replay returns its first result)
 */
export async function foundAndEnter(
  a: AuthData,
  op: { idempotencyKey: string },
  found: () => Promise<FoundedAcademyWire>,
): Promise<CreatedAcademyWire> {
  const founded = await idempotent(
    idempotencyStore,
    {
      tenant: null,
      actor: idempotencyActor(a),
      op: `createAcademy:${a.userID}`,
      key: op.idempotencyKey,
    },
    found,
  );
  return { ...founded, ...(await enterFoundedAcademy(a, founded.tenantId)) };
}

export const createAcademy = api(
  // `sensitive`: the answer can carry the founder's new session token (ACA-2769); Encore keeps the
  // request and answer bodies out of its traces.
  { expose: true, auth: true, method: "POST", path: "/signup/academy", sensitive: true },
  async (req: CreateAcademyRequest): Promise<CreatedAcademyWire> =>
    guard(async () => {
      const a = caller();
      const errors = validateAcademySignup(req);
      if (errors.length)
        throw withCode(
          APIError.invalidArgument(errors[0]!.message).withDetails({ fields: errors }),
          "tenancy_invalid_argument",
        );
      return foundAndEnter(a, req, () => founderFlow(a, req));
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
  /** The data region (ADR 0046); omitted = this cell's region. */
  dataRegion?: string;
  attribution?: SignupAttribution;
  /** Operator-issued invitation code; required while sign-up is invite-only. */
  inviteCode?: string;
  /** The language of the DPA the page linked (en | ar); see CreateAcademyRequest. */
  documentLocale?: string;
  userAgent?: string;
}

async function founderFlow(a: AuthData, req: CreateAcademyRequest): Promise<FoundedAcademyWire> {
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
): Promise<FoundedAcademyWire> {
  const account = await identity.accountStatus();
  if (!account.emailVerified)
    throw coded.failedPrecondition(
      "tenancy_verify_your_email_address_first",
      "verify your email address first",
    );
  await hit(signupCounters, opts.userRule, a.userID);
  await hitIp(signupCounters, RULES.academyIp);
  // ADR 0046: refuse another region's academy before anything is held (slug, invite).
  const dataRegion = assertDataRegionServed(req.dataRegion);

  const slug = normalizeWorkspaceSlug(req.slug);
  const free = await slugAvailability(slug);
  if (!free.available)
    throw free.reason === "taken"
      ? withCode(
          APIError.alreadyExists("that address is taken").withDetails({
            fields: [{ field: "slug", message: "taken" }],
          }),
          "tenancy_that_address_is_taken",
        )
      : coded.invalidArgument("tenancy_that_address_cannot_be_used", "that address can't be used");

  const country = req.country as SignupCountry;
  const name = req.name.trim();
  // Invite-only (the Ops setting `signup.inviteOnly`, ACA-2135): the code is consumed once,
  // atomically, before anything is created; it is given back if provisioning fails (nothing exists
  // yet, so a retry with the same code works). With sign-up open a code is optional: one that is
  // given and usable is redeemed (its founding offer, if any, is granted); one that is not is
  // ignored, since nobody needs it to sign up. Only the coded refusal is ignored (ACA-2175): any
  // other failure (a database or network error) fails the sign-up, so a retry still redeems the
  // code and the academy is never founded without its founding grant.
  const invite = (await identity.signupPolicy()).inviteOnly
    ? await redeemAcademyInvite(req.inviteCode, a.userID, account.email)
    : req.inviteCode
      ? await redeemAcademyInvite(req.inviteCode, a.userID, account.email).catch((e: unknown) => {
          if (isInviteRefusal(e)) return null;
          throw e;
        })
      : null;

  // ACA-2161: the founding place is claimed BEFORE the academy exists (no academy named on the grant
  // yet), so a claim that fails leaves nothing half-made: the invite is given back and the founder
  // retries. Provisioning below gives the claimed place back if it fails.
  const terms = await foundingTerms();
  const now = new Date();
  let founding;
  try {
    founding = await foundingOf(a.userID, account.email, invite, opts.organizationId, terms, now);
  } catch (e) {
    if (invite) await releaseAcademyInvite(invite.id);
    throw e;
  }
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
      dataRegion,
      setupMode: true,
      // The founder accepts the DPA for the academy by founding it (the sign-up page says so).
      dpaAcceptance: { version: DPA_VERSION, acceptedBy: a.userID },
    });
  } catch (e) {
    if (founding.claimId) await releaseClaim(founding.claimId);
    if (invite) await releaseAcademyInvite(invite.id);
    // Two founders racing for one slug: the unique index answers for the loser.
    if ((e as { code?: string })?.code === "23505" || /duplicate key/i.test(String(e)))
      throw coded.alreadyExists("tenancy_that_address_is_taken", "that address is taken");
    throw e;
  }
  // L13: the grant made at redemption names its academy at once (L13 re-review), before any other
  // founding write can fail and leave a place held by no academy.
  if (invite?.offer) await attachGrantToTenant(invite.id, t.tenantId);
  // ACA-2135: founding is automatic while places remain, for a new self-serve academy (a new
  // organization; an organization adding another academy is not a new founding academy). The place
  // was claimed above under the offer's lock, the count and the grant in one transaction; it now
  // names its academy.
  if (founding.claimId) await attachClaimToTenant(founding.claimId, t.tenantId);

  // The founder, bound to the new tenant by the server (never by a body).
  const founder = authAs({
    tenantID: t.tenantId,
    userID: a.userID,
    // No `name`: a member's name never rides in AuthData (ACA-2952); callerName reads it.
    grants: [grant("owner", t.rootPath)],
  });
  founder.personID = account.personId;

  const orm = await getOrm();
  // The standard trial's length: the catalogue in force, taken once.
  const cat = await billingCatalogue(now);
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
  // The plan record: a founding academy's free months as a trial on the offer's plan (no card,
  // never read-only inside them); anyone else the standard 15-day trial.
  const trial = founding.offer ? foundingTrial(founding.offer, terms, now) : newTrial(now, cat);
  // T16: the DPA text in the language the founder was shown (the reference English otherwise).
  const dpaLocale =
    req.documentLocale && isLegalLocale(req.documentLocale)
      ? req.documentLocale
      : req.language === "ar"
        ? "ar"
        : "en";
  const founded = await withTenant(orm, { tenantID: t.tenantId }, async (em) => {
    const existing = await em.findOne(TenantPlanRow, {});
    // L13 confirming read: a plan row already made by provisioning still receives the offer, so a
    // granted place never belongs to an academy whose plan does not hold it.
    if (existing && founding.offer) {
      em.assign(existing, trial);
      existing.offer = founding.offer;
      existing.offerGrantedAt = now;
      existing.updatedAt = now;
    }
    if (!existing)
      em.create(TenantPlanRow, {
        tenantId: parseId("tenant", t.tenantId),
        ...trial,
        source: "self_serve",
        // L13 / ACA-2135: the founding offer (from the invite, or claimed at sign-up).
        offer: founding.offer,
        offerGrantedAt: founding.offer ? now : null,
        startedAt: now,
        updatedAt: now,
      });
    await em.flush();
    const node = (
      await saveNode(em, t.tenantId, {
        type: "branch",
        parentId: t.rootScopeId,
        // M15: the first branch carries the academy's own name (the founder renames it later).
        name,
      })
    ).node;
    // BL 14.15: the branch's provisioning run (announce, activate, announce) starts in this commit.
    await startProvisionIn(em, t.tenantId, a.userID, node.id);
    // ACA-1472: a self-serve founder is staff from day one. Their owner grant is made with this
    // academy (the founder's AuthData carries it), so their staff record is made in the same
    // commit: "photo needed" and the staff counts include them at once. ensureOwnStaffRecord finds
    // the record by user, so a retried sign-up or a first photo submit makes no second one.
    if (!opts.organizationId)
      await ensureOwnStaffRecord(
        em,
        founder as Caller,
        { name: await callerName(a), title: "admin", email: null, office: true },
        { staffVerified: true },
      );
    // T16: founding the academy accepts the DPA on its behalf (the page says so); recorded with the
    // other acceptances in the same commit: version, hash, founder, role, time, method `sign_up`.
    const dpa = await insertSignUpDpaAcceptance(em, {
      tenantId: t.tenantId,
      userId: a.userID,
      signerName: await callerName(a),
      signerRole: consoleRoleOf(founder) ?? "owner",
      locale: dpaLocale,
    });
    return { node, dpa };
  });
  const branch = founded.node;
  const signUpDpa = founded.dpa;
  await driveProvision(branch.id);

  await identity.addMembership({
    userId: a.userID,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  if (opts.organizationId) await applyNewAcademyAccess(a, opts.organizationId, t.tenantId);
  else await iam.grantFounder({ authData: founder });

  await recordAudit(founder, t.tenantId, {
    action: "academy.created",
    scopePath: t.rootPath,
    target: { type: "settings", id: `${t.tenantId}:academy`, label: name },
    changes: [
      { field: "slug", after: slug, class: "public" },
      { field: "country", after: country, class: "public" },
      { field: "language", after: req.language, class: "public" },
      { field: "sports", after: req.sports, class: "public" },
      { field: "dataRegion", after: dataRegion, class: "public" },
      { field: "dpaVersionAccepted", after: DPA_VERSION, class: "public" },
    ],
    idempotencyKey: req.idempotencyKey,
  });
  if (signUpDpa)
    await recordAudit(founder, t.tenantId, {
      action: "agreement.accepted",
      scopePath: t.rootPath,
      target: { type: "agreement", id: signUpDpa.id, label: "dpa" },
      // Kind, version, language and hash only: the founder's name stays in the record.
      changes: [
        { field: "kind", after: "dpa", class: "public" },
        { field: "version", after: signUpDpa.version, class: "public" },
        { field: "locale", after: signUpDpa.locale, class: "public" },
        { field: "document_sha256", after: signUpDpa.sha256, class: "public" },
        { field: "order_form", after: false, class: "public" },
        { field: "method", after: "sign_up", class: "public" },
        { field: "authority", after: "console_role", class: "public" },
        { field: "supersedes_version", after: null, class: "public" },
      ],
    });
  // L13 confirming read: the founding audit names the monthly amount the offer gives this academy's
  // market (book and currency), or none when the market has no founding price.
  const offerPrice = founding.offer
    ? await withTenant(orm, { tenantID: t.tenantId }, async (em) =>
        offerPriceFor(
          foundingOffer(founding.offer, terms),
          await pricingQuoteOf(em, await subscriptionRow(em)),
        ),
      )
    : null;
  await recordAudit(founder, t.tenantId, {
    action: "plan.changed",
    scopePath: t.rootPath,
    target: { type: "settings", id: `${t.tenantId}:plan`, label: "Plan" },
    changes: [
      { field: "plan", after: trial.plan, class: "public" },
      { field: "status", after: "trialing", class: "public" },
      { field: "trialEndsAt", after: trial.trialEndsAt.toISOString(), class: "public" },
      // L13 review (finding 3): the founding offer granted, or why it was not granted.
      ...(founding.offer
        ? [{ field: "offer", after: founding.offer, class: "public" as const }]
        : []),
      ...(offerPrice
        ? [
            {
              field: "amountMinor",
              after: offerPrice.monthlyPriceMinor,
              class: "internal" as const,
            },
            { field: "currency", after: offerPrice.currency, class: "public" as const },
          ]
        : []),
      ...(founding.refused
        ? [
            {
              field: "offerNotGranted",
              after: `${founding.refused.key}: ${founding.refused.reason}`,
              class: "public" as const,
            },
          ]
        : []),
    ],
    reason: founding.offer
      ? `Self-serve sign-up: founding academy, ${terms.lockMonths} months free on ${trial.plan}, no card`
      : `Self-serve sign-up: ${cat.trial.days}-day trial`,
  });

  // The session enters the new academy LAST, in the endpoint (foundAndEnter → enterFoundedAcademy):
  // the switch replaces the session's token, so nothing that can fail may run after it (ACA-2769).

  const conversion = signupConversion({
    tenantId: t.tenantId,
    email: account.email,
    occurredAt: now.toISOString(),
    attribution: req.attribution,
    userAgent: req.userAgent,
  });
  // A lost ad conversion never fails a sign-up that has already happened.
  if (conversion)
    await academySignedUp.publish(conversion).catch(() => warn("academy-signed-up not published"));

  await sendWelcome({
    tenantId: t.tenantId,
    academyName: name,
    to: account.email,
    founderName: await callerName(a),
    language: req.language,
    // ACA-2135: a founding academy is told its free months and their end, never "15-day trial".
    foundingUntil: founding.offer ? trial.trialEndsAt.toISOString() : null,
  });

  const plan = await withTenant(orm, { tenantID: t.tenantId }, (em) => planView(em));
  return {
    tenantId: t.tenantId,
    slug,
    name,
    plan,
    conversionEventId: conversion?.eventId ?? null,
  };
}

/**
 * The plan record of a founding academy (ACA-2135): a trial on the offer's plan that runs to the
 * end of its free months, so it is never read-only inside them and no card is asked for at sign-up.
 * The existing trial rule (plans.ts `trialSweep`) applies at its end: without a paid plan the
 * academy is read-only, and nothing is charged.
 */
export function foundingTrial(offer: string, terms: FoundingOffer, now: Date) {
  return {
    plan: (foundingOffer(offer, terms) ?? terms).plan,
    status: "trialing" as const,
    trialEndsAt: offerLockedUntil(terms, now),
    trialNoticeOffset: null,
  };
}

/**
 * The founding offer a new academy holds: the one its invite granted; else, for a self-serve
 * sign-up (a new organization) while places remain, one claimed now (claimFoundingPlace, under
 * the offer's lock). `refused` says why an offer was not granted (the founding audit records it).
 */
async function foundingOf(
  userId: string,
  email: string,
  invite: {
    offer: FoundingOfferKey | null;
    offerRefused: { key: string; reason: OfferGrantRefusal } | null;
  } | null,
  organizationId: string | null,
  terms: FoundingOffer,
  now: Date,
): Promise<{
  offer: FoundingOfferKey | null;
  refused: { key: string; reason: OfferGrantRefusal } | null;
  /** The grant row claimed here (no academy named yet), for `attachClaimToTenant` / `releaseClaim`. */
  claimId: string | null;
}> {
  if (invite?.offer) return { offer: invite.offer, refused: null, claimId: null };
  if (organizationId || !autoFoundingOn(appMeta().environment.type === "test"))
    return { offer: null, refused: invite?.offerRefused ?? null, claimId: null };
  // A local backend only: an e2e journey picked the path for this address (founding-grants.ts).
  const dev = localDevOnly(appMeta().environment) ? takeDevFoundingChoice(email) : null;
  if (dev === false)
    return {
      offer: null,
      refused: { key: FOUNDING_OFFER_KEY, reason: "offer_full" },
      claimId: null,
    };
  const claim = await claimFoundingPlace(
    null,
    userId,
    dev === true ? { ...terms, maxGrants: Number.MAX_SAFE_INTEGER } : terms,
    now,
  );
  return claim.offer
    ? { offer: claim.offer, refused: null, claimId: claim.grantId }
    : { offer: null, refused: { key: FOUNDING_OFFER_KEY, reason: claim.refused }, claimId: null };
}

/** A day in the founder's language for the welcome email ("20 November 2027"); UTC, as stored. */
/** The day in the email locale; a locale without its own welcome copy reads the English copy, so English dates. */
export function welcomeDay(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === "ar" ? "ar" : locale === "ru" ? "ru" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}

export type WelcomeSend = (req: {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}) => Promise<{ status: string }>;

/**
 * The founder's welcome email: next steps (finish setup, import, invite staff) and the console
 * link, which comes from server config (never the request). Academorix-framed: the academy has
 * no members yet. Best effort: a failed send is logged (tenant id and provider status only, never
 * the address) and never fails the sign-up that has already happened.
 */
export async function sendWelcome(
  input: {
    tenantId: string;
    academyName: string;
    to: string;
    founderName: string;
    language: string;
    /** ACA-2135: when a founding academy's free months end (ISO); null on the standard trial. */
    foundingUntil?: string | null;
  },
  send: WelcomeSend = (r) => notifications.sendTransactionalEmail(r),
): Promise<boolean> {
  try {
    const base = envConfig().consoleUrl;
    const locale = emailLocale(input.language);
    const mail = await renderEmail("academy-welcome", {
      academyName: input.academyName,
      founderFirstName: firstNameOf(input.founderName),
      consoleUrl: base,
      setupUrl: `${base}/setup/go-live`,
      importUrl: `${base}/people/athletes/import`,
      inviteStaffUrl: `${base}/people/staff/invite`,
      foundingEndsOn: input.foundingUntil ? welcomeDay(input.foundingUntil, locale) : null,
      locale,
    });
    const r = await send({
      to: input.to,
      ...mail,
      idempotencyKey: `academy-welcome-${input.tenantId}`,
    });
    if (r.status === "sent") return true;
    warn("academy welcome email not sent", { tenant: input.tenantId, status: r.status });
  } catch (e) {
    warn("academy welcome email failed", {
      tenant: input.tenantId,
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
  return false;
}
