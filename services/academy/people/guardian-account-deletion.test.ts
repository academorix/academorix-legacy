/**
 * @file guardian-account-deletion.test.ts
 * @description ACA-2769 c1 (SAFEGUARDING, CTO ruling 1 Dec 2026): account deletion with guardian
 * links. The account deletion (identity `requestDeletion` → `endAccountAccess` → `endAccess` in
 * every academy) and the guardian-removal links (people `endGuardianLinks`) meet in one request:
 *   - a guardian of two children in two academies asks for deletion: no error anywhere in endAccess,
 *     every link ends with the cause `account_deleted` (its own category), the return hold opens in
 *     both academies, the grants and the memberships end, and every live pickup code the person
 *     issued is cancelled (ids only in the audit);
 *   - the erase cron (the backstop) runs endAccess again: the SAME link records stay, no second end,
 *     no second audit;
 *   - the person comes back as a NEW account with the same address (after the erase): no links, no
 *     grants; a re-link waits (`pending_claim`) and its invite awaits readmission; accepting it
 *     before staff confirm is refused; the confirmation shows "account deleted" and a date only;
 *     once staff confirm (audited) and the person accepts, the link is active and grants return.
 *   - (cv) the new account is invited as an adult athlete's own login: the deleted account's hold is
 *     carried by the address before the check, so the acceptance is refused (value-free not_found).
 * Runtime: Encore test (people + identity + iam + safety, real handlers and RLS). Run under the
 * suite lock.
 */
import { randomUUID } from "node:crypto";

import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, people } from "~encore/clients";

import { auditRecorded } from "../../platform/audit/events";
import { GuardianLinkRow } from "./entities";
import { onAccountErased } from "./member-erasure";
import { getOrm } from "./orm";
import { ownLoginGate } from "./own-login-gate";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "./testing";

const identityDb = SQLDatabase.named("identity");
const safetyDb = SQLDatabase.named("safety");

describe("account deletion with guardian links (ACA-2769 c1)", () => {
  let A: TestWorld;
  let B: TestWorld;

  const wasOwnLogin = ownLoginGate.flag;
  beforeAll(async () => {
    ownLoginGate.flag = async () => true;
    A = await buildTestWorld("gda");
    B = await buildTestWorld("gdb");
  });
  afterAll(() => {
    ownLoginGate.flag = wasOwnLogin;
  });

  /** A child of 9 in world `w` whose only guardian is `address` (staff-typed: an invite is made). */
  const childIn = (w: TestWorld, address: string) =>
    people.createAthlete(
      draft(w.teams.u10.id, {
        guardians: [
          { firstName: "Mona", lastName: "Nasser", email: address, relationship: "mother" },
        ],
        documents: [],
      }) as never,
      { authData: w.frontDesk },
    );

  const linksOf = async (w: TestWorld, userId: string) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(GuardianLinkRow, { userId: userId as never }),
    );

  const grantsOf = async (w: TestWorld, userId: string) =>
    (await iam.resolve({ userID: userId, tenantID: w.tenantId })).grants;

  const membershipOf = async (w: TestWorld, userId: string) =>
    (await identityDb.queryRow<{ status: string; end_cause: string | null }>`
        SELECT status, end_cause FROM memberships
         WHERE user_id = ${fromPublicId("user", userId)}
           AND tenant_id = ${fromPublicId("tenant", w.tenantId)}`) ?? null;

  const holdsOf = async (w: TestWorld, userId: string) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute<{ open: boolean; end_cause: string; keyed: boolean }[]>(
        `SELECT cleared_at IS NULL AS open, end_cause, address_key IS NOT NULL AS keyed
           FROM guardian_return_holds WHERE user_id = ?::uuid`,
        [fromPublicId("user", userId)],
      ),
    );

  /** A live pickup code issued by `userId` for `athleteId` in world `w` (safety's own row). */
  async function liveCode(w: TestWorld, userId: string, athleteId: string): Promise<string> {
    const id = randomUUID();
    const tx = await safetyDb.begin();
    try {
      await tx.exec`SELECT set_config('app.tenant_id', ${fromPublicId("tenant", w.tenantId)}, true)`;
      await tx.exec`
        INSERT INTO pickup_codes (id, tenant_id, athlete_id, code_hash, code_hint, issued_by,
                                  issued_at, expires_at)
        VALUES (${id}::uuid, ${fromPublicId("tenant", w.tenantId)}::uuid,
                ${fromPublicId("athlete", athleteId)}::uuid, ${`test-${id}`}, '42',
                ${fromPublicId("user", userId)}::uuid, now(), now() + interval '2 hours')`;
      await tx.commit();
    } catch (e) {
      await tx.rollback();
      throw e;
    }
    return id;
  }

  async function codeCancelled(w: TestWorld, id: string): Promise<boolean> {
    const tx = await safetyDb.begin();
    try {
      await tx.exec`SELECT set_config('app.tenant_id', ${fromPublicId("tenant", w.tenantId)}, true)`;
      const row = await tx.queryRow<{ cancelled: boolean }>`
        SELECT cancelled_at IS NOT NULL AS cancelled FROM pickup_codes WHERE id = ${id}::uuid`;
      await tx.commit();
      return row?.cancelled === true;
    } catch (e) {
      await tx.rollback();
      throw e;
    }
  }

  /** Every audit entry published while `fn` runs (the bus is not reached). */
  async function audited<T>(fn: () => Promise<T>) {
    const spy = vi.spyOn(auditRecorded, "publish").mockResolvedValue("msg");
    try {
      const out = await fn();
      return { out, entries: spy.mock.calls.map((c) => c[0]) };
    } finally {
      spy.mockRestore();
    }
  }

  it("a guardian of two children in two academies deletes their account: links end, holds open, codes cancelled; the erase changes nothing more; a new account with the same address waits for staff", async () => {
    const address = `gad.${letters(8)}@example.com`;
    const inA = await childIn(A, address);
    const userId = inA.guardians[0]!.userId;
    const inB = await childIn(B, address);
    expect(inB.guardians[0]!.userId).toBe(userId);
    await A.claim(userId);
    await B.claim(userId);
    for (const w of [A, B])
      await vi.waitFor(async () => expect(await grantsOf(w, userId)).not.toEqual([]), {
        timeout: 15_000,
      });
    const codeA = await liveCode(A, userId, inA.athlete.id);
    const codeB = await liveCode(B, userId, inB.athlete.id);
    // Another guardian's code in A stays live.
    const otherCode = await liveCode(A, A.coachUserId, inA.athlete.id);

    // The deletion: no error anywhere in endAccess, in either academy.
    const { entries } = await audited(() =>
      identity.requestDeletion({ idempotencyKey: idem() }, { authData: A.guardianAuth(userId) }),
    );

    for (const [w, child] of [
      [A, inA],
      [B, inB],
    ] as const) {
      const links = await linksOf(w, userId);
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({
        athleteId: child.athlete.id,
        status: "ended",
        endCause: "account_deleted",
        isPrimary: false,
      });
      expect(await holdsOf(w, userId)).toEqual([
        { open: true, end_cause: "account_deleted", keyed: true },
      ]);
      expect(await grantsOf(w, userId)).toEqual([]);
      expect(await membershipOf(w, userId)).toMatchObject({
        status: "left",
        end_cause: "account_deleted",
      });
    }
    expect(await codeCancelled(A, codeA)).toBe(true);
    expect(await codeCancelled(B, codeB)).toBe(true);
    expect(await codeCancelled(A, otherCode)).toBe(false);

    // Audited by id and category: two link ends, two code cancellations; no address, no code hint.
    const actions = entries.map((e) => e.action);
    expect(actions.filter((x) => x === "guardian_link.ended")).toHaveLength(2);
    expect(actions.filter((x) => x === "pickup_code.cancelled")).toHaveLength(2);
    expect(JSON.stringify(entries)).not.toContain(address);
    for (const e of entries.filter((x) => x.action === "pickup_code.cancelled"))
      expect(e.target.label).toBeNull();

    // The erase (the backstop) runs endAccess again, and people's erasure clears the contact copy:
    // the SAME link records, no second end, no second audit of either.
    const before = (await linksOf(A, userId)).map((l) => [l.athleteId, l.endedAt?.getTime()]);
    await identityDb.exec`
      UPDATE "user" SET "deletion_requested_at" = now() - interval '29 days'
       WHERE id = ${fromPublicId("user", userId)}`;
    const erase = await audited(async () => {
      await identity.eraseDeletedAccounts();
      await onAccountErased({ version: 1, userId });
    });
    const erased = await identityDb.queryRow<{ erased_at: Date | null }>`
      SELECT "erased_at" FROM "user" WHERE id = ${fromPublicId("user", userId)}`;
    expect(erased?.erased_at).not.toBeNull();
    expect((await linksOf(A, userId)).map((l) => [l.athleteId, l.endedAt?.getTime()])).toEqual(
      before,
    );
    expect(erase.entries.map((e) => e.action)).not.toContain("guardian_link.ended");
    expect(erase.entries.map((e) => e.action)).not.toContain("pickup_code.cancelled");
    expect(await holdsOf(A, userId)).toEqual([
      { open: true, end_cause: "account_deleted", keyed: true },
    ]);

    // The person comes back as a new account with the same address: nothing of the old one.
    const sibling = await childIn(A, address);
    const fresh = sibling.guardians[0]!.userId;
    expect(fresh).not.toBe(userId);
    expect(await grantsOf(A, fresh)).toEqual([]);
    expect(await holdsOf(A, fresh)).toEqual([
      { open: true, end_cause: "account_deleted", keyed: false },
    ]);
    const freshLinks = await linksOf(A, fresh);
    expect(
      freshLinks.filter((l) => l.status === "active" || l.status === "pending_confirmation"),
    ).toEqual([]);
    expect(freshLinks.find((l) => l.athleteId === sibling.athlete.id)?.status).toBe(
      "pending_claim",
    );
    // Staff re-linking the first child: it waits too.
    await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: inA.athlete.id,
        guardian: { userId: fresh } as never,
        relationship: "mother",
      },
      { authData: A.frontDesk },
    );
    expect((await linksOf(A, fresh)).find((l) => l.athleteId === inA.athlete.id)?.status).toBe(
      "pending_claim",
    );

    // The invite waits for staff; accepting it first is refused.
    const inviteId = (
      await people.athleteInvites({ athleteId: sibling.athlete.id }, { authData: A.frontDesk })
    ).guardians[0]!.invite!.id;
    const waiting = await people.guardianReturn({ id: inviteId }, { authData: A.frontDesk });
    expect(waiting.status).toBe("awaiting_readmission");
    expect(waiting.earlierEnd.category).toBe("account_deleted");
    expect(Object.keys(waiting.earlierEnd).sort()).toEqual(["category", "on"]);
    await identityDb.exec`
      UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", fresh)}`;
    await expect(
      people.acceptFamilyInvite(
        { id: inviteId, idempotencyKey: idem() },
        { authData: A.guardianAuth(fresh) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await grantsOf(A, fresh)).toEqual([]);

    // Staff confirm (audited: who, no detail); the person accepts: active, grants back.
    const confirmed = await audited(() =>
      people.confirmGuardianReturn(
        { id: inviteId, idempotencyKey: idem() },
        { authData: A.frontDesk },
      ),
    );
    const readmitted = confirmed.entries.filter(
      (e) => e.action === "family_invite.readmission_confirmed",
    );
    expect(readmitted).toHaveLength(1);
    expect(readmitted[0]!.actor.userId).toBe(A.frontDesk.userID);
    expect(JSON.stringify(readmitted[0]!.changes)).not.toMatch(/account_deleted|deleted/);
    await people.acceptFamilyInvite(
      { id: inviteId, idempotencyKey: idem() },
      { authData: A.guardianAuth(fresh) },
    );
    expect((await linksOf(A, fresh)).find((l) => l.athleteId === sibling.athlete.id)?.status).toBe(
      "active",
    );
    await vi.waitFor(async () => expect(await grantsOf(A, fresh)).not.toEqual([]), {
      timeout: 15_000,
    });
    // B never saw the new account: its hold on the old one stays open.
    expect(await holdsOf(B, userId)).toEqual([
      { open: true, end_cause: "account_deleted", keyed: true },
    ]);
  });

  it("cv: a new account with a deleted guardian's address can't come back as an athlete's own login", async () => {
    const address = `gad.${letters(8)}@example.com`;
    const child = await childIn(A, address);
    const userId = child.guardians[0]!.userId;
    await A.claim(userId);
    await identity.requestDeletion(
      { idempotencyKey: idem() },
      { authData: A.guardianAuth(userId) },
    );
    await identityDb.exec`
      UPDATE "user" SET "deletion_requested_at" = now() - interval '29 days'
       WHERE id = ${fromPublicId("user", userId)}`;
    await identity.eraseDeletedAccounts();
    await onAccountErased({ version: 1, userId });

    // An adult athlete whose own-login invite goes to the deleted guardian's address: a NEW account
    // (the erase freed the address), with no guardian row here for saveGuardian to carry the hold.
    const dateOfBirth = `${new Date().getUTCFullYear() - 20}-01-01`;
    const adult = await people.createAthlete(
      draft(A.teams.u10.id, {
        athlete: { firstName: "Sami", lastName: `Own${letters()}`, dateOfBirth, gender: "male" },
        documents: [],
      }) as never,
      { authData: A.frontDesk },
    );
    const sent = await people.inviteAthleteOwnLogin(
      { idempotencyKey: idem(), athleteId: adult.athlete.id, email: address },
      { authData: A.owner },
    );
    const row = await identityDb.queryRow<{ id: string }>`
      SELECT id FROM "user" WHERE lower(email) = ${address} AND "erased_at" IS NULL`;
    const fresh = toPublicId("user", row!.id);
    expect(fresh).not.toBe(userId);
    await identityDb.exec`
      UPDATE "user" SET "emailVerified" = true WHERE id = ${row!.id}`;
    await expect(
      people.acceptFamilyInvite(
        { id: sent.inviteId, idempotencyKey: idem(), dateOfBirth },
        { authData: A.guardianAuth(fresh) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await grantsOf(A, fresh)).toEqual([]);
    expect((await membershipOf(A, fresh))?.status ?? null).not.toBe("active");
  });

  it("accepts account_deleted as a cause; a repeat ends nothing and cancels nothing", async () => {
    const address = `gad.${letters(8)}@example.com`;
    const child = await childIn(A, address);
    const userId = child.guardians[0]!.userId;
    await A.claim(userId);
    expect(
      await people.endGuardianLinks(
        { subjectUserId: userId, cause: "account_deleted" },
        { authData: A.owner },
      ),
    ).toEqual({ linksEnded: 1 });
    expect(
      await people.endGuardianLinks(
        { subjectUserId: userId, cause: "account_deleted" },
        { authData: A.owner },
      ),
    ).toEqual({ linksEnded: 0 });
  });
});
