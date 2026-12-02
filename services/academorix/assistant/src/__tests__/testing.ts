import { identity, support } from "~encore/clients";

import type { ActingFor, AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../platform/service-kit/testing";
import { operatorWithCapabilities } from "../../../../platform/support/src/contracts/testing/test-world";

/*
 * A REAL Impersonation Session (spec 046) for the Assistant's "never while acting" tests (ACA-3085).
 *
 * Every tenant service mounts the impersonation guard: before an endpoint runs, it records the
 * request in the Support Service (`support.beginImpersonatedRequest`) and answers `unavailable`
 * when that fails (spec 046 section 4.5). A made-up `actingFor` (grant `sag_test`, session `ims_test`)
 * therefore never reaches the endpoint: the guard stops it, and a test that expects the endpoint's
 * own refusal (`assistant_channel_link_not_while_acting`, `permission_denied`) can't pass.
 *
 * This opens the session the way the Support Service's own tests do (platform/ai
 * provider-health-endpoint.test.ts): the academy's owner grants support access through
 * `support.createGrant`, a roster operator enters it through `support.enterGrant`, and the acting
 * context is read back from `support.impersonationContext` exactly as the authHandler resolves it.
 * Tests only; never imported by a handler.
 */

export interface SupportSession {
  /** The member the session acts as, carrying the real `actingFor` (what the authHandler hands a request). */
  acting: AuthData;
  /** The real `actingFor` of the session. */
  actingFor: ActingFor;
  /** The session's id (`ims_…`). */
  sessionId: string;
  /** The roster operator who entered the session, signed in with a fresh second factor. */
  operator: AuthData;
  /** Ends the session (call in a `finally` or `afterAll`). */
  end: () => Promise<void>;
}

/**
 * Opens a real support session inside `academy` and returns the member it acts as. `member` is the
 * person's AuthData the test already uses (a guardian, a coach, a console user): the session acts as
 * a real user of the same academy, and that AuthData keeps its grants and its session, with the real
 * user id and the real `actingFor` added.
 */
export async function openSupportSession(
  academy: { tenantId: string; rootPath: string },
  member: AuthData,
): Promise<SupportSession> {
  // A real user and membership: identity mints the session's token only for a member of the academy.
  const u = await identity.createUser({
    email: `${testSlug("act")}@example.test`,
    name: "Sara Parent",
    password: null,
    givenName: "Sara",
    familyName: "Parent",
  });
  await identity.addMembership({
    userId: u.userId,
    tenantId: academy.tenantId,
    personas: ["staff"],
    requireVerified: false,
  });
  // The academy's owner consents to support access (only an owner at the academy's root may).
  const owner = authAs({
    tenantID: academy.tenantId,
    userID: u.userId,
    name: "Sara Parent",
    grants: [grant("owner", academy.rootPath)],
  });
  const g = await support.createGrant(
    {
      idempotencyKey: idem(),
      scope: "academy",
      hours: 1,
      reason: "Assistant test: a support session acting for the member",
    },
    { authData: owner },
  );
  const operator = await operatorWithCapabilities(["support"]);
  const entered = await support.enterGrant(
    { id: g.id, idempotencyKey: idem() },
    { authData: operator },
  );
  const ctx = await support.impersonationContext({ impersonationId: entered.sessionId });
  if (!ctx.active || !ctx.actingFor) throw new Error("the support session did not open");
  const actingFor = ctx.actingFor as ActingFor;
  return {
    acting: { ...member, userID: u.userId, actingFor },
    actingFor,
    sessionId: entered.sessionId,
    operator,
    end: async () => {
      await support.exitSession({ id: entered.sessionId }, { authData: operator });
    },
  };
}
