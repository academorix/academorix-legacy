/**
 * ACA-2769: an account deletion ends the person's access to every academy, through the real
 * handlers, RLS and the authHandler:
 *
 *   - a non-owner with API keys in two academies asks for deletion: both keys are refused at once,
 *     both memberships end (`left`, cause `account_deleted`), their grants and sessions are gone,
 *     and the audit names neither the person nor their keys;
 *   - a key another member made in the same academy keeps working;
 *   - the erase cron is the backstop: an account marked for deletion with a live membership and key
 *     (the request's own step missed them) has its key refused at the door before the cron runs,
 *     and its membership ended and key revoked by the cron, and it stays refused after the erase;
 *   - the academy's only owner is still refused deletion, and their key and membership stay.
 */

import { randomBytes } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { OWNER_DELETION_REFUSED } from "../../account/actions/account-deletion.action";
import { eraseDeletedAccounts } from "../../account/actions/account-erase-job.action";
import { resolveAuth } from "../services/auth.service";
import { completeStepUp } from "../../../__tests__/step-up/testing";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { withUser } from "../services/membership-store.service";
import { getOrm } from "../../../database/orm";
import { sessionRotationGate } from "../actions/session-rotation";

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

/*
 * ACA-3565 (CTO option (a), 3 Dec): with `security.stepUpPolicy` on, making an API key is the
 * always-asked `apiAccess` act, which claims the proof identity's step-up ledger holds, so the key's
 * maker confirms for real on their own session (`completeStepUp`, identity's shared test helper).
 */

/* A role given marks the member's sessions for a new token (session-rotation.ts); off here, as in
 * academy-removal.test.ts, so a switch keeps its token. */
const rotationFlag = sessionRotationGate.flag;
beforeAll(() => {
  sessionRotationGate.flag = async () => false;
});
afterAll(() => {
  sessionRotationGate.flag = rotationFlag;
});

async function person(tag: string, name = `${tag} Person`) {
  const email = `${testSlug(tag)}@example.test`;
  const u = await identity.createUser({
    email,
    name,
    password,
    givenName: tag,
    familyName: "Person",
  });
  return { userId: u.userId, email, name };
}

/** An academy made the way a founder makes one: its owner holds a real `owner` grant. */
async function academy(tag: string) {
  const owner = await person(`${tag}o`);
  const made = await tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: `Academy ${tag}`,
      sports: ["football"],
      country: "AE",
      language: "en",
      slug: testSlug(tag),
    },
    { authData: authAs({ tenantID: null, userID: owner.userId, name: tag }) },
  );
  const root = await tenancy.rootScope({ authData: authAs({ tenantID: made.tenantId }) });
  // Server-built and named (a fixed label): the step-up rule (step-up-rule.ts stepUpCallerKind)
  // reads it as the server's own AuthData, so giving admin through it passes as before the
  // always-asked privilegedRole act (ACA-3565). Unnamed, a member's id reads as delegated.
  const ownerAuth = authAs({
    tenantID: made.tenantId,
    userID: owner.userId,
    name: "Test owner",
    grants: [grant("owner", root.path)],
  });
  return { tenantId: made.tenantId, root, owner, ownerAuth };
}

type Academy = Awaited<ReturnType<typeof academy>>;

/** Make `p` a member of the academy with `role` on its root. */
async function join(a: Academy, p: { userId: string }, role: string) {
  await identity.addMembership({ userId: p.userId, tenantId: a.tenantId, personas: [] });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: p.userId, role, scopeId: a.root.id },
    { authData: a.ownerAuth },
  );
}

/** Sign in with the password and switch into `tenantId`: the session's AuthData. */
async function sessionIn(email: string, tenantId: string) {
  const { token: signInToken } = await getAuth().api.signInEmail({ body: { email, password } });
  const signedIn = await resolveAuth({ authorization: `Bearer ${signInToken}` });
  const switched = await identity.switchTenant(
    { idempotencyKey: idem(), tenantId },
    { authData: signedIn },
  );
  const token = switched.sessionToken ?? signInToken;
  return { token, auth: await resolveAuth({ authorization: `Bearer ${token}` }) };
}

/** A read-only API key made by `email` in `tenantId`: its secret. */
async function keyOf(email: string, tenantId: string, name: string): Promise<string> {
  const s = await sessionIn(email, tenantId);
  const key = await identity.createApiKey(
    { idempotencyKey: idem(), name, permissions: { athletes: "full" } },
    { authData: await completeStepUp(s.auth, { password }) },
  );
  return key.secret;
}

/** The academy a key acts in, or the refusal's code. */
async function keyAnswer(secret: string): Promise<string | null> {
  try {
    return (await resolveAuth({ authorization: `Bearer ${secret}` })).tenantID;
  } catch (e) {
    return `refused:${(e as { code?: string }).code ?? "error"}`;
  }
}

/** The person's membership rows (their own, through RLS). */
async function membershipsOf(userId: string) {
  return withUser(userId, (em) =>
    em.execute<
      { tenant_id: string; status: string; end_cause: string | null; ended_via: string | null }[]
    >(
      `SELECT tenant_id::text AS tenant_id, status, end_cause, ended_via FROM memberships
        WHERE user_id = ?::uuid`,
      [fromPublicId("user", userId)],
    ),
  );
}

/** The person's API keys in one academy (RLS: that academy). */
async function keysOf(tenantId: string, userId: string) {
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ revoked_at: Date | null; revoked_by: string | null }[]>(
      `SELECT revoked_at, revoked_by FROM api_keys WHERE created_by = ?::text`,
      [fromPublicId("user", userId)],
    ),
  );
}

const sessionsOf = async (userId: string) =>
  (await db.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${fromPublicId("user", userId)}`)!.n;

describe("account deletion ends access (ACA-2769)", () => {
  let A: Academy;
  let B: Academy;

  beforeAll(async () => {
    A = await academy("ada");
    B = await academy("adb");
  });

  it("a non-owner's keys stop at once, in every academy; another member's key works on", async () => {
    const leaver = await person("adl", `Delia ${testSlug("name")}`);
    await join(A, leaver, "admin");
    await join(B, leaver, "admin");
    const other = await person("adx");
    await join(A, other, "admin");

    const keyName = `Leaver sync ${testSlug("k")}`;
    const keyA = await keyOf(leaver.email, A.tenantId, keyName);
    const keyB = await keyOf(leaver.email, B.tenantId, keyName);
    const otherKey = await keyOf(other.email, A.tenantId, "Other sync");
    expect(await keyAnswer(keyA)).toBe(A.tenantId);
    expect(await keyAnswer(keyB)).toBe(B.tenantId);

    const me = (await sessionIn(leaver.email, A.tenantId)).auth;
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      await identity.requestDeletion({ idempotencyKey: idem() }, { authData: me });

      // Both keys are refused at once; the other member's key is untouched.
      expect(await keyAnswer(keyA)).toBe("refused:unauthenticated");
      expect(await keyAnswer(keyB)).toBe("refused:unauthenticated");
      expect(await keyAnswer(otherKey)).toBe(A.tenantId);

      // Revoked on the row too, by the person themself.
      for (const t of [A, B]) {
        const rows = await keysOf(t.tenantId, leaver.userId);
        expect(rows).toHaveLength(1);
        expect(rows[0]!.revoked_at).not.toBeNull();
        expect(rows[0]!.revoked_by).toBe(fromPublicId("user", leaver.userId));
      }
      expect((await keysOf(A.tenantId, other.userId))[0]!.revoked_at).toBeNull();

      // Every membership ended, by the academy (an organization's sync can't bring it back).
      const ms = await membershipsOf(leaver.userId);
      expect(ms).toHaveLength(2);
      for (const m of ms)
        expect(m).toMatchObject({
          status: "left",
          end_cause: "account_deleted",
          ended_via: "academy",
        });

      // Grants and sessions are gone.
      for (const t of [A, B])
        expect((await iam.resolve({ userID: leaver.userId, tenantID: t.tenantId })).grants).toEqual(
          [],
        );
      expect(await sessionsOf(leaver.userId)).toBe(0);

      // The audit records the ends by id, and names neither the person nor their keys.
      const published = JSON.stringify(spy.mock.calls);
      expect(published).toContain("academy_member.account_deleted");
      expect(published).toContain("api_key.revoked");
      expect(published).not.toContain(leaver.name);
      expect(published).not.toContain(leaver.email);
      expect(published).not.toContain(keyName);
    } finally {
      spy.mockRestore();
    }

    // A repeat changes nothing and is answered as before.
    await expect(
      identity.requestDeletion({ idempotencyKey: idem() }, { authData: me }),
    ).resolves.toBeFalsy();
    expect(await keyAnswer(otherKey)).toBe(A.tenantId);
  });

  it("the erase cron is the backstop: a key it finds live is refused before and after", async () => {
    const p = await person("ade");
    await join(A, p, "admin");
    const key = await keyOf(p.email, A.tenantId, "Erase sync");
    expect(await keyAnswer(key)).toBe(A.tenantId);

    // Marked for deletion 29 days ago without the request's own step (as if it had failed): the
    // membership and the key are still live on their rows.
    await db.exec`
      UPDATE "user" SET "deletion_requested_at" = now() - interval '29 days'
      WHERE id = ${fromPublicId("user", p.userId)}`;
    expect((await membershipsOf(p.userId))[0]).toMatchObject({ status: "active" });
    expect((await keysOf(A.tenantId, p.userId))[0]!.revoked_at).toBeNull();

    // The door refuses it already: its creator asked for deletion (api-key-lookup.ts).
    expect(await keyAnswer(key)).toBe("refused:unauthenticated");

    await eraseDeletedAccounts();

    const erased = await db.queryRow<{ erased_at: Date | null }>`
      SELECT "erased_at" FROM "user" WHERE id = ${fromPublicId("user", p.userId)}`;
    expect(erased?.erased_at).not.toBeNull();
    expect((await membershipsOf(p.userId))[0]).toMatchObject({
      status: "left",
      end_cause: "account_deleted",
    });
    expect((await keysOf(A.tenantId, p.userId))[0]!.revoked_at).not.toBeNull();
    expect((await iam.resolve({ userID: p.userId, tenantID: A.tenantId })).grants).toEqual([]);
    expect(await keyAnswer(key)).toBe("refused:unauthenticated");

    // A second run changes nothing for it.
    await eraseDeletedAccounts();
    expect(await keyAnswer(key)).toBe("refused:unauthenticated");
  });

  it("an erased account's key is refused even if its row was never revoked", async () => {
    const p = await person("adz");
    await join(A, p, "admin");
    const key = await keyOf(p.email, A.tenantId, "Erased sync");
    await db.exec`
      UPDATE "user" SET "erased_at" = now() WHERE id = ${fromPublicId("user", p.userId)}`;
    expect(await keyAnswer(key)).toBe("refused:unauthenticated");
  });

  it("the academy's only owner is still refused deletion; their key and membership stay", async () => {
    const C = await academy("adc");
    const key = await keyOf(C.owner.email, C.tenantId, "Owner sync");
    const me = (await sessionIn(C.owner.email, C.tenantId)).auth;
    await expect(
      identity.requestDeletion({ idempotencyKey: idem() }, { authData: me }),
    ).rejects.toMatchObject({ code: "failed_precondition", message: OWNER_DELETION_REFUSED });
    expect(await keyAnswer(key)).toBe(C.tenantId);
    expect((await membershipsOf(C.owner.userId))[0]).toMatchObject({ status: "active" });
  });
});
