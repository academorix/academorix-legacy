import { normalizeEmail } from "@academorix/identity";
import { fromPublicId, newPublicId, toPublicId, uuidv7 } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import type { TenancySnapshotWire } from "../../lib/contracts/tenancy";
import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { readWithRetry } from "../../lib/internal-call";
import { hit, hitIp, type RateLimitRule } from "../../lib/rate-limit";
import { mirrorRetryAfter, stampClientIp } from "./auth-rate-limit";
import { authDataFor } from "./auth";
import { enabledSocialProviders, getAuth } from "./better-auth";
import { idempotencyStore, signupAttempts } from "./cache";
import { CREDENTIAL_REFUSAL, isCredentialRoute, isImpersonatedRequest } from "./impersonation";
import { db } from "./db";
import { MembershipRow, PersonRow } from "./entities";
import { activeMembershipsOf, membershipOf, withUser } from "./membership-store";
import { consolePage } from "./mailer";
import { getOrm } from "./orm";

/** Better Auth, mounted at /auth (sign-in, sign-up, sessions, passkeys, 2FA, magic link, JWKS). */
export const betterAuth = api.raw(
  { expose: true, auth: false, method: "*", path: "/auth/*path", sensitive: true },
  async (req, resp) => {
    // Support access (spec 046): an Impersonation Session never changes a credential.
    if (isCredentialRoute(req.url ?? "") && (await isImpersonatedRequest(req.headers))) {
      resp.writeHead(412, { "content-type": "application/json" });
      resp.end(JSON.stringify({ code: "failed_precondition", message: CREDENTIAL_REFUSAL }));
      return;
    }
    stampClientIp(req.headers);
    mirrorRetryAfter(resp);
    const { toNodeHandler } = await import("better-auth/node");
    await toNodeHandler(getAuth())(req, resp);
  },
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

interface SignInOptions {
  methods: string[];
  socialProviders: string[];
}

/** What this environment offers: the same for every address (a provider shows only when configured). */
function offeredSignIn(): SignInOptions {
  const social = enabledSocialProviders();
  return {
    methods: social.length
      ? ["password", "passkey", "magic_link", "social"]
      : ["password", "passkey", "magic_link"],
    socialProviders: social,
  };
}

/**
 * `POST /identity/sign-in-options` (CON-001): the providers and methods for the first sign-in
 * screen, before any email is typed. Public; it names no account, so it needs no limit.
 */
export const signInOptions = api(
  { expose: true, auth: false, method: "POST", path: "/identity/sign-in-options" },
  async (): Promise<SignInOptions> => guard(async () => offeredSignIn()),
);

/**
 * Identifier-first lookup. Public and rate-limited; the answer has the same shape whether or
 * not the address exists (no enumeration). Academies are never listed before sign-in: the
 * console lists them once the account is signed in (CON-007).
 */
export const lookup = api(
  { expose: true, auth: false, method: "POST", path: "/identity/lookup" },
  async (req: LookupRequest): Promise<LookupResult> =>
    guard(async () => {
      const email = normalizeEmail(req.email ?? "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
        throw APIError.invalidArgument("enter a valid email address");
      await hitIp(signupAttempts, LOOKUP_LIMITS.ip);
      await hit(signupAttempts, LOOKUP_LIMITS.email, email);
      return {
        email,
        ...offeredSignIn(),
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

/**
 * Set the session's active tenant after a membership check, and return the new tenancy
 * snapshot. Any tenant the caller is not an active member of answers `not_found`.
 */
export const switchTenant = api(
  { expose: true, auth: true, method: "POST", path: "/identity/switch-tenant" },
  async (req: SwitchTenantRequest): Promise<TenancySnapshotWire> =>
    guard(async () => {
      const a = caller();
      // A cookie / bearer session, or the mobile app's JWT (its `sid` claim names the session
      // it was minted from). An API key or a JWT without `sid` has no session to switch.
      if (!a.sessionID)
        throw APIError.failedPrecondition(
          "switching needs a session; sign in again to get a new token",
        );
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `switchTenant:${a.userID}`, key: req.idempotencyKey },
        async () => {
          // An academy-scope Impersonation Session stays inside its academy (spec 046).
          if (a.actingFor?.grantScope === "academy" && req.tenantId !== a.tenantID)
            throw APIError.notFound("academy not found");
          const m = req.tenantId.startsWith("ten_")
            ? await membershipOf(a.userID, req.tenantId)
            : null;
          if (!m) throw APIError.notFound("academy not found");
          // Only a live session of this user: a JWT can outlive its session (sign-out,
          // revocation) by up to its own lifetime, and then there is nothing to switch.
          const moved = await db.queryRow<{ id: string }>`
            UPDATE session SET "activeTenantId" = ${req.tenantId}
            WHERE id = ${a.sessionID} AND "userId" = ${fromPublicId("user", a.userID)}
              AND "expiresAt" > now()
            RETURNING id`;
          if (!moved) throw APIError.unauthenticated("the session has ended; sign in again");
          await withUser(a.userID, (em) =>
            em.nativeUpdate(MembershipRow, { id: m.id }, { lastActiveAt: new Date() }),
          );
          const next: AuthData = await authDataFor(
            {
              method: a.method,
              userUuid: fromPublicId("user", a.userID),
              name: a.displayName,
              personID: a.personID,
              sessionID: a.sessionID,
              activeTenantId: req.tenantId,
              impersonationId: a.actingFor?.sessionID ?? null,
            },
            null,
          );
          return readWithRetry(() => tenancy.context({ authData: next }));
        },
      );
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
}

/** Internal: make a user a member of an academy (invites, onboarding, the dev seed). Idempotent. */
export const addMembership = api(
  { expose: false, method: "POST", path: "/internal/identity/memberships" },
  async (req: AddMembershipRequest): Promise<{ id: string; active: boolean }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      const mustVerify = req.requireVerified !== false;
      const u = mustVerify
        ? await db.queryRow<{ emailVerified: boolean }>`
            SELECT "emailVerified" FROM "user" WHERE id = ${fromPublicId("user", req.userId)}`
        : null;
      const pending = mustVerify && !u?.emailVerified;
      return withUser(req.userId, async (em) => {
        await em.execute("select set_config('app.tenant_id', ?, true)", [
          fromPublicId("tenant", req.tenantId),
        ]);
        const existing = await em.findOne(MembershipRow, {
          userId: req.userId as never,
          tenantId: req.tenantId as never,
        });
        if (existing) {
          existing.personas = [...new Set([...existing.personas, ...req.personas])];
          if (!pending) existing.status = "active";
          await em.flush();
          return { id: existing.id, active: existing.status === "active" };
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
        });
        await em.flush();
        return { id: row.id, active: !pending };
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
   * Default true. An unverified passwordless account is mailed a verification link; a caller that
   * holds the academy in setup mode passes false so nobody is emailed before go-live (CON-044).
   */
  sendVerification?: boolean;
}

/** Internal: create a user + person (the dev seed; invites). Idempotent on email. */
export const createUser = api(
  { expose: false, method: "POST", path: "/internal/identity/users" },
  async (req: CreateUserRequest): Promise<{ userId: string; personId: string }> =>
    guard(async () => {
      const email = normalizeEmail(req.email);
      const found = await db.queryRow<{ id: string; personId: string | null }>`
        SELECT id, "personId" FROM "user" WHERE email = ${email}`;
      if (found?.personId)
        return { userId: toPublicId("user", found.id), personId: found.personId };
      let uuid = found?.id;
      if (!uuid && req.password) {
        const r = await getAuth().api.signUpEmail({
          body: { email, name: req.name, password: req.password },
        });
        uuid = r.user.id;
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
        await db.exec`UPDATE "user" SET "emailVerified" = true, "personId" = ${person.id} WHERE id = ${uuid}`;
      }
      return { userId: toPublicId("user", uuid), personId: person.id };
    }),
);
