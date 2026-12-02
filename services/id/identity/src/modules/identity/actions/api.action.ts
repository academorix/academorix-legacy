import type { IncomingMessage, ServerResponse } from "node:http";

import { normalizeEmail } from "@academorix/identity";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, uuidv7 } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import type { TenancySnapshotWire } from "#lib/contracts/tenancy";
import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit, hitIp, type RateLimitRule } from "#lib/rate-limit";
import { envConfig } from "#lib/env-config";
import {
  expireLegacySessionCookies,
  isSessionRoute,
  legacyCookieExpiries,
} from "../functions/legacy-session-cookie.function";
import { mirrorRetryAfter, stampClientIp } from "../services/auth-rate-limit.service";
import { authDataFor } from "../services/auth.service";
import {
  enabledSocialProviders,
  getAuth,
  isTrustedCallbackURL,
  resetPageURLFor,
} from "../services/better-auth.service";
import { handleOneTimeLink } from "../functions/one-time-links.function";
import { answerTranslated } from "./auth-translate";
import { translatedSessionOf } from "./refresh-token-store";
import { JWT_SHAPE } from "./refresh-token-rule";
import { sessionCredentialGate } from "./session-idle";
import { rotateCallerSession, type RotatedCredential } from "./session-rotation";
import { linkChecks } from "../services/one-time-link-browser.service";
import { familyReturnHeld, heldByAcademy } from "./academy-removal-rule";
import { idempotencyStore, signupAttempts } from "../../../infra/cache";
import {
  CREDENTIAL_REFUSAL,
  isCredentialRoute,
  isImpersonatedRequest,
} from "./impersonation.action";
import { db } from "../../../infra/database";
import { MembershipRow, PersonRow } from "../../../database/entities/entities";
import { activeMembershipsOf, membershipOf, withUser } from "../services/membership-store.service";
import { demoAccountAllowed } from "../../../database/seeders/demo-accounts.seeder";
import { addressHeld } from "./email-change-store";
import { consolePage } from "../services/mailer.service";
import { getOrm } from "../../../database/orm";
import { withSignupAllowed } from "../../signup/services/signup-gate.service";
import { markOwnVerification, purgeUnprovenAccess } from "../services/unproven-access.service";
import {
  queryFields,
  SITE_CALLBACK_REFUSAL,
  SITE_ORIGIN_REFUSAL,
  siteRefusal,
} from "../functions/site-origin-guard.function";
import { sessionIdOf } from "./session-ref";
import { callerName } from "./caller-names";

/**
 * The /auth/* mount (Better Auth with identity's guards in front), exported so a test can serve it
 * on a real HTTP server and send it any header shape (refresh-tokens.test.ts).
 */
export async function serveAuthMount(req: IncomingMessage, resp: ServerResponse): Promise<void> {
  // ACA-2199: a one-time link is never consumed by a GET: the page's button (POST) is the only way.
  // ACA-2233: and a sign-in link a browser asked for is confirmed only by that browser.
  if (
    await handleOneTimeLink(req, resp, {
      isTrustedOrigin: isTrustedCallbackURL,
      links: linkChecks,
      // ACA-2952: Better Auth's built-in reset redirect goes to the sign-in host's page, token in the fragment.
      resetPage: () => resetPageURLFor(null),
    })
  )
    return;
  // Support access (spec 046): an Impersonation Session never changes a credential.
  if (isCredentialRoute(req.url ?? "") && (await isImpersonatedRequest(req.headers))) {
    resp.writeHead(412, { "content-type": "application/json" });
    resp.end(JSON.stringify({ code: "failed_precondition", message: CREDENTIAL_REFUSAL }));
    return;
  }
  // ADR-0021 §4: an academy website is never an Origin of sign-in, nor where one may land
  // (a verification / magic link's `callbackURL`). Bodies are checked by the auth plugin.
  const refused = siteRefusal({
    origin: [req.headers.origin].flat()[0],
    cookie: req.headers.cookie,
    query: queryFields(req.url),
  });
  if (refused) {
    resp.writeHead(403, { "content-type": "application/json" });
    resp.end(
      JSON.stringify({
        code: "permission_denied",
        message: refused === "origin" ? SITE_ORIGIN_REFUSAL : SITE_CALLBACK_REFUSAL,
      }),
    );
    return;
  }
  stampClientIp(req.headers);
  mirrorRetryAfter(resp);
  // A host-only cookie from before the domain-wide one would be read first (see the file).
  if (isSessionRoute(req.url ?? ""))
    expireLegacySessionCookies(resp, legacyCookieExpiries(envConfig().sessionCookieDomain));
  // ACA-2783: a bearer app with a refresh family sends its access JWT; Better Auth gets the
  // session it stands for, server-side (auth-translate.ts). Any other credential is judged on the
  // session Better Auth itself resolves from it: a refresh-bound or idle one is refused before the
  // route runs (session-idle.ts).
  const authorization = [req.headers.authorization].flat()[0];
  const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (bearer && JWT_SHAPE.test(bearer)) {
    const translated = await translatedSessionOf(bearer);
    if (translated) {
      await answerTranslated(req, resp, translated);
      return;
    }
  }
  const gate = await sessionCredentialGate({ authorization, cookie: req.headers.cookie });
  if (gate === "refuse") {
    resp.writeHead(401, { "content-type": "application/json" });
    resp.end(
      JSON.stringify({ code: "unauthenticated", message: "the session ended; sign in again" }),
    );
    return;
  }
  if (gate === "unavailable") {
    resp.writeHead(503, { "content-type": "application/json", "retry-after": "5" });
    resp.end(JSON.stringify({ code: "unavailable", message: "try again in a moment" }));
    return;
  }
  const { toNodeHandler } = await import("better-auth/node");
  await toNodeHandler(getAuth())(req, resp);
}

/** Better Auth, mounted at /auth (sign-in, sign-up, sessions, passkeys, 2FA, magic link, JWKS). */
export const betterAuth = api.raw(
  { expose: true, auth: false, method: "*", path: "/auth/*path", sensitive: true },
  async (req, resp) => serveAuthMount(req, resp),
);

/** `POST /identity/lookup`: per address and per network (hashed keys, `signupAttempts`). */
export const LOOKUP_LIMITS = {
  email: { bucket: "lookup-email", max: 10, windowMs: 60_000 },
  ip: { bucket: "lookup-ip", max: 30, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitRule>;

interface LookupRequest {
  email: string;
}

interface LookupResult {
  email: string;
  methods: string[];
  socialProviders: string[];
  workspaces: {
    tenantId: string;
    slug: string;
    name: string;
    logoUrl: string | null;
    brandColor: string;
    role: string | null;
    lastActiveAt: string | null;
    available: boolean;
  }[];
  audience: string;
  firstName: string | null;
}

/**
 * Identifier-first lookup. Public and rate-limited; the answer has the same shape whether or
 * not the address exists (no enumeration). The real workspace list goes to the inbox.
 */
export const lookup = api(
  { expose: true, sensitive: true, auth: false, method: "POST", path: "/identity/lookup" },
  async (req: LookupRequest): Promise<LookupResult> =>
    guard(async () => {
      const email = normalizeEmail(req.email ?? "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
        throw coded.invalidArgument(
          "identity_enter_valid_email_address",
          "enter a valid email address",
        );
      await hitIp(signupAttempts, LOOKUP_LIMITS.ip);
      await hit(signupAttempts, LOOKUP_LIMITS.email, email);
      const social = enabledSocialProviders();
      return {
        email,
        methods: social.length
          ? ["password", "passkey", "magic_link", "social"]
          : ["password", "passkey", "magic_link"],
        socialProviders: social,
        workspaces: [],
        audience: "unknown",
        firstName: null,
      };
    }),
);

interface SwitchTenantRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** A hint: checked against the caller's memberships. Anything else is not_found. */
  tenantId: string;
}

/** The new tenancy snapshot, and the session's new token (ACA-2769, session-rotation.ts). */
export interface SwitchTenantResponse extends TenancySnapshotWire, RotatedCredential {}

/**
 * Set the session's active tenant after a membership check, and return the new tenancy
 * snapshot. Any tenant the caller is not an active member of answers `not_found`. ACA-2769: the
 * switch replaces the session's token (the answer carries the new one), so a token captured in one
 * academy does not follow the member into the next.
 */
export const switchTenant = api(
  // `sensitive`: the answer carries the session's new token (ACA-2769), also when tenancy's academy
  // founding calls it; Encore keeps the request and answer bodies out of its traces.
  { expose: true, auth: true, method: "POST", path: "/identity/switch-tenant", sensitive: true },
  async (req: SwitchTenantRequest): Promise<SwitchTenantResponse> =>
    guard(async () => {
      const a = caller();
      // A cookie / bearer session, or the mobile app's JWT (its `sid` claim names the session
      // it was minted from). An API key or a JWT without `sid` has no session to switch.
      if (!sessionIdOf(a))
        throw coded.failedPrecondition(
          "identity_switching_needs_session_sign_in_again",
          "switching needs a session; sign in again to get a new token",
        );
      // Authorise before the helper (C-37): a replay never runs the callback.
      // An academy-scope Impersonation Session stays inside its academy (spec 046).
      // The academy in its one spelling (ACA-2769 e1v): the session row keeps that, so a removal
      // finds it whatever capitals the request used.
      const tenantUuid = tryFromPublicId("tenant", req.tenantId);
      const tenantId = tenantUuid ? toPublicId("tenant", tenantUuid) : null;
      if (a.actingFor?.grantScope === "academy" && tenantId !== a.tenantID)
        throw coded.notFound("identity_academy_not_found", "academy not found");
      const m = tenantId ? await membershipOf(a.userID, tenantId) : null;
      if (!m || !tenantId) throw coded.notFound("identity_academy_not_found", "academy not found");
      // ACA-2778: the academy's own sign-in policy (and its organization's single sign-on rule)
      // judges this session before it moves, whatever host it came from. A session it doesn't
      // accept is sent to that academy's sign-in, never moved in silently.
      const next: AuthData = await authDataFor(
        {
          method: a.method,
          userUuid: fromPublicId("user", a.userID),
          name: await callerName(a),
          personID: a.personID,
          sessionID: sessionIdOf(a),
          activeTenantId: tenantId,
          impersonationId: a.actingFor?.sessionID ?? null,
        },
        null,
      );
      if (next.realmSignInRequired)
        throw coded.failedPrecondition(
          "identity_realm_sign_in_required",
          "this academy asks you to sign in its own way first",
        );
      const snapshot = await idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `switchTenant:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          // Only a live session of this user: a JWT can outlive its session (sign-out,
          // revocation) by up to its own lifetime, and then there is nothing to switch.
          const moved = await db.queryRow<{ id: string }>`
            UPDATE session SET "activeTenantId" = ${tenantId}
            WHERE id = ${sessionIdOf(a)} AND "userId" = ${fromPublicId("user", a.userID)}
              AND "expiresAt" > now()
            RETURNING id`;
          if (!moved)
            throw coded.unauthenticated(
              "identity_session_has_ended_sign_in_again",
              "the session has ended; sign in again",
            );
          await withUser(a.userID, (em) =>
            em.nativeUpdate(MembershipRow, { id: m.id }, { lastActiveAt: new Date() }),
          );
          return tenancy.context({ authData: next });
        },
      );
      // Outside the replay store: a token is never kept there.
      return { ...snapshot, ...(await rotateCallerSession(a, "tenant_switch")) };
    }),
);

/** Internal: the caller's active memberships (tenant switcher, tenancy snapshot). */
export const myMemberships = api(
  { expose: false, auth: true, method: "GET", path: "/internal/identity/my-memberships" },
  async (): Promise<{ memberships: { tenantId: string; personas: string[] }[] }> =>
    guard(async () => {
      const a = caller();
      const rows = await activeMembershipsOf(a.userID);
      return {
        memberships: rows.map((m) => ({ tenantId: m.tenantId, personas: [...m.personas] })),
      };
    }),
);

interface AddMembershipRequest {
  userId: string;
  tenantId: string;
  personas: string[];
  /**
   * Default true: the membership is active only if the user's email is verified, else it stays
   * `pending` (inert). Pass false only when the caller already knows who the user is (the
   * signed-in owner/staff, the dev seed).
   */
  requireVerified?: boolean;
  /**
   * The demo / review seed only: restart the member's second-factor grace period (BL 3.1) so the
   * demo staff don't lock themselves out every 14 days. Honoured only for an address of the demo
   * world (`demoAccountAllowed`, which also applies the seed policy); ignored for anyone else.
   */
  restartFactorGrace?: boolean;
  /**
   * An organization's sync (tenancy org-access.ts: single sign-on, SCIM, an organization role or
   * reach change). A membership the academy itself ended (removed the person, or they left:
   * `ended_via = 'academy'`) is then left ended and untouched, and the answer says so
   * (`heldByAcademy`): the organization can't undo the academy's removal (ACA-2773 D2). Anyone
   * else (an invite the academy sent, onboarding) makes the membership active again as before.
   */
  organization?: boolean;
  /**
   * ACA-2769 b1 (SAFEGUARDING): people's family path only. A family-only ask (`personas:
   * ["family"]`) never makes an ended membership (removed, left, deprovisioned) active again,
   * however it came (a sibling's registration, staff linking, an import, a waitlist place, a
   * verified address): the answer is held, with the earlier end's date and category.
   * `readmittedAt` (ISO) is when the person accepted a fresh invite that the academy's staff
   * confirmed after seeing that date and category (people invites.ts); it lets the return through
   * only when it is later than the end. Ignored for every other ask.
   */
  readmittedAt?: string | null;
}

/** The categories an ended membership's cause can take (`memberships.end_cause`, migration 47). */
type MembershipEndCause = "removed" | "left" | "deprovisioned";

/** `addMembership`'s answer. */
interface AddMembershipResponse {
  /** The membership's id. */
  id: string;
  /** Whether it is active now. */
  active: boolean;
  /**
   * The membership stays ended: the academy ended it itself and an organization's sync left it
   * ended (`organization`), or a family-only ask was not a confirmed return (`readmit`).
   */
  heldByAcademy: boolean;
  /** When the held membership ended (ISO); null unless `heldByAcademy`. */
  endedAt: string | null;
  /** Its cause category (never a detail); null unless `heldByAcademy` or unknown. */
  endCause: MembershipEndCause | null;
}

/** A recorded end cause in its category, or null for anything else. */
function endCauseOf(v: string | null | undefined): MembershipEndCause | null {
  return v === "removed" || v === "left" || v === "deprovisioned" ? v : null;
}

/** Whether the user's email is one of the demo / review world's accounts in this environment. */
async function isDemoWorldUser(userUuid: string): Promise<boolean> {
  const row = await db.queryRow<{ email: string }>`SELECT email FROM "user" WHERE id = ${userUuid}`;
  return !!row && demoAccountAllowed(normalizeEmail(row.email));
}

/**
 * Internal: make a user a member of an academy (invites, onboarding, an organization's sync, the
 * dev seed). Idempotent. For an organization's sync, a membership the academy ended stays ended.
 */
export const addMembership = api(
  { expose: false, method: "POST", path: "/internal/identity/memberships" },
  async (req: AddMembershipRequest): Promise<AddMembershipResponse> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      const mustVerify = req.requireVerified !== false;
      const u = mustVerify
        ? await db.queryRow<{ emailVerified: boolean }>`
            SELECT "emailVerified" FROM "user" WHERE id = ${fromPublicId("user", req.userId)}`
        : null;
      const pending = mustVerify && !u?.emailVerified;
      const restartGrace =
        req.restartFactorGrace === true &&
        (await isDemoWorldUser(fromPublicId("user", req.userId)));
      return withUser(req.userId, async (em) => {
        await em.execute("select set_config('app.tenant_id', ?, true)", [
          fromPublicId("tenant", req.tenantId),
        ]);
        const existing = await em.findOne(MembershipRow, {
          userId: req.userId as never,
          tenantId: req.tenantId as never,
        });
        if (existing) {
          const facts = {
            status: existing.status,
            endedVia: existing.endedVia ?? null,
            endedAt: existing.endedAt ? new Date(existing.endedAt) : null,
          };
          const readmittedAt = req.readmittedAt ? new Date(req.readmittedAt) : null;
          const held = {
            id: existing.id,
            active: false,
            heldByAcademy: true,
            endedAt: existing.endedAt ? new Date(existing.endedAt).toISOString() : null,
            endCause: endCauseOf(existing.endCause),
          };
          // ACA-2773 D2: the academy removed the person (or they left); their organization's sync
          // does not bring them back. Only the academy does, through an invite.
          if (req.organization === true && heldByAcademy(facts)) return held;
          // ACA-2769 b1: a guardian whose access ended comes back as family only through a fresh
          // invite staff confirmed; nothing else on the family path reactivates the membership.
          if (
            req.organization !== true &&
            familyReturnHeld(
              facts,
              req.personas,
              readmittedAt && !Number.isNaN(readmittedAt.getTime()) ? readmittedAt : null,
            )
          )
            return held;
          existing.personas = [...new Set([...existing.personas, ...req.personas])];
          if (!pending) {
            existing.status = "active";
            // ACA-2773: a person invited back after a removal starts afresh (migration 47).
            existing.endedAt = null;
            existing.endedBy = null;
            existing.endCause = null;
            existing.endedVia = null;
          }
          // Cleared, not stamped: the next check that finds the policy applying starts a fresh one.
          if (restartGrace) existing.factorGraceStartedAt = null;
          await em.flush();
          return {
            id: existing.id,
            active: existing.status === "active",
            heldByAcademy: false,
            endedAt: null,
            endCause: null,
          };
        }
        const row = em.create(MembershipRow, {
          id: newPublicId("tenantMember"),
          tenantId: req.tenantId as never,
          userId: req.userId as never,
          personas: req.personas,
          // `pending` is inert: every membership read filters status = 'active'.
          status: pending ? "pending" : "active",
          lastActiveAt: null,
          createdAt: new Date(),
          endedAt: null,
          endedBy: null,
          endCause: null,
          endedVia: null,
        });
        await em.flush();
        return {
          id: row.id,
          active: !pending,
          heldByAcademy: false,
          endedAt: null,
          endCause: null,
        };
      });
    }),
);

/** Internal: drop a still-`pending` membership (the unverified invitee has no child left here). */
export const removePendingMembership = api(
  { expose: false, method: "DELETE", path: "/internal/identity/memberships/pending" },
  async (req: { userId: string; tenantId: string }): Promise<void> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      await withUser(req.userId, async (em) => {
        await em.execute("select set_config('app.tenant_id', ?, true)", [
          fromPublicId("tenant", req.tenantId),
        ]);
        await em.nativeDelete(MembershipRow, {
          userId: req.userId as never,
          tenantId: req.tenantId as never,
          status: "pending",
        });
      });
    }),
);

interface CreateUserRequest {
  email: string;
  name: string;
  /** A password for the account; null creates a passwordless account (magic link / passkey). */
  password?: string | null;
  givenName: string;
  familyName: string;
  /**
   * Default true (dev seed, own account). An address typed by staff (a guardian invite) passes
   * false: the account stays unverified and gets a verification email.
   */
  verified?: boolean;
  /**
   * Default true. With `verified: false` and no password the account is mailed a verification
   * link; an invitation whose own email is the one that matters (staff invite, academy invite)
   * passes false, so the invitee gets no second, confusing message. They verify by signing in
   * with a magic link.
   */
  sendVerification?: boolean;
}

/**
 * ACA-2771: the one answer for an address held for an account's undo (email-change-store.ts). It names
 * no account and no change: the caller learns only that the address can't take a new account now.
 */
const ADDRESS_HELD = () =>
  coded.failedPrecondition(
    "identity_email_address_held",
    "This address can't be used right now. Try again in a few days, or use another address.",
  );

/** Internal: create a user + person (the dev seed; invites). Idempotent on email. */
export const createUser = api(
  { expose: false, method: "POST", path: "/internal/identity/users", sensitive: true },
  async (req: CreateUserRequest): Promise<{ userId: string; personId: string }> =>
    guard(async () => {
      const email = normalizeEmail(req.email);
      // ACA-2777: an address that is a merged account's alias (90 days, migration 56) reaches the
      // account it was merged into: the invite lands there, never on a new account.
      const found = await db.queryRow<{
        id: string;
        personId: string | null;
        emailVerified: boolean;
      }>`
        SELECT id, "personId", "emailVerified" FROM (
          SELECT id, "personId", "emailVerified", 0 AS rank FROM "user" WHERE email = ${email}
          UNION ALL
          SELECT u.id, u."personId", u."emailVerified", 1 AS rank
            FROM email_aliases a JOIN "user" u ON u.id = a.user_id
           WHERE a.address = ${email} AND a.expires_at > now() AND u.merged_into IS NULL
        ) found ORDER BY rank LIMIT 1`;
      // ACA-2771: an address held for another account's undo is never a new account's, on either path
      // below (the passwordless insert skips Better Auth's create hook). Every invite (staff, academy,
      // guardian, organization), SSO sign-in and SCIM come here, and an account made on the address
      // would make the owner's "This wasn't me" fail. No race: until a change commits, the lookup
      // above finds the account that had the address; the same commit writes the hold, so "no
      // account" here means the hold is already visible.
      if (!found && (await addressHeld(email))) throw ADDRESS_HELD();
      // An account that exists but was never verified may have been made by someone else with a
      // password of their own (wherever sign-up is open, ACA-2430). An invite proves nothing about who made it,
      // and the invitee confirms the address next (their own link, or by us), so nothing from before
      // may survive: purged here, BEFORE the early return below, so an unverified account that
      // already has a person is purged too.
      if (found && !found.emailVerified) await purgeUnprovenAccess(found.id);
      if (found?.personId)
        return { userId: toPublicId("user", found.id), personId: found.personId };
      let uuid = found?.id;
      // true only when THIS call made the account with this password (the caller's own, not an
      // earlier stranger's): marking it verified below must not purge it.
      let madeWithPassword = false;
      if (!uuid && req.password) {
        // Internal (invites, dev seed): an invitation is the one way in while sign-up is closed.
        const password = req.password; // narrowed here; the closure below would lose it
        const r = await withSignupAllowed(() =>
          getAuth().api.signUpEmail({ body: { email, name: req.name, password } }),
        );
        uuid = r.user.id;
        madeWithPassword = true;
      } else if (!uuid) {
        // Passwordless: the account signs in with a magic link or a passkey.
        uuid = uuidv7();
        await db.exec`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
                      VALUES (${uuid}, ${req.name}, ${email}, ${req.verified !== false}, now(), now())`;
      }
      const orm = await getOrm();
      // guard-queries: global persons are global by design (identity)
      const person = await orm.em.fork().transactional(async (em) => {
        const p = em.create(PersonRow, {
          id: newPublicId("person"),
          givenName: req.givenName,
          familyName: req.familyName,
          createdAt: new Date(),
        });
        await em.flush();
        return p;
      });
      if (req.verified === false) {
        await db.exec`UPDATE "user" SET "personId" = ${person.id} WHERE id = ${uuid}`;
        // A password sign-up already mailed the link; a passwordless account needs one.
        if (!req.password && req.sendVerification !== false)
          await getAuth()
            .api.sendVerificationEmail({ body: { email, callbackURL: consolePage("/") } })
            .catch(() => undefined);
      } else {
        // The account this call just made with its own password is its own proof; anything older
        // is purged by the trigger on the write below (unproven-access.ts).
        if (madeWithPassword) await markOwnVerification(uuid);
        await db.exec`UPDATE "user" SET "emailVerified" = true, "personId" = ${person.id} WHERE id = ${uuid}`;
      }
      return { userId: toPublicId("user", uuid), personId: person.id };
    }),
);
