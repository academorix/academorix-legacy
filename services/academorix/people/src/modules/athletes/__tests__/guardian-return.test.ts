/**
 * @file guardian-return.test.ts
 * @description ACA-2769 b1 (SAFEGUARDING): a guardian removed from an academy loses their links to its
 * children, and nothing brings them back silently. After the removal (identity endAccess, here through
 * its internal entry point):
 *   - every link of theirs is `ended` (kept, with when and the cause category), no grant is left and
 *     the family membership stays ended;
 *   - a sibling registered at the desk with the same address makes a `pending_claim` link and an
 *     invite that waits for staff (`awaiting_readmission`): no active link, no grant, nothing in the
 *     person's inbox; staff re-linking the first child does the same;
 *   - that invite can't be accepted, resent or confirmed on paper before staff confirm the return;
 *   - the confirmation shows the earlier end as a date and a category only, never a time or a detail;
 *   - once staff confirm (audited: who, no detail) and the person accepts, the links are active, the
 *     family membership is active and the grants come back.
 * And the adversarial verify (b1v): staff confirm only as themselves (never an API key or a support
 * session), the removed person can't come back as a child's own login, and an account merge neither
 * lifts the hold nor carries a link onto a held person as active.
 * And the tiered confirmation (ACA-2769 k1 ADDITION 2 (b)): a `removed` return needs a safeguarding
 * lead (the DSL rota's keys) next to `guardians.manage`; front desk alone, and owner / admin without a
 * `dsl` grant, are refused; the DSL and an owner / admin with the oversight grant confirm; a `left`
 * return is confirmed with the normal permission; the payload never carries a reason.
 * And the k2 ADDITIONS: the payload's value-free `confirmTier` (standard | safeguarding_lead |
 * no_safeguarding_lead; an academy with no lead says so) and the `family_invite.readmission_declined`
 * line (ids and the category) when staff revoke a waiting return; the hold stays.
 * Runtime: Encore test (people + identity + iam, real handlers and RLS). Run under the suite lock.
 */
import { randomUUID } from "node:crypto";

import { fromPublicId, withTenant } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, people } from "~encore/clients";

import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { onAccountMerged } from "../actions/account-merge";
import { GuardianLinkRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { ownLoginGate } from "../actions/own-login-gate";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";
import { authAs, grant } from "../../../../../../platform/service-kit/testing";

const identityDb = SQLDatabase.named("identity");

describe("a removed guardian comes back only through a fresh invite staff confirmed (ACA-2769 b1)", () => {
  let A: TestWorld;

  const wasOwnLogin = ownLoginGate.flag;
  beforeAll(async () => {
    ownLoginGate.flag = async () => true;
    A = await buildTestWorld("gr");
  });
  afterAll(() => {
    ownLoginGate.flag = wasOwnLogin;
  });

  /** A child of 9 on U10 whose only guardian is `address` (staff-typed: an invite is made). */
  const childOf = (address: string) =>
    people.createAthlete(
      draft(A.teams.u10.id, {
        guardians: [
          { firstName: "Mona", lastName: "Nasser", email: address, relationship: "mother" },
        ],
        documents: [],
      }) as never,
      { authData: A.frontDesk },
    );

  /** The person's guardian links in A. */
  const linksOf = async (userId: string) =>
    withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(GuardianLinkRow, { userId: userId as never }),
    );

  /** The person's live grants in A. */
  const grantsOf = async (userId: string) =>
    (await iam.resolve({ userID: userId, tenantID: A.tenantId })).grants;

  /** Their membership's status in A (identity's own row). */
  const membershipOf = async (userId: string) =>
    (
      await identityDb.queryRow<{ status: string }>`
        SELECT status FROM memberships
         WHERE user_id = ${fromPublicId("user", userId)}
           AND tenant_id = ${fromPublicId("tenant", A.tenantId)}`
    )?.status ?? null;

  /** Their open invites in A, as their inbox lists them. */
  const inboxHere = async (userId: string) =>
    (await people.myFamilyInvites({ authData: A.guardianAuth(userId) })).invites.filter(
      (i) => i.tenantId === A.tenantId,
    );

  /** The audit entries of `action` published while `fn` runs (the bus is not reached). */
  async function audited<T>(fn: () => Promise<T>, action: string) {
    const spy = vi.spyOn(auditRecorded, "publish").mockResolvedValue("msg");
    try {
      const out = await fn();
      return { out, entries: spy.mock.calls.map((c) => c[0]).filter((m) => m.action === action) };
    } finally {
      spy.mockRestore();
    }
  }

  /** A claimed guardian of one child in A (active link, family membership, guardian grant). */
  async function claimedGuardian() {
    const address = `ret.${letters(8)}@example.com`;
    const first = await childOf(address);
    const userId = first.guardians[0]!.userId;
    await A.claim(userId);
    await vi.waitFor(async () => expect(await grantsOf(userId)).not.toEqual([]), {
      timeout: 15_000,
    });
    return { address, userId, first };
  }

  /** End the person's access to A (identity endAccess, the organization's entry point). */
  const removeFromA = (userId: string) =>
    identity.endAcademyAccess({ userId, cause: "removed" }, { authData: A.owner });

  /** Staff of A holding `roles` at the root (with `dsl`: a safeguarding lead). */
  const staffWith = (roles: readonly string[], name: string) =>
    authAs({
      tenantID: A.tenantId,
      grants: roles.map((r) => grant(r, A.rootPath)),
      name,
    });
  /** A DSL on the rota who also works the front desk (`guardians.manage` + the DSL keys). */
  const dslAt = () => staffWith(["front_desk", "dsl"], "Dana Lead");

  /** A held person's waiting invite in A (a sibling registered with their address). */
  async function waitingInvite(address: string): Promise<string> {
    const sibling = await childOf(address);
    return (
      await people.athleteInvites({ athleteId: sibling.athlete.id }, { authData: A.frontDesk })
    ).guardians[0]!.invite!.id;
  }

  it("removal → a sibling registration with the same address → no grants, no active link", async () => {
    const { address, userId, first } = await claimedGuardian();
    await removeFromA(userId);

    // The link ended, kept for the record with its category; access is gone.
    const ended = await linksOf(userId);
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ status: "ended", endCause: "removed", isPrimary: false });
    expect(ended[0]!.endedAt).toBeInstanceOf(Date);
    expect(await grantsOf(userId)).toEqual([]);
    expect(await membershipOf(userId)).toBe("removed");

    // The desk registers a sibling with the same address: the same person, held.
    const sibling = await childOf(address);
    expect(sibling.guardians[0]!.userId).toBe(userId);
    const links = await linksOf(userId);
    expect(
      links.filter((l) => l.status === "active" || l.status === "pending_confirmation"),
    ).toEqual([]);
    expect(links.find((l) => l.athleteId === sibling.athlete.id)?.status).toBe("pending_claim");
    expect(await grantsOf(userId)).toEqual([]);
    expect(await membershipOf(userId)).toBe("removed");

    // Staff re-linking the first child: pending too, never back to active.
    await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: first.athlete.id,
        guardian: { userId } as never,
        relationship: "mother",
      },
      { authData: A.frontDesk },
    );
    expect((await linksOf(userId)).find((l) => l.athleteId === first.athlete.id)?.status).toBe(
      "pending_claim",
    );
    expect(await grantsOf(userId)).toEqual([]);

    // The invite waits for staff and never reaches the person.
    const state = await people.athleteInvites(
      { athleteId: sibling.athlete.id },
      { authData: A.frontDesk },
    );
    expect(state.guardians[0]!.invite?.status).toBe("awaiting_readmission");
    expect(await inboxHere(userId)).toEqual([]);

    // A second removal call changes nothing.
    expect(
      await people.endGuardianLinks(
        { subjectUserId: userId, cause: "removed" },
        { authData: A.owner },
      ),
    ).toEqual({ linksEnded: 0 });
  });

  it("a re-invite without staff confirmation is refused, then confirmed it brings them back, audited", async () => {
    const { address, userId } = await claimedGuardian();
    await removeFromA(userId);
    const sibling = await childOf(address);
    const inviteId = (
      await people.athleteInvites({ athleteId: sibling.athlete.id }, { authData: A.frontDesk })
    ).guardians[0]!.invite!.id;

    // Not before staff confirm: accept (value-free not_found), resend, paper.
    await identityDb.exec`
      UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", userId)}`;
    await expect(
      people.acceptFamilyInvite(
        { id: inviteId, idempotencyKey: idem() },
        { authData: A.guardianAuth(userId) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      people.resendFamilyInvite(
        { id: inviteId, idempotencyKey: idem() },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      people.confirmFamilyInviteOnPaper(
        { id: inviteId, idempotencyKey: idem(), reason: "signed at the desk" },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await grantsOf(userId)).toEqual([]);
    expect(await membershipOf(userId)).toBe("removed");

    // k1 ADDITION 2 (b): a removal's return is not the front desk's alone.
    await expect(
      people.confirmGuardianReturn(
        { id: inviteId, idempotencyKey: idem() },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });

    // A safeguarding lead confirms: audited with who confirmed, and no detail.
    const lead = dslAt();
    const { out, entries } = await audited(
      () =>
        people.confirmGuardianReturn({ id: inviteId, idempotencyKey: idem() }, { authData: lead }),
      "family_invite.readmission_confirmed",
    );
    expect(out.confirmedAt).not.toBeNull();
    expect(entries).toHaveLength(1);
    expect(entries[0]!.actor.userId).toBe(lead.userID);
    expect(entries[0]!.reason).toBeNull();
    expect(entries[0]!.changes.map((c) => c.field)).toEqual(["status"]);
    expect(JSON.stringify(entries[0]!.changes)).not.toMatch(/removed|left|deprovisioned/);

    // The person accepts the confirmed invite: links, membership and grants come back.
    const open = await inboxHere(userId);
    expect(open.map((i) => i.inviteId)).toEqual([inviteId]);
    await people.acceptFamilyInvite(
      { id: inviteId, idempotencyKey: idem() },
      { authData: A.guardianAuth(userId) },
    );
    expect(await membershipOf(userId)).toBe("active");
    expect((await linksOf(userId)).find((l) => l.athleteId === sibling.athlete.id)?.status).toBe(
      "active",
    );
    await vi.waitFor(async () => expect(await grantsOf(userId)).not.toEqual([]), {
      timeout: 15_000,
    });
  });

  it("the confirmation carries the earlier end's date and category, never a time or a detail", async () => {
    const { address, userId } = await claimedGuardian();
    await removeFromA(userId);
    const sibling = await childOf(address);
    const inviteId = (
      await people.athleteInvites({ athleteId: sibling.athlete.id }, { authData: A.frontDesk })
    ).guardians[0]!.invite!.id;

    const view = await people.guardianReturn({ id: inviteId }, { authData: A.frontDesk });
    expect(Object.keys(view).sort()).toEqual([
      "confirmTier",
      "confirmedAt",
      "earlierEnd",
      "guardianUserId",
      "inviteId",
      "status",
    ]);
    expect(Object.keys(view.earlierEnd).sort()).toEqual(["category", "on"]);
    expect(view.earlierEnd.on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(view.earlierEnd.category).toBe("removed");
    expect(view).toMatchObject({
      inviteId,
      guardianUserId: userId,
      status: "awaiting_readmission",
    });
    expect(view.confirmedAt).toBeNull();

    // A coach (no guardians.manage) can't see it.
    await expect(
      people.guardianReturn({ id: inviteId }, { authData: A.coach }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/not_found|permission_denied/) });
  });

  it("refuses an unknown cause or an id that is not a user's", async () => {
    await expect(
      people.endGuardianLinks(
        { subjectUserId: "ath_nope", cause: "removed" },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      people.endGuardianLinks(
        { subjectUserId: A.coachUserId, cause: "because" as never },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  /** The person's return holds in A: open or not. */
  const holdsOf = async (userId: string) =>
    withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ open: boolean }[]>(
        `SELECT cleared_at IS NULL AS open FROM guardian_return_holds WHERE user_id = ?::uuid`,
        [fromPublicId("user", userId)],
      ),
    );

  /** Account `merged` merged into `kept` (identity's fan-out, people's part). */
  const merge = (kept: string, merged: string) =>
    onAccountMerged({
      version: 1,
      mergeId: randomUUID(),
      keptUserId: kept,
      mergedUserId: merged,
      tenantIds: [A.tenantId],
      mergedAt: new Date().toISOString(),
    });

  it("b1v: staff confirm a return only as themselves, never through an API key or a support session", async () => {
    const { address, userId } = await claimedGuardian();
    await removeFromA(userId);
    const sibling = await childOf(address);
    const inviteId = (
      await people.athleteInvites({ athleteId: sibling.athlete.id }, { authData: A.frontDesk })
    ).guardians[0]!.invite!.id;
    for (const authData of [
      { ...A.frontDesk, method: "api_key" as const },
      { ...A.frontDesk, readOnly: true },
      { ...A.frontDesk, purpose: "ai.workflow.coach_brief" },
    ])
      await expect(
        people.confirmGuardianReturn({ id: inviteId, idempotencyKey: idem() }, { authData }),
      ).rejects.toMatchObject({ code: "permission_denied" });
    const view = await people.guardianReturn({ id: inviteId }, { authData: A.frontDesk });
    expect(view).toMatchObject({ status: "awaiting_readmission", confirmedAt: null });
  });

  it("b1v: a removed guardian can't come back as a child's own login", async () => {
    const { address, userId } = await claimedGuardian();
    await removeFromA(userId);
    // An adult athlete (no guardian's yes needed; another guardian on file) whose own-login invite
    // went to the removed guardian's address: the invite names that same person.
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
    await identityDb.exec`
      UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", userId)}`;
    await expect(
      people.acceptFamilyInvite(
        { id: sent.inviteId, idempotencyKey: idem(), dateOfBirth },
        { authData: A.guardianAuth(userId) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await membershipOf(userId)).toBe("removed");
    expect(await grantsOf(userId)).toEqual([]);
  });

  it("b1v: a merge moves the hold to the kept account and never carries a link onto a held person as active", async () => {
    // The removed person (held) merges into another account of theirs (a pending invitee here).
    const removed = await claimedGuardian();
    await removeFromA(removed.userId);
    const kept = (await childOf(`ret.${letters(8)}@example.com`)).guardians[0]!.userId;
    await merge(kept, removed.userId);
    expect(await holdsOf(removed.userId)).toEqual([]);
    expect(await holdsOf(kept)).toEqual([{ open: true }]);
    // Staff link the kept account to the first child: it waits, like the removed account would.
    await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: removed.first.athlete.id,
        guardian: { userId: kept } as never,
        relationship: "mother",
      },
      { authData: A.frontDesk },
    );
    expect(
      (await linksOf(kept)).filter(
        (l) => l.status === "active" || l.status === "pending_confirmation",
      ),
    ).toEqual([]);

    // Another account with an active link merges into a held person: the link waits too.
    const held = await claimedGuardian();
    await removeFromA(held.userId);
    const other = await claimedGuardian();
    await merge(held.userId, other.userId);
    expect(
      (await linksOf(held.userId)).find((l) => l.athleteId === other.first.athlete.id)?.status,
    ).toBe("pending_claim");
    expect(await holdsOf(held.userId)).toEqual([{ open: true }]);
  });

  describe("tiered confirmation (ACA-2769 k1 ADDITION 2 (b))", () => {
    it("a removal: front desk alone and owner / admin without a dsl grant are refused; the DSL and an owner / admin with the oversight grant confirm", async () => {
      for (const confirmer of [
        dslAt(),
        staffWith(["owner", "dsl"], "Omar Owner"),
        staffWith(["admin", "dsl"], "Aya Admin"),
      ]) {
        const { address, userId } = await claimedGuardian();
        await removeFromA(userId);
        const inviteId = await waitingInvite(address);
        for (const refused of [A.frontDesk, A.owner, A.admin, A.branchManager])
          await expect(
            people.confirmGuardianReturn(
              { id: inviteId, idempotencyKey: idem() },
              { authData: refused },
            ),
          ).rejects.toMatchObject({ code: "permission_denied" });
        expect(
          (await people.guardianReturn({ id: inviteId }, { authData: A.frontDesk })).confirmedAt,
        ).toBeNull();
        const out = await people.confirmGuardianReturn(
          { id: inviteId, idempotencyKey: idem() },
          { authData: confirmer },
        );
        expect(out.confirmedAt).not.toBeNull();
      }
    });

    it("a DSL without guardians.manage can't confirm on their own", async () => {
      const { address, userId } = await claimedGuardian();
      await removeFromA(userId);
      const inviteId = await waitingInvite(address);
      await expect(
        people.confirmGuardianReturn(
          { id: inviteId, idempotencyKey: idem() },
          { authData: staffWith(["dsl"], "Dana Only") },
        ),
      ).rejects.toMatchObject({ code: expect.stringMatching(/permission_denied|not_found/) });
    });

    it("a person who left is confirmed with the normal permission; the payload carries no reason", async () => {
      const { address, userId } = await claimedGuardian();
      await people.endGuardianLinks(
        { subjectUserId: userId, cause: "left" },
        { authData: A.owner },
      );
      const inviteId = await waitingInvite(address);
      const view = await people.guardianReturn({ id: inviteId }, { authData: A.frontDesk });
      expect(view.earlierEnd.category).toBe("left");
      const { out, entries } = await audited(
        () =>
          people.confirmGuardianReturn(
            { id: inviteId, idempotencyKey: idem() },
            { authData: A.frontDesk },
          ),
        "family_invite.readmission_confirmed",
      );
      expect(out.confirmedAt).not.toBeNull();
      expect(Object.keys(out).sort()).toEqual([
        "confirmTier",
        "confirmedAt",
        "earlierEnd",
        "guardianUserId",
        "inviteId",
        "status",
      ]);
      expect(out.confirmTier).toBe("standard");
      expect(Object.keys(out.earlierEnd).sort()).toEqual(["category", "on"]);
      expect(entries).toHaveLength(1);
      expect(entries[0]!.reason).toBeNull();
      // k2 ADDITIONS (2): the line carries the status and the category word (for the DSL's
      // readmission view), never a reason, a date or anything else.
      expect(entries[0]!.changes.map((c) => c.field)).toEqual(["status", "category"]);
      expect(entries[0]!.changes.find((c) => c.field === "category")).toMatchObject({
        after: "left",
        class: "pii",
      });
    });

    it("k1v: a merge of a removed account into one that left keeps the removal's tier", async () => {
      const left = await claimedGuardian();
      await people.endGuardianLinks(
        { subjectUserId: left.userId, cause: "left" },
        { authData: A.owner },
      );
      const removed = await claimedGuardian();
      await removeFromA(removed.userId);
      await merge(left.userId, removed.userId);
      expect(await holdsOf(left.userId)).toEqual([{ open: true }]);
      const inviteId = await waitingInvite(left.address);
      expect(
        (await people.guardianReturn({ id: inviteId }, { authData: A.frontDesk })).earlierEnd
          .category,
      ).toBe("removed");
      await expect(
        people.confirmGuardianReturn(
          { id: inviteId, idempotencyKey: idem() },
          { authData: A.frontDesk },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
      const out = await people.confirmGuardianReturn(
        { id: inviteId, idempotencyKey: idem() },
        { authData: dslAt() },
      );
      expect(out.confirmedAt).not.toBeNull();
    });
  });

  describe("the confirm surface's case (ACA-2769 k2 ADDITIONS (1))", () => {
    it("a removal in an academy with no safeguarding lead says so, and front desk still can't confirm it", async () => {
      // Nobody in A holds a `dsl` grant in iam (the test world's staff are synthetic AuthData).
      expect((await iam.safeguardingLeadHolders({ authData: A.owner })).userIds).toEqual([]);
      const { address, userId } = await claimedGuardian();
      await removeFromA(userId);
      const inviteId = await waitingInvite(address);
      const view = await people.guardianReturn({ id: inviteId }, { authData: A.frontDesk });
      expect(view.confirmTier).toBe("no_safeguarding_lead");
      expect(JSON.stringify(view)).not.toMatch(/dsl|safeguarding\.cases|messages\.oversee/);
      await expect(
        people.confirmGuardianReturn(
          { id: inviteId, idempotencyKey: idem() },
          { authData: A.frontDesk },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
    });

    it("a person who left needs the normal permission only: standard", async () => {
      const { address, userId } = await claimedGuardian();
      await people.endGuardianLinks(
        { subjectUserId: userId, cause: "left" },
        { authData: A.owner },
      );
      const inviteId = await waitingInvite(address);
      expect(
        (await people.guardianReturn({ id: inviteId }, { authData: A.frontDesk })).confirmTier,
      ).toBe("standard");
    });

    it("a declined return is audited as readmission_declined with the category, and the hold stays", async () => {
      const { address, userId } = await claimedGuardian();
      await removeFromA(userId);
      const inviteId = await waitingInvite(address);
      const { entries } = await audited(
        () =>
          people.revokeFamilyInvite(
            { id: inviteId, idempotencyKey: idem() },
            { authData: A.frontDesk },
          ),
        "family_invite.readmission_declined",
      );
      expect(entries).toHaveLength(1);
      expect(entries[0]!.target).toMatchObject({
        type: "family_invite",
        id: inviteId,
        label: null,
      });
      expect(entries[0]!.reason).toBeNull();
      expect(entries[0]!.changes).toEqual([{ field: "category", after: "removed", class: "pii" }]);
      expect(await holdsOf(userId)).toEqual([{ open: true }]);
      // A revoke of an ordinary invite (no held person) is no readmission event.
      const plain = await childOf(`ret.${letters(8)}@example.com`);
      const plainInvite = (
        await people.athleteInvites({ athleteId: plain.athlete.id }, { authData: A.frontDesk })
      ).guardians[0]!.invite!.id;
      const none = await audited(
        () =>
          people.revokeFamilyInvite(
            { id: plainInvite, idempotencyKey: idem() },
            { authData: A.frontDesk },
          ),
        "family_invite.readmission_declined",
      );
      expect(none.entries).toEqual([]);
    });
  });
});
