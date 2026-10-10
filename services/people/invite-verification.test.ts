import { fromPublicId, newPublicId } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, people } from "~encore/clients";

import { afterGuardianLinked } from "./core";
import { onEmailVerified } from "./subscriptions";
import { buildTestWorld, draft, idem, type TestWorld } from "./testing";

const identityDb = SQLDatabase.named("identity");

/*
 * A guardian typed by staff has proven nothing: no academy membership (the thing that lets the
 * account into the academy) until the address is verified. A typo'd address never gets in.
 */
describe("guardian invite needs a verified email", () => {
  let W: TestWorld;
  let guardianUserId = "";

  beforeAll(async () => {
    W = await buildTestWorld("iv");
    const r = await people.createAthlete(draft(W.teams.u10.id), { authData: W.frontDesk });
    guardianUserId = r.guardians[0]!.userId;
  });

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

  it("an identity error grants nothing (fails closed)", async () => {
    const userId = newPublicId("user");
    await afterGuardianLinked("not-a-tenant", "ath_x", userId, "linked");
    const g = await iam.resolve({ userID: userId, tenantID: W.tenantId });
    expect(g.grants).toEqual([]);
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
    await people.removeGuardianLink(
      { idempotencyKey: idem(), athleteId: r.athlete.id, userId: k.userId },
      { authData: W.owner },
    );
    await identityDb.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", k.userId)}`;
    await onEmailVerified({
      version: 1,
      dedupeKey: idem(),
      userId: k.userId,
      tenantId: W.tenantId,
      occurredAt: new Date().toISOString(),
    });
    const tenants = (await identity.myMemberships({ authData: W.guardianAuth(k.userId) }))
      .memberships;
    expect(tenants).toEqual([]);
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
    expect(await tenantsOf()).toEqual([W.tenantId]);
  });
});
