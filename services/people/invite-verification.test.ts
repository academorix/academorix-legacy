import { fromPublicId } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, people } from "~encore/clients";

import { onEmailVerified } from "./subscriptions";
import { buildTestWorld, draft, type TestWorld } from "./testing";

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

  it("once the address is verified the access appears", async () => {
    await identityDb.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", guardianUserId)}`;
    await onEmailVerified({ version: 1, userId: guardianUserId, tenantId: W.tenantId });
    expect(await tenantsOf()).toEqual([W.tenantId]);
  });
});
