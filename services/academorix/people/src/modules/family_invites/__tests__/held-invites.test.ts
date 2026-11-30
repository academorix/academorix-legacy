import { beforeAll, describe, expect, it } from "vitest";
import { people, tenancy } from "~encore/clients";

import { devInviteToken } from "../actions/invites.action";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * V6: family invites are held while the academy is not live; Mark live releases them (idempotent);
 * "Send invites now" (`POST /people/invites/send-held`) sends them on request; the count tells the
 * console how many wait and whether the caller may send. Academy B never sees, counts or sends
 * academy A's held invites, and a tenant id in the body is ignored.
 */
describe("held family invites", () => {
  let A: TestWorld; // not live
  let B: TestWorld; // not live (the other academy)
  let L: TestWorld; // live from the start
  let C: TestWorld; // not live; released by Mark live

  const email = () => `held.${letters(8)}@example.com`;
  const childIn = (w: TestWorld, address = email()) =>
    people.createAthlete(
      draft(w.teams.u10.id, {
        guardians: [
          { firstName: "Mona", lastName: "Nasser", email: address, relationship: "mother" },
        ],
        documents: [],
      }) as never,
      { authData: w.frontDesk },
    );
  const inviteOf = async (w: TestWorld, athleteId: string) =>
    (await people.athleteInvites({ athleteId }, { authData: w.frontDesk })).guardians[0]!.invite;
  const count = (w: TestWorld, who = w.owner) => people.heldInviteCount({ authData: who });

  beforeAll(async () => {
    A = await buildTestWorld("ha", { setupMode: true });
    B = await buildTestWorld("hb", { setupMode: true });
    L = await buildTestWorld("hl");
    C = await buildTestWorld("hc", { setupMode: true });
  });

  it("holds the invite while the academy is not live: no email, no token", async () => {
    const r = await childIn(A);
    const invite = await inviteOf(A, r.athlete.id);
    expect(invite?.status).toBe("held");
    expect(devInviteToken(invite!.id)).toBeNull();
  });

  it("sends at once when the academy is live", async () => {
    const r = await childIn(L);
    expect((await inviteOf(L, r.athlete.id))?.status).toBe("sent");
    expect(await count(L)).toMatchObject({ held: 0, live: true });
  });

  it("count: the server answers how many wait and who may send", async () => {
    const c = await count(A);
    expect(c.live).toBe(false);
    expect(c.canSend).toBe(true);
    expect(c.held).toBeGreaterThanOrEqual(1);
    const g = await count(A, A.guardianAuth("usr_nobody_here"));
    expect(g).toMatchObject({ held: 0, canSend: false });
  });

  it("send-held: a caller without guardians.manage is refused and sends nothing", async () => {
    const before = (await count(A)).held;
    await expect(
      people.sendHeldFamilyInvites(
        { idempotencyKey: idem() },
        { authData: A.guardianAuth("usr_nobody_here") },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    expect((await count(A)).held).toBe(before);
  });

  it("send-held: sends, returns counts, and the same key answers the same", async () => {
    const before = (await count(A)).held;
    const key = idem();
    const first = await people.sendHeldFamilyInvites(
      { idempotencyKey: key },
      { authData: A.owner },
    );
    expect(first).toEqual({ sent: before, remaining: 0 });
    const again = await people.sendHeldFamilyInvites(
      { idempotencyKey: key },
      { authData: A.owner },
    );
    expect(again).toEqual(first);
    expect((await count(A)).held).toBe(0);
    // Not live yet: a new invite is held again, and sending is still the staff's choice.
    const r = await childIn(A);
    expect((await inviteOf(A, r.athlete.id))?.status).toBe("held");
  });

  it("Mark live releases every held invite, once", async () => {
    const r1 = await childIn(C);
    const r2 = await childIn(C);
    expect((await count(C)).held).toBe(2);
    const live = await tenancy.opsMarkLive({ id: C.tenantId });
    expect(live.changed).toBe(true);
    expect((await inviteOf(C, r1.athlete.id))?.status).toBe("sent");
    expect((await inviteOf(C, r2.athlete.id))?.status).toBe("sent");
    expect(await count(C)).toMatchObject({ held: 0, live: true });
    const second = await tenancy.opsMarkLive({ id: C.tenantId });
    expect(second.changed).toBe(false);
    // The release is idempotent: nothing left to send.
    expect(await people.releaseHeldInvites({ tenantId: C.tenantId })).toEqual({
      sent: 0,
      remaining: 0,
    });
  });

  describe("isolation", () => {
    let aAthlete = "";
    beforeAll(async () => {
      aAthlete = (await childIn(A)).athlete.id;
    });

    it("academy B does not see or count academy A's held invites", async () => {
      expect((await count(A)).held).toBeGreaterThanOrEqual(1);
      expect((await count(B)).held).toBe(0);
    });

    it("academy B cannot send academy A's held invites, and a body tenant id is ignored", async () => {
      const before = (await count(A)).held;
      const r = await people.sendHeldFamilyInvites(
        {
          idempotencyKey: idem(),
          athleteIds: [aAthlete],
          tenantId: A.tenantId,
        } as never,
        { authData: B.owner },
      );
      expect(r).toEqual({ sent: 0, remaining: 0 });
      expect((await count(A)).held).toBe(before);
    });
  });
});
