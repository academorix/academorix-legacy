import { fromPublicId, newPublicId } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { iam, accounts as identity, people } from "~encore/clients";

import { afterGuardianLinked } from "../services/core.service";
import { guardianLinked } from "../../../infra/topics";
import { onEmailVerified } from "../listeners/subscriptions.listener";
import { buildTestWorld, draft, idem, type TestWorld } from "../../../__tests__/testing";

const identityDb = SQLDatabase.named("identity");

/*
 * A guardian typed by staff has proven nothing: no academy membership (the thing that lets the
 * account into the academy) until the address is verified. A typo'd address never gets in.
 */
describe("guardian invite needs a verified email", () => {
  let W: TestWorld;
  let guardianUserId = "";

  // Spy before any link is made: calls carry (tenantId, userId) so each assertion is tenant-exact.
  const spy = vi.spyOn(guardianLinked, "publish");
  const publishedFor = (userId: string) =>
    spy.mock.calls
      .map((c) => c[0])
      .filter((m) => m.kind === "linked" && m.userId === userId && m.tenantId === W.tenantId);

  beforeAll(async () => {
    W = await buildTestWorld("iv");
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.frontDesk });
    guardianUserId = r.guardians[0]!.userId;
  });

  /** The user's membership statuses in this academy, read straight from identity's table. */
  const membershipRows = async (userId: string): Promise<string[]> => {
    const tx = await identityDb.begin();
    try {
      await tx.exec`select set_config('app.user_id', ${fromPublicId("user", userId)}, true)`;
      const out: string[] = [];
      for await (const r of tx.query<{ status: string }>`
        SELECT status FROM memberships
         WHERE user_id = ${fromPublicId("user", userId)}
           AND tenant_id = ${fromPublicId("tenant", W.tenantId)}`)
        out.push(r.status);
      return out;
    } finally {
      await tx.rollback();
    }
  };

  const tenantsOf = async () =>
    (await identity.myMemberships({ authData: W.guardianAuth(guardianUserId) })).memberships.map(
      (m) => m.tenantId,
    );

  it("an unverified invitee has no membership, so sees nothing of the child", async () => {
    expect(await tenantsOf()).toEqual([]);
  });

  it("holds no iam guardian grant before verification", async () => {
    const r = await iam.resolve({ userID: guardianUserId, tenantID: W.tenantId });
    expect(r.grants).toEqual([]);
  });

  it("a co-guardian added later is held back the same way", async () => {
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.frontDesk });
    const k = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        guardian: { firstName: "Khalid", lastName: "Nasser", email: `k.${idem()}@example.com` },
        relationship: "father",
      },
      { authData: W.owner },
    );
    const tenants = (await identity.myMemberships({ authData: W.guardianAuth(k.userId) }))
      .memberships;
    expect(tenants).toEqual([]);
  });

  it("an identity error grants nothing and publishes nothing (same tenant)", async () => {
    const userId = "not-a-user"; // addMembership throws on it; afterGuardianLinked swallows
    expect(await afterGuardianLinked(W.tenantId, "ath_x", userId, "linked")).toBe(false);
    expect(publishedFor(userId)).toEqual([]);
    const g = await iam.resolve({ userID: newPublicId("user"), tenantID: W.tenantId });
    expect(g.grants).toEqual([]);
  });

  it("guardian-linked was never published for the unverified invitee", () => {
    expect(publishedFor(guardianUserId)).toEqual([]);
  });

  it("unlinked before verifying: verification admits nobody with no child", async () => {
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.frontDesk });
    const k = await people.upsertGuardianLink(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        guardian: { firstName: "Omar", lastName: "Said", email: `o.${idem()}@example.com` },
        relationship: "guardian",
      },
      { authData: W.owner },
    );
    // Spec 052: an unclaimed (`pending_claim`) link does not even ask for a membership.
    expect(await membershipRows(k.userId)).toEqual([]);
    await people.removeGuardianLink(
      { idempotencyKey: idem(), athleteId: r.athlete.id, userId: k.userId },
      { authData: W.owner },
    );
    expect(await membershipRows(k.userId)).toEqual([]); // removePendingMembership deleted it
    await identityDb.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", k.userId)}`;
    await onEmailVerified({
      version: 1,
      dedupeKey: idem(),
      userId: k.userId,
      tenantId: W.tenantId,
      occurredAt: new Date().toISOString(),
    });
    expect(await membershipRows(k.userId)).toEqual([]);
    expect(publishedFor(k.userId)).toEqual([]);
  });

  it("once the address is verified the access appears", async () => {
    await identityDb.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", guardianUserId)}`;
    await onEmailVerified({
      version: 1,
      dedupeKey: idem(),
      userId: guardianUserId,
      tenantId: W.tenantId,
      occurredAt: new Date().toISOString(),
    });
    // Verified but unclaimed: still nothing (spec 052) — accepting the invite lets them in.
    expect(await tenantsOf()).toEqual([]);
    await W.claim(guardianUserId);
    expect(await tenantsOf()).toEqual([W.tenantId]);
    // Positive control: the spy does see publishes, so the empty assertions above mean something.
    expect(publishedFor(guardianUserId)).not.toEqual([]);
  });
});
