/**
 * @file member-access-end.test.ts
 * @description ACA-2769 e1v: accepting a family invite claims its guardian links and makes the
 * membership active again, so an invite sent before a guardian was removed would bring them back.
 * When a person's access to the academy ends, identity's removal calls `endFamilyInvites`: their
 * open invites there are revoked and leave their inbox, accepting one answers not_found and grants
 * nothing, another academy's invite to the same person is untouched, and a second call changes
 * nothing.
 * Runtime: Encore test (people, real handlers and RLS).
 */
import { fromPublicId } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, people } from "~encore/clients";

import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";

const identityDb = SQLDatabase.named("identity");

describe("ending a member's access revokes their open family invites (ACA-2769 e1v)", () => {
  let A: TestWorld;
  let B: TestWorld;

  const verify = (userId: string) =>
    identityDb.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${fromPublicId("user", userId)}`;

  /** A child of 9 on U10 in `w` whose only guardian is `address` (staff-typed: an invite is sent). */
  const childOf = (w: TestWorld, address: string) =>
    people.createAthlete(
      draft(w.teams.u10.id, {
        guardians: [
          { firstName: "Mona", lastName: "Nasser", email: address, relationship: "mother" },
        ],
        documents: [],
      }) as never,
      { authData: w.frontDesk },
    );

  /** The person's open invites, across academies (their inbox). */
  const inbox = async (userId: string) =>
    (await people.myFamilyInvites({ authData: A.guardianAuth(userId) })).invites;

  beforeAll(async () => {
    A = await buildTestWorld("fe");
    B = await buildTestWorld("ff");
  });

  it("revokes the person's open invites here only, so none can bring them back", async () => {
    const address = `fam.${letters(8)}@example.com`;
    const here = await childOf(A, address);
    const there = await childOf(B, address);
    const userId = here.guardians[0]!.userId;
    expect(there.guardians[0]!.userId).toBe(userId);
    const open = (await inbox(userId)).find((i) => i.tenantId === A.tenantId);
    expect(open).toBeDefined();

    const out = await people.endFamilyInvites({ subjectUserId: userId }, { authData: A.owner });
    expect(out).toEqual({ invitesRevoked: 1 });

    // Gone from the inbox here; the other academy's invite is still open.
    const after = await inbox(userId);
    expect(after.find((i) => i.tenantId === A.tenantId)).toBeUndefined();
    expect(after.find((i) => i.tenantId === B.tenantId)).toBeDefined();
    // Accepting the old invite is not_found and grants nothing, even with a verified address.
    await verify(userId);
    await expect(
      people.acceptFamilyInvite(
        { id: open!.inviteId, idempotencyKey: idem() },
        { authData: A.guardianAuth(userId) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await iam.resolve({ userID: userId, tenantID: A.tenantId })).grants).toEqual([]);
    const state = await people.athleteInvites(
      { athleteId: here.athlete.id },
      { authData: A.frontDesk },
    );
    expect(state.guardians[0]!.invite?.status).toBe("revoked");

    // A second call is a no-op.
    expect(await people.endFamilyInvites({ subjectUserId: userId }, { authData: A.owner })).toEqual(
      { invitesRevoked: 0 },
    );
  });

  it("refuses an id that is not a user's", async () => {
    await expect(
      people.endFamilyInvites({ subjectUserId: "ath_nope" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
