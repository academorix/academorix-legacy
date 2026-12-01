import { fromPublicId, withTenant } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { config, iam, people, settings, tenancy } from "~encore/clients";

import { verifyReplyTo } from "#lib/reply-to-testing";
import { replyToFor } from "../../../../platform/notifications/src/modules/providers/functions/email.function";
import { envConfig } from "#lib/env-config";
import { fakeEmail } from "../../../../platform/notifications/src/modules/providers/functions/fake-email.function";
import { FamilyInviteRow } from "../database/entities/entities";
import { devInviteToken, PREVIEW_MOVED } from "../modules/family_invites/actions/invites.action";
import { getOrm } from "../database/orm";
import { quickAddGuardian } from "../modules/athletes/actions/quick-add.action";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "./testing";

const identityDb = SQLDatabase.named("identity");

/*
 * Spec 052 (apps/academorix/docs/src/internal/specs/052-athlete-invite/plan.md, Tests): a staff-typed guardian gets nothing
 * until they claim; accept is idempotent and claims siblings; decline revokes and drops the
 * links; a foreign account, an expired or a revoked invite is not_found; resend kills the old
 * token; another tenant gets not_found; RLS on `family_invites` is fail-closed. Plus quick-add.
 */
describe("family invites", () => {
  let A: TestWorld;
  let B: TestWorld;

  const verify = (userId: string) =>
    identityDb.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", userId)}`;
  const email = () => `fam.${letters(8)}@example.com`;

  /** A child of 9 on U10 whose only guardian is `address` (staff-typed → pending_claim). */
  const childOf = async (address: string) =>
    people.createAthlete(
      draft(A.teams.u10.id, {
        guardians: [
          { firstName: "Mona", lastName: "Nasser", email: address, relationship: "mother" },
        ],
        documents: [],
      }) as never,
      { authData: A.frontDesk },
    );

  const openInvite = async (userId: string) => {
    const { invites } = await people.myFamilyInvites({ authData: A.guardianAuth(userId) });
    return invites.find((i) => i.tenantId === A.tenantId);
  };

  const sees = async (userId: string, athleteId: string) =>
    // The family read is the profile; getAthlete is the console page (staff and coaches only).
    people.athleteProfile({ id: athleteId }, { authData: A.guardianAuth(userId) }).then(
      () => true,
      (e: { code?: string }) => {
        expect(e.code).toBe("not_found");
        return false;
      },
    );

  beforeAll(async () => {
    A = await buildTestWorld("fi");
    B = await buildTestWorld("fj");
  });

  it("pending: no family read and no guardian grant", async () => {
    const r = await childOf(email());
    const userId = r.guardians[0]!.userId;
    expect(await sees(userId, r.athlete.id)).toBe(false);
    expect((await iam.resolve({ userID: userId, tenantID: A.tenantId })).grants).toEqual([]);
    const state = await people.athleteInvites(
      { athleteId: r.athlete.id },
      { authData: A.frontDesk },
    );
    expect(state.guardians[0]).toMatchObject({ userId, linkStatus: "pending_claim" });
    expect(state.guardians[0]!.invite?.status).toBe("sent");
  });

  it("accept is idempotent and claims siblings on one invite", async () => {
    const address = email();
    const first = await childOf(address);
    const second = await childOf(address);
    const userId = first.guardians[0]!.userId;
    expect(second.guardians[0]!.userId).toBe(userId);
    const inv = (await openInvite(userId))!;
    expect(inv.childCount).toBe(2); // one email per family, not per child
    await verify(userId);
    const authData = A.guardianAuth(userId);
    const key = idem();
    const a1 = await people.acceptFamilyInvite(
      { id: inv.inviteId, idempotencyKey: key },
      { authData },
    );
    const a2 = await people.acceptFamilyInvite(
      { id: inv.inviteId, idempotencyKey: key },
      { authData },
    );
    expect(a2).toEqual(a1);
    expect(a1.status).toBe("active");
    expect([...a1.athleteIds].sort()).toEqual([first.athlete.id, second.athlete.id].sort());
    expect(await sees(userId, first.athlete.id)).toBe(true);
    expect(await sees(userId, second.athlete.id)).toBe(true);
    // A new key on an accepted invite answers the same, without a second claim.
    const a3 = await people.acceptFamilyInvite(
      { id: inv.inviteId, idempotencyKey: idem() },
      { authData },
    );
    expect(a3.status).toBe("active");
  });

  it("suspended: the family read stops, reactivate restores it", async () => {
    const r = await childOf(email());
    const userId = r.guardians[0]!.userId;
    await A.claim(userId);
    expect(await sees(userId, r.athlete.id)).toBe(true);
    await people.suspendGuardianLink(
      { idempotencyKey: idem(), athleteId: r.athlete.id, userId, reason: "custody dispute" },
      { authData: A.owner },
    );
    expect(await sees(userId, r.athlete.id)).toBe(false);
    // Community reads this to drop a link safety's copy still holds (PR 874 finding 11).
    const rel = await people.relationships({ authData: A.guardianAuth(userId) });
    expect(rel.childIds).not.toContain(r.athlete.id);
    expect(rel.inactiveChildIds).toContain(r.athlete.id);
    await people.reactivateGuardianLink(
      { idempotencyKey: idem(), athleteId: r.athlete.id, userId },
      { authData: A.owner },
    );
    expect(await sees(userId, r.athlete.id)).toBe(true);
    const back = await people.relationships({ authData: A.guardianAuth(userId) });
    expect(back.childIds).toContain(r.athlete.id);
    expect(back.inactiveChildIds).not.toContain(r.athlete.id);
  });

  it("decline revokes the invite and removes the pending link", async () => {
    const r = await childOf(email());
    const userId = r.guardians[0]!.userId;
    const inv = (await openInvite(userId))!;
    const authData = A.guardianAuth(userId);
    expect(
      await people.declineFamilyInvite({ id: inv.inviteId, idempotencyKey: idem() }, { authData }),
    ).toEqual({ declined: true });
    const state = await people.athleteInvites(
      { athleteId: r.athlete.id },
      { authData: A.frontDesk },
    );
    expect(state.guardians.map((g) => g.userId)).not.toContain(userId);
    await expect(
      people.acceptFamilyInvite({ id: inv.inviteId, idempotencyKey: idem() }, { authData }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await openInvite(userId)).toBeUndefined();
  });

  it("a foreign account accepting is not_found", async () => {
    const r = await childOf(email());
    const inv = (await openInvite(r.guardians[0]!.userId))!;
    const stranger = (await childOf(email())).guardians[0]!.userId;
    await expect(
      people.acceptFamilyInvite(
        { id: inv.inviteId, idempotencyKey: idem() },
        { authData: A.guardianAuth(stranger) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a revoked invite is not_found", async () => {
    const r = await childOf(email());
    const userId = r.guardians[0]!.userId;
    const inv = (await openInvite(userId))!;
    await people.revokeFamilyInvite(
      { id: inv.inviteId, idempotencyKey: idem() },
      { authData: A.frontDesk },
    );
    await expect(
      people.acceptFamilyInvite(
        { id: inv.inviteId, idempotencyKey: idem() },
        { authData: A.guardianAuth(userId) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("an expired invite is not_found (accept and preview)", async () => {
    const r = await childOf(email());
    const userId = r.guardians[0]!.userId;
    const inv = (await openInvite(userId))!;
    const token = devInviteToken(inv.inviteId)!;
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.nativeUpdate(FamilyInviteRow, { id: inv.inviteId as never }, { expiresAt: new Date(0) }),
    );
    await expect(people.previewFamilyInvite({ token })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      people.acceptFamilyInvite(
        { id: inv.inviteId, idempotencyKey: idem() },
        { authData: A.guardianAuth(userId) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("resend: the old token stops working, the new one previews", async () => {
    const r = await childOf(email());
    const inv = (await openInvite(r.guardians[0]!.userId))!;
    const old = devInviteToken(inv.inviteId)!;
    expect((await people.previewFamilyInvite({ token: old })).inviteId).toBe(inv.inviteId);
    await people.resendFamilyInvite(
      { id: inv.inviteId, idempotencyKey: idem() },
      { authData: A.frontDesk },
    );
    const fresh = devInviteToken(inv.inviteId)!;
    expect(fresh).not.toBe(old);
    await expect(people.previewFamilyInvite({ token: old })).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await people.previewFamilyInvite({ token: fresh })).inviteId).toBe(inv.inviteId);
  });

  it("ACA-2952 R1: the legacy GET answers the preview only while identity.appLinksInFragment is off, then a hint, never the data", async () => {
    const r = await childOf(email());
    const inv = (await openInvite(r.guardians[0]!.userId))!;
    const token = devInviteToken(inv.inviteId)!;
    // The body form is the one every current client calls.
    expect((await people.previewFamilyInvite({ token })).inviteId).toBe(inv.inviteId);
    const flag = vi.spyOn(config, "platformCapabilityFlag");
    try {
      flag.mockResolvedValue({ on: false, source: "store" });
      expect((await people.previewFamilyInviteByPath({ token })).inviteId).toBe(inv.inviteId);
      flag.mockResolvedValue({ on: true, source: "store" });
      const refused = await people.previewFamilyInviteByPath({ token }).then(
        (v) => ({ answered: v }),
        (e: unknown) => ({ error: e as { code?: string; message?: string } }),
      );
      expect(refused).not.toHaveProperty("answered");
      expect((refused as { error: { code?: string } }).error.code).toBe("failed_precondition");
      expect(String((refused as { error: { message?: string } }).error.message)).toContain(
        PREVIEW_MOVED,
      );
      // The hint names nothing of the invite.
      expect(JSON.stringify(refused)).not.toContain(inv.inviteId);
    } finally {
      flag.mockRestore();
    }
  });

  it("the invite email is academy mail: the academy sender class (ACA-2163)", async () => {
    const r = await childOf(email());
    const inv = (await openInvite(r.guardians[0]!.userId))!;
    const mail = fakeEmail();
    try {
      await people.resendFamilyInvite(
        { id: inv.inviteId, idempotencyKey: idem() },
        { authData: A.frontDesk },
      );
      const sent = mail.sent().filter((m) => m.text.includes("/join"));
      expect(sent).toHaveLength(1);
      // Dropping `sender` would send it from the root domain like a sign-in email.
      expect(sent[0]!.sender).toBe("academy");
      // No verified reply-to yet: none is set, so the root fallback applies.
      expect(sent[0]!.replyTo).toBeUndefined();
      expect(replyToFor(sent[0]!)).toBe(envConfig().email.from.account);
    } finally {
      mail.restore();
    }
  });

  it("the invite email replies to the academy's verified reply-to (ACA-2163)", async () => {
    await verifyReplyTo({ settings, tenancy }, A.owner, "office@lions.example");
    const r = await childOf(email());
    const inv = (await openInvite(r.guardians[0]!.userId))!;
    const mail = fakeEmail();
    try {
      await people.resendFamilyInvite(
        { id: inv.inviteId, idempotencyKey: idem() },
        { authData: A.frontDesk },
      );
      const sent = mail.sent().filter((m) => m.text.includes("/join"));
      expect(sent).toHaveLength(1);
      expect(sent[0]!.replyTo).toBe("office@lions.example");
      expect(replyToFor(sent[0]!)).toBe("office@lions.example");
    } finally {
      mail.restore();
    }
  });

  it("cross-tenant: B gets not_found for A's invites", async () => {
    const r = await childOf(email());
    const inv = (await openInvite(r.guardians[0]!.userId))!;
    for (const call of [
      () =>
        people.resendFamilyInvite(
          { id: inv.inviteId, idempotencyKey: idem() },
          { authData: B.owner },
        ),
      () =>
        people.revokeFamilyInvite(
          { id: inv.inviteId, idempotencyKey: idem() },
          { authData: B.owner },
        ),
      () => people.athleteInvites({ athleteId: r.athlete.id }, { authData: B.owner }),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
    const chase = await people.familiesToChase({ authData: B.owner });
    expect(chase.invites.map((i) => i.id)).not.toContain(inv.inviteId);
  });

  it("RLS fail-closed: family_invites without withTenant is zero rows", async () => {
    const rows = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute(`SELECT count(*)::int AS n FROM family_invites`);
    expect(rows[0]?.n).toBe(0);
  });

  describe("quick-add", () => {
    it("child + DOB + one email → athlete, pending_claim link, invite", async () => {
      const r = await people.quickAddAthlete(
        {
          idempotencyKey: idem(),
          athlete: {
            firstName: "Sara",
            lastName: `Haddad${letters()}`,
            dateOfBirth: "2016-05-04",
            gender: "female",
          },
          guardian: { email: `Rana.H2@Example.com` },
        },
        { authData: A.frontDesk },
      );
      expect(r.enrollment).toBeNull();
      const userId = r.guardians[0]!.userId;
      const state = await people.athleteInvites(
        { athleteId: r.athlete.id },
        { authData: A.frontDesk },
      );
      expect(state.guardians[0]).toMatchObject({ userId, linkStatus: "pending_claim" });
      expect(state.guardians[0]!.invite?.guardianEmail).toBe("rana.h2@example.com");
      expect(await sees(userId, r.athlete.id)).toBe(false);
    });

    it("is idempotent per key", async () => {
      const body = {
        idempotencyKey: idem(),
        athlete: {
          firstName: "Omar",
          lastName: `Haddad${letters()}`,
          dateOfBirth: "2016-01-02",
          gender: "male",
        },
        guardian: { email: email(), firstName: "Rana", lastName: "Haddad" },
      };
      const a = await people.quickAddAthlete(body, { authData: A.frontDesk });
      const b = await people.quickAddAthlete(body, { authData: A.frontDesk });
      expect(b.athlete.id).toBe(a.athlete.id);
    });

    it("needs athletes.create and a valid email", async () => {
      const body = {
        idempotencyKey: idem(),
        athlete: {
          firstName: "Lea",
          lastName: "Haddad",
          dateOfBirth: "2016-01-02",
          gender: "female",
        },
        guardian: { email: "not-an-email" },
      };
      await expect(people.quickAddAthlete(body, { authData: A.frontDesk })).rejects.toMatchObject({
        code: "invalid_argument",
      });
      await expect(
        people.quickAddAthlete(
          { ...body, idempotencyKey: idem(), guardian: { email: email() } },
          { authData: A.finance },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
    });

    it("names the contact from the address and the child's surname when not typed", () => {
      const g = quickAddGuardian({
        athlete: {
          firstName: "Sara",
          lastName: "Haddad",
          dateOfBirth: "2016-05-04",
          gender: "female",
        },
        guardian: { email: " Rana.H2@Example.com " },
      });
      expect(g).toMatchObject({
        email: "rana.h2@example.com",
        firstName: "rana h",
        lastName: "Haddad",
        relationship: "guardian",
        isPrimary: true,
      });
      expect(
        quickAddGuardian({
          athlete: { firstName: "S", lastName: "H", dateOfBirth: "2016-05-04", gender: "female" },
          guardian: { email: "123@example.com" },
        }).firstName,
      ).toBe("");
    });
  });
});
