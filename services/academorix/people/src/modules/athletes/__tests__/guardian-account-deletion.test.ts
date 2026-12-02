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
 *   - (k1) the address key: a keyed HMAC written once with a 12-month expiry (never moved by a repeat
 *     or a re-open); an expired key holds no one, a live one does; the daily purge clears only expired
 *     keys and a second run clears nothing; a rotation still matches under the previous base and
 *     re-keys the hold, and with the previous base gone nothing matches; a CONFIRMED re-link closes
 *     the hold and clears the key at once (the deleted account's hold too), a DECLINED one (the invite
 *     revoked, or the person declining it) keeps the hold and its key.
 * Runtime: Encore test (people + identity + iam + safety, real handlers and RLS). Run under the
 * suite lock.
 */
import { createHash, randomUUID } from "node:crypto";

import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, people } from "~encore/clients";

import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { GuardianLinkRow } from "../../../database/entities/entities";
import { onAccountErased } from "../../guardians/listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import { ownLoginGate } from "../actions/own-login-gate";
import {
  guardianReturnKeysOf,
  setAddressKeyBasesForTest,
} from "../actions/return-hold-address-key";
import {
  purgeExpiredAddressKeys,
  purgeExpiredAddressKeysOf,
} from "../actions/return-hold-address-key-purge";
import { deriveAddressKey } from "../actions/return-hold-address-key-rule";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";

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
    // k2 ADDITIONS (2): the category word only (for the DSL's readmission view), never a detail.
    expect(readmitted[0]!.changes.map((c) => c.field)).toEqual(["status", "category"]);
    expect(readmitted[0]!.changes.find((c) => c.field === "category")?.after).toBe(
      "account_deleted",
    );
    expect(readmitted[0]!.reason).toBeNull();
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
    // k1 ADDITION 2 (a): the confirmed return closed the hold and cleared the key at once, on the
    // new account's hold and on the deleted account's hold the address matched.
    expect(await holdsOf(A, fresh)).toEqual([
      { open: false, end_cause: "account_deleted", keyed: false },
    ]);
    expect(await holdsOf(A, userId)).toEqual([
      { open: false, end_cause: "account_deleted", keyed: false },
    ]);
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
  describe("the address key (ACA-2769 k1)", () => {
    const BASE_A = "base-a-for-tests-only";
    const BASE_B = "base-b-for-tests-only";
    afterEach(() => setAddressKeyBasesForTest(null));

    /** The raw key columns of one hold in A (the test reads them; no answer ever carries them). */
    const keyOf = async (userUuid: string) =>
      (
        await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
          em.execute<
            {
              address_key: string | null;
              address_key_version: number | null;
              expires_ok: boolean | null;
              expires_set: boolean;
            }[]
          >(
            `SELECT address_key, address_key_version,
                    address_key_expires_at = ended_at + interval '12 months' AS expires_ok,
                    address_key_expires_at IS NOT NULL AS expires_set
               FROM guardian_return_holds WHERE user_id = ?::uuid`,
            [userUuid],
          ),
        )
      )[0];

    /** An open hold in A of a deleted account keyed by `address`, expiring in `days` (< 0: expired). */
    async function heldAddress(address: string, days: number): Promise<string> {
      const userUuid = randomUUID();
      const [k] = guardianReturnKeysOf(A.tenantId, address);
      await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute(
          `INSERT INTO guardian_return_holds
                  (tenant_id, user_id, ended_at, end_cause, address_key, address_key_version,
                   address_key_expires_at)
           VALUES (?::uuid, ?::uuid, now() - interval '1 day', 'account_deleted', ?, ?,
                   now() + make_interval(days => ?))`,
          [fromPublicId("tenant", A.tenantId), userUuid, k!.key, k!.version, days],
        ),
      );
      return userUuid;
    }

    /** A new account for `address`, written as a guardian in A (the carry runs before any link). */
    const newGuardian = async (address: string) => (await childIn(A, address)).guardians[0]!.userId;

    it("is a keyed HMAC written once with a 12-month expiry; a repeat or a re-open never moves it", async () => {
      const address = `gak.${letters(8)}@example.com`;
      const child = await childIn(A, address);
      const userId = child.guardians[0]!.userId;
      const userUuid = fromPublicId("user", userId);
      await A.claim(userId);
      await people.endGuardianLinks(
        { subjectUserId: userId, cause: "account_deleted" },
        { authData: A.owner },
      );
      const first = await keyOf(userUuid);
      const [k] = guardianReturnKeysOf(A.tenantId, address);
      expect(first).toMatchObject({
        address_key: k!.key,
        address_key_version: k!.version,
        expires_ok: true,
      });
      expect(first!.address_key).not.toBe(
        createHash("sha256")
          .update(`${fromPublicId("tenant", A.tenantId)}:${address}`)
          .digest("hex"),
      );
      const expiry = async () =>
        withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
          em.execute<{ e: string }[]>(
            `SELECT address_key_expires_at::text AS e FROM guardian_return_holds
              WHERE user_id = ?::uuid`,
            [userUuid],
          ),
        );
      const before = await expiry();
      // A repeat (the erase backstop) and a re-open after a closed hold leave the expiry as it was.
      await people.endGuardianLinks(
        { subjectUserId: userId, cause: "account_deleted" },
        { authData: A.owner },
      );
      await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute(`UPDATE guardian_return_holds SET cleared_at = now() WHERE user_id = ?::uuid`, [
          userUuid,
        ]),
      );
      await people.endGuardianLinks(
        { subjectUserId: userId, cause: "account_deleted" },
        { authData: A.owner },
      );
      expect(await expiry()).toEqual(before);
    });

    it("an expired key holds no one; a live one holds the new account before any link", async () => {
      const expired = `gak.${letters(8)}@example.com`;
      await heldAddress(expired, -1);
      expect(await holdsOf(A, await newGuardian(expired))).toEqual([]);

      const live = `gak.${letters(8)}@example.com`;
      await heldAddress(live, 30);
      const fresh = await newGuardian(live);
      expect(await holdsOf(A, fresh)).toEqual([
        { open: true, end_cause: "account_deleted", keyed: false },
      ]);
      expect(
        (await linksOf(A, fresh)).filter(
          (l) => l.status === "active" || l.status === "pending_confirmation",
        ),
      ).toEqual([]);
    });

    it("the purge clears only expired keys (the hold stays) and a second run clears nothing", async () => {
      const gone = await heldAddress(`gak.${letters(8)}@example.com`, -2);
      const kept = await heldAddress(`gak.${letters(8)}@example.com`, 30);
      const keptBefore = await keyOf(kept);
      const run = await purgeExpiredAddressKeys();
      expect(run.cleared).toBeGreaterThanOrEqual(1);
      expect(await keyOf(gone)).toMatchObject({
        address_key: null,
        address_key_version: null,
        expires_set: true,
      });
      expect(await keyOf(kept)).toEqual(keptBefore);
      expect(await purgeExpiredAddressKeysOf(A.tenantId)).toBe(0);
    });

    // ACA-2769 k2: no previous secret is declared; the previous base is injected through the
    // test-only setter (made-up values, never a real secret). With none (today's default) a hold
    // keyed under the old base matches no one: the documented fail mode the runbook prevents.
    it("a rotation matches under the previous base and re-keys; without the previous base nothing matches", async () => {
      setAddressKeyBasesForTest({ current: BASE_A });
      const address = `gak.${letters(8)}@example.com`;
      const old = await heldAddress(address, 30);
      expect((await keyOf(old))!.address_key_version).toBe(deriveAddressKey(BASE_A).version);

      setAddressKeyBasesForTest({ current: BASE_B, previous: [BASE_A] });
      const fresh = await newGuardian(address);
      expect(await holdsOf(A, fresh)).toEqual([
        { open: true, end_cause: "account_deleted", keyed: false },
      ]);
      const [current] = guardianReturnKeysOf(A.tenantId, address);
      expect(await keyOf(old)).toMatchObject({
        address_key: current!.key,
        address_key_version: deriveAddressKey(BASE_B).version,
      });

      setAddressKeyBasesForTest({ current: BASE_A });
      const lost = `gak.${letters(8)}@example.com`;
      await heldAddress(lost, 30);
      setAddressKeyBasesForTest({ current: BASE_B });
      expect(await holdsOf(A, await newGuardian(lost))).toEqual([]);
    });

    it("a declined re-link keeps the hold and its key; a later confirmed one clears it at once", async () => {
      const address = `gak.${letters(8)}@example.com`;
      const old = await heldAddress(address, 30);
      const keyedBefore = await keyOf(old);
      const sibling = await childIn(A, address);
      const fresh = sibling.guardians[0]!.userId;
      const inviteOf = async (athleteId: string) =>
        (await people.athleteInvites({ athleteId }, { authData: A.frontDesk })).guardians[0]!
          .invite!.id;
      // Staff decline: the invite is revoked. The hold and the key stay (to the 12-month end).
      await people.revokeFamilyInvite(
        { id: await inviteOf(sibling.athlete.id), idempotencyKey: idem() },
        { authData: A.frontDesk },
      );
      expect(await keyOf(old)).toEqual(keyedBefore);
      expect(await holdsOf(A, fresh)).toEqual([
        { open: true, end_cause: "account_deleted", keyed: false },
      ]);
      // A later re-link (another child, the same address) that staff confirm and the person takes
      // up: both holds close and the key is gone at once.
      const second = await childIn(A, address);
      expect(second.guardians[0]!.userId).toBe(fresh);
      const inviteId = await inviteOf(second.athlete.id);
      await people.confirmGuardianReturn(
        { id: inviteId, idempotencyKey: idem() },
        { authData: A.frontDesk },
      );
      await identityDb.exec`
        UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", fresh)}`;
      await people.acceptFamilyInvite(
        { id: inviteId, idempotencyKey: idem() },
        { authData: A.guardianAuth(fresh) },
      );
      expect(await keyOf(old)).toMatchObject({
        address_key: null,
        address_key_version: null,
        expires_set: true,
      });
      expect(await holdsOf(A, fresh)).toEqual([
        { open: false, end_cause: "account_deleted", keyed: false },
      ]);
    });
  });
});
