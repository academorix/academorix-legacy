/**
 * ACA-2769 (child safety): a pickup code, or a pickup person, stands only on the word of a guardian
 * who is STILL linked to the child. Removal, suspension and account erasure cancel the guardian's
 * live codes; the people they added are suspended until a standing guardian saves them again; the
 * gate checks again against people (the owner of guardian links), so a racing, late, lost or stale
 * event cannot release a child; the gate honours people's pickup switch (`canPickUp`) at decision
 * time, failing closed when people does not answer, including for the people a pickup-off guardian
 * added and the codes they issued for them (c2); a code naming another guardian stands on that
 * guardian's own standing and switch, whatever the issuer's (c3); and the refusal is neutral (no
 * reason, no name).
 */
import { newPublicId, withTenant } from "@academorix/db";
import { PICKUP_CODE_NO_LONGER_VALID, PICKUP_NOT_ON_LIST } from "@academorix/domain";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { people, safety } from "~encore/clients";

import { GuardianLinkRow } from "../../academy/people/entities";
import { getOrm as peopleOrm } from "../../academy/people/orm";
import { linkFamily } from "../../academy/people/testing";
import { soonSession } from "../../academy/scheduling/test-world";
import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem } from "../../lib/testing";
import { CodeRow } from "./entities";
import { onGuardianLinked } from "./internal";
import { onAccountErased } from "./member-erasure";
import { getOrm } from "./orm";
import { careWorld, code, type CareWorld } from "./test-world";

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("prg");
});

/** A new guardian of `athleteId`, named in safety and linked in both safety and people. */
async function newGuardian(athleteId: string, name: string): Promise<AuthData> {
  const g = authAs({ tenantID: w.tenantId, grants: [grant("guardian", w.rootPath)], name });
  await safety.syncPerson({ userId: g.userID, name, kind: "guardian" }, { authData: w.owner });
  await safetyEvent(g.userID, athleteId, "linked");
  await linkFamily(w.tenantId, g.userID, [athleteId]);
  return g;
}

/** people's guardian-linked event as safety's subscription receives it. */
const safetyEvent = (userId: string, athleteId: string, kind: "linked" | "unlinked") =>
  onGuardianLinked({
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId: w.tenantId,
    athleteId,
    userId,
    kind,
    childCount: 0,
    occurredAt: new Date().toISOString(),
  });

/** The link in people: removed (null) or set to a status. */
async function peopleLink(userId: string, athleteId: string, status: "suspended" | null) {
  await withTenant(await peopleOrm(), { tenantID: w.tenantId }, async (em) => {
    const row = await em.findOne(GuardianLinkRow, {
      userId: userId as never,
      athleteId: athleteId as never,
    });
    if (!row) return;
    if (status === null) em.remove(row);
    else row.status = status;
    await em.flush();
  });
}

/** The link's pickup switch in people (`canPickUp`), as the family or the desk sets it. */
async function peoplePickup(userId: string, athleteId: string, canPickUp: boolean) {
  await withTenant(await peopleOrm(), { tenantID: w.tenantId }, async (em) => {
    const row = await em.findOneOrFail(GuardianLinkRow, {
      userId: userId as never,
      athleteId: athleteId as never,
    });
    row.canPickUp = canPickUp;
    await em.flush();
  });
}

const issue = (g: AuthData, athleteId: string, authorisationId: string | null = null) =>
  safety.issuePickupCode({ idempotencyKey: idem(), athleteId, authorisationId }, { authData: g });

/** A pickup person saved by `g` (a new one, or `id` saved again). */
const savePerson = (g: AuthData, athleteId: string, name: string, id?: string) =>
  safety.savePickupPerson(
    {
      idempotencyKey: idem(),
      athleteId,
      ...(id ? { id } : {}),
      name,
      relationship: "nanny",
      phone: null,
      photoRef: null,
      validFrom: "2020-01-01",
      validUntil: null,
      days: null,
    },
    { authData: g },
  );

/**
 * The academy's rule that a pickup person (not a guardian) needs a code: off for a test that
 * releases one from the list. Returns a function that restores the policy as it was.
 */
async function personFromList(): Promise<() => Promise<unknown>> {
  const { pickupPolicy } = await safety.safetySettings({ authData: w.owner });
  const set = (policy: typeof pickupPolicy) =>
    safety.savePickupPolicy({ idempotencyKey: idem(), policy }, { authData: w.owner });
  await set({ ...pickupPolicy, requireCodeForNonGuardians: false });
  return () => set(pickupPolicy);
}

const codeRow = async (codeId: string | undefined) =>
  withTenant(await getOrm(), w.owner, (em) => em.findOneOrFail(CodeRow, { id: codeId as never }));

/** A session starting soon with these athletes arrived (the desk records the arrivals). */
async function arrivedSession(athleteIds: string[]): Promise<string> {
  const eventId = await soonSession(w, 25);
  await safety.advanceSession(
    { idempotencyKey: idem(), eventId, athleteIds, stage: "arrived" },
    { authData: w.frontDesk },
  );
  return eventId;
}

const verify = (
  eventId: string,
  presented: { kind: string; code?: string; authorisationId?: string },
  athleteId?: string,
) =>
  safety.verifyPickup(
    { idempotencyKey: idem(), eventId, ...(athleteId ? { athleteId } : {}), presented },
    { authData: w.headCoach },
  );

/** The neutral refusal: blocked, alerted, no collector, no name, no reason beyond the one line. */
function expectNeutral(
  r: Awaited<ReturnType<typeof verify>>,
  reason: string,
  names: readonly string[],
) {
  expect(r).toMatchObject({ outcome: "blocked", reason, collector: null, alerted: true });
  expect(r.pickupEvent?.reason).toBe(reason);
  expect(r.pickupEvent?.authorisationId).toBeNull();
  const text = JSON.stringify(r);
  for (const n of names) expect(text).not.toContain(n);
  expect(text).not.toMatch(/removed|unlinked|suspended|erased|revoked|guardian/i);
}

describe("pickup codes from a removed guardian (ACA-2769)", () => {
  it("removing a guardian cancels their codes and suspends the people they added; the other guardian's code still works; a re-confirmed person works again", async () => {
    const kid = w.u10.athletes[2]!;
    const removed = await newGuardian(kid, "Rana Removed");
    const stays = await newGuardian(kid, "Hadi Stays");
    const nanny = await safety.savePickupPerson(
      {
        idempotencyKey: idem(),
        athleteId: kid,
        name: "Noura Nanny",
        relationship: "nanny",
        phone: null,
        photoRef: null,
        validFrom: "2020-01-01",
        validUntil: null,
        days: null,
      },
      { authData: removed },
    );
    const own = await issue(removed, kid);
    const mine = await issue(stays, kid);
    const forNanny = await issue(stays, kid, nanny.id);

    await peopleLink(removed.userID, kid, null);
    await safetyEvent(removed.userID, kid, "unlinked");
    expect((await codeRow(own.codeId)).cancelledAt).not.toBeNull();
    // Only the removed guardian's codes are cancelled.
    expect((await codeRow(mine.codeId)).cancelledAt).toBeNull();
    // A standing guardian can't issue a new code for a suspended person.
    expect(await code(issue(stays, kid, nanny.id))).toBe("failed_precondition");

    const eventId = await arrivedSession([kid]);
    // The suspended person is off the release list the coach and the desk read.
    const view = await safety.sessionSafety({ eventId }, { authData: w.headCoach });
    const list = view.roster.find((r) => r.athleteId === kid)!.pickupList;
    expect(list.map((p) => p.authorisationId)).not.toContain(nanny.id);

    const names = ["Rana", "Noura", "Hadi"];
    // The removed guardian's code, typed at the gate without choosing the child.
    expectNeutral(
      await verify(eventId, { kind: "code", code: own.code }),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    // A code the remaining guardian issued for the suspended person.
    expectNeutral(
      await verify(eventId, { kind: "code", code: forNanny.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    // The suspended person chosen from a stale list.
    expectNeutral(
      await verify(eventId, { kind: "person", authorisationId: nanny.id }, kid),
      PICKUP_NOT_ON_LIST,
      names,
    );
    // The guardian who stays: their own code still releases.
    const ok = await verify(eventId, { kind: "code", code: mine.code }, kid);
    expect(ok).toMatchObject({ outcome: "released", athleteId: kid });

    // Re-confirmation: the remaining guardian saves the person again; their code then works.
    await safety.savePickupPerson(
      {
        idempotencyKey: idem(),
        athleteId: kid,
        id: nanny.id,
        name: "Noura Nanny",
        relationship: "nanny",
        phone: null,
        photoRef: null,
        validFrom: "2020-01-01",
        validUntil: null,
        days: null,
      },
      { authData: stays },
    );
    const again = await issue(stays, kid, nanny.id);
    const next = await arrivedSession([kid]);
    const released = await verify(next, { kind: "code", code: again.code }, kid);
    expect(released).toMatchObject({ outcome: "released" });
    expect(released.collector?.name).toBe("Noura Nanny");
  });

  it("a code issued at the same moment as the unlink is refused at the gate", async () => {
    const kid = w.u10.athletes[3]!;
    const g = await newGuardian(kid, "Racing Rami");
    const c = await issue(g, kid);
    await peopleLink(g.userID, kid, null);
    await safetyEvent(g.userID, kid, "unlinked");
    // The racing code committed after the unlink's cancel scan: still live in the table.
    await withTenant(await getOrm(), w.owner, async (em) => {
      const r = await em.findOneOrFail(CodeRow, { id: c.codeId as never });
      r.cancelledAt = null;
      await em.flush();
    });
    expect((await codeRow(c.codeId)).cancelledAt).toBeNull();
    const eventId = await arrivedSession([kid]);
    expectNeutral(
      await verify(eventId, { kind: "code", code: c.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      ["Rami"],
    );
    // Refused once, cancelled for good.
    expect((await codeRow(c.codeId)).cancelledAt).not.toBeNull();

    // issuePickupCode and the unlink are ordered by the athlete lock: whichever commits first,
    // no live code of the removed guardian is left.
    const g2 = await newGuardian(kid, "Racing Rula");
    await peopleLink(g2.userID, kid, null);
    const [issued] = await Promise.allSettled([
      issue(g2, kid),
      safetyEvent(g2.userID, kid, "unlinked"),
    ]);
    const outcome =
      issued.status === "fulfilled"
        ? (await codeRow(issued.value.codeId)).cancelledAt
          ? "issued, then cancelled"
          : "issued and still live"
        : ((issued.reason as { code?: string }).code ?? "error");
    expect(["issued, then cancelled", "not_found"]).toContain(outcome);
  });

  it("a lost or overtaken unlinked event: people decides at the gate", async () => {
    const kid = w.u10.athletes[4]!;
    const g = await newGuardian(kid, "Lost Lina");
    const c = await issue(g, kid);
    // Removed in people; the "unlinked" event never reaches safety.
    await peopleLink(g.userID, kid, null);
    const eventId = await arrivedSession([kid]);
    expectNeutral(
      await verify(eventId, { kind: "code", code: c.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      ["Lina"],
    );
    expect((await codeRow(c.codeId)).cancelledAt).not.toBeNull();

    // A stale "linked" delivered after the "unlinked": safety re-links, people still says no.
    await safetyEvent(g.userID, kid, "unlinked");
    await safetyEvent(g.userID, kid, "linked");
    // people decides under the lock: no new code, and no pickup person named or edited (h1v).
    expect(await code(issue(g, kid))).toBe("not_found");
    expect(
      await code(
        safety.savePickupPerson(
          {
            idempotencyKey: idem(),
            athleteId: kid,
            name: "Lina's Friend",
            relationship: "nanny",
            phone: null,
            photoRef: null,
            validFrom: "2020-01-01",
            validUntil: null,
            days: null,
          },
          { authData: g },
        ),
      ),
    ).toBe("not_found");
    // Nor does the guardian's own row release them from the list.
    const ov = await safety.pickupOverview({ athleteId: kid }, { authData: g });
    const ownRow = ov.people.find((p) => p.isGuardian && p.name === "Lost Lina")!;
    expectNeutral(
      await verify(eventId, { kind: "person", authorisationId: ownRow.id }, kid),
      PICKUP_NOT_ON_LIST,
      ["Lina"],
    );
  });

  it("a code another guardian issued FOR a guardian who is then removed is refused, with no name (h1v)", async () => {
    const kid = w.u10.athletes[3]!;
    const issuer = await newGuardian(kid, "Issuing Imad");
    const named = await newGuardian(kid, "Named Nadia");
    const ov = await safety.pickupOverview({ athleteId: kid }, { authData: issuer });
    const nadia = ov.people.find((p) => p.isGuardian && p.name === "Named Nadia")!;
    const whileLost = await issue(issuer, kid, nadia.id);
    const afterUnlink = await issue(issuer, kid, nadia.id);
    const own = await issue(issuer, kid);
    const eventId = await arrivedSession([kid]);
    const names = ["Nadia", "Imad"];

    // Removed in people, the "unlinked" event lost: the issuer stands, the named guardian doesn't.
    const removedId = named.userID;
    await peopleLink(removedId, kid, null);
    expectNeutral(
      await verify(eventId, { kind: "code", code: whileLost.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    // The event arrives: the named guardian's row is revoked; the code is refused just as neutrally.
    await safetyEvent(removedId, kid, "unlinked");
    expectNeutral(
      await verify(eventId, { kind: "code", code: afterUnlink.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    // The issuer's own code still releases.
    expect(await verify(eventId, { kind: "code", code: own.code }, kid)).toMatchObject({
      outcome: "released",
    });
  });

  it("a guardian whose pickup is off in people is never released, by code, from the list or as the person a code names (c1)", async () => {
    const kid = w.u10.athletes[2]!;
    const off = await newGuardian(kid, "Pickupoff Parisa");
    const other = await newGuardian(kid, "Other Yusuf");
    const ov = await safety.pickupOverview({ athleteId: kid }, { authData: other });
    const offRow = ov.people.find((p) => p.isGuardian && p.name === "Pickupoff Parisa")!;
    // Issued while pickup was on: a code that names nobody, and one another guardian issued FOR them.
    const own = await issue(off, kid);
    const forOff = await issue(other, kid, offRow.id);
    const names = ["Parisa", "Yusuf"];

    await peoplePickup(off.userID, kid, false);
    const eventId = await arrivedSession([kid]);
    expectNeutral(
      await verify(eventId, { kind: "code", code: own.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    expectNeutral(
      await verify(eventId, { kind: "code", code: forOff.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    expectNeutral(
      await verify(eventId, { kind: "person", authorisationId: offRow.id }, kid),
      PICKUP_NOT_ON_LIST,
      names,
    );
    // Refused, not cancelled: the switch can come back on.
    expect((await codeRow(own.codeId)).cancelledAt).toBeNull();
    expect((await codeRow(forOff.codeId)).cancelledAt).toBeNull();

    // Pickup on again: each path releases (a fresh session each, one release per session).
    await peoplePickup(off.userID, kid, true);
    const s1 = await arrivedSession([kid]);
    expect(await verify(s1, { kind: "person", authorisationId: offRow.id }, kid)).toMatchObject({
      outcome: "released",
    });
    const s2 = await arrivedSession([kid]);
    expect(await verify(s2, { kind: "code", code: own.code }, kid)).toMatchObject({
      outcome: "released",
    });
    const s3 = await arrivedSession([kid]);
    expect(await verify(s3, { kind: "code", code: forOff.code }, kid)).toMatchObject({
      outcome: "released",
    });
  });

  it("people unreachable at the gate: every code and list release is refused, with an alert (c1)", async () => {
    const kid = w.u10.athletes[2]!;
    const g = await newGuardian(kid, "Unreached Uma");
    const ov = await safety.pickupOverview({ athleteId: kid }, { authData: g });
    const row = ov.people.find((p) => p.isGuardian && p.name === "Unreached Uma")!;
    const c = await issue(g, kid);
    const eventId = await arrivedSession([kid]);
    const down = vi
      .spyOn(people, "guardianChildrenInternal")
      .mockRejectedValue(new Error("people is down"));
    try {
      expectNeutral(
        await verify(eventId, { kind: "code", code: c.code }, kid),
        PICKUP_CODE_NO_LONGER_VALID,
        ["Uma"],
      );
      expectNeutral(
        await verify(eventId, { kind: "person", authorisationId: row.id }, kid),
        PICKUP_NOT_ON_LIST,
        ["Uma"],
      );
      expect(down).toHaveBeenCalled();
    } finally {
      down.mockRestore();
    }
    // A failed call refuses this once; it does not cancel the code.
    expect((await codeRow(c.codeId)).cancelledAt).toBeNull();
    expect(await verify(eventId, { kind: "code", code: c.code }, kid)).toMatchObject({
      outcome: "released",
    });
  });

  it("a suspended guardian's live code is refused", async () => {
    const kid = w.u10.athletes[1]!;
    const g = { ...w.otherGuardian };
    const c = await issue(g, kid);
    // people's suspension publishes guardian-linked "unlinked" (invites.ts).
    await peopleLink(g.userID, kid, "suspended");
    await safetyEvent(g.userID, kid, "unlinked");
    expect((await codeRow(c.codeId)).cancelledAt).not.toBeNull();
    const eventId = await arrivedSession([kid]);
    expectNeutral(
      await verify(eventId, { kind: "code", code: c.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      ["Khalid"],
    );
  });

  it("account erasure cancels the erased guardian's live codes", async () => {
    const kid = w.u10.athletes[0]!;
    const c = await issue(w.guardian, kid);
    await onAccountErased({ version: 1, userId: w.guardian.userID });
    expect((await codeRow(c.codeId)).cancelledAt).not.toBeNull();
    const eventId = await arrivedSession([kid]);
    expectNeutral(
      await verify(eventId, { kind: "code", code: c.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      ["Sara"],
    );
  });

  it("a guardian whose pickup is off releases no one through someone else: the people they added, the codes they issued for them, and no new ones (c2)", async () => {
    const restore = await personFromList();
    try {
      const kid = w.u10.athletes[4]!;
      const off = await newGuardian(kid, "Delegating Dalia");
      const co = await newGuardian(kid, "Cohort Camil");
      // Added and issued for while pickup was on.
      const friend = await savePerson(off, kid, "Friend Farah");
      const forFriend = await issue(off, kid, friend.id);
      const names = ["Dalia", "Camil", "Farah"];

      await peoplePickup(off.userID, kid, false);
      const eventId = await arrivedSession([kid]);
      // The person they added, chosen from the list, and the code they issued naming that person.
      expectNeutral(
        await verify(eventId, { kind: "person", authorisationId: friend.id }, kid),
        PICKUP_NOT_ON_LIST,
        names,
      );
      expectNeutral(
        await verify(eventId, { kind: "code", code: forFriend.code }, kid),
        PICKUP_CODE_NO_LONGER_VALID,
        names,
      );
      // Refused, not cancelled; the person is not deleted.
      expect((await codeRow(forFriend.codeId)).cancelledAt).toBeNull();
      const ov = await safety.pickupOverview({ athleteId: kid }, { authData: co });
      expect(ov.people.map((p) => p.id)).toContain(friend.id);
      // While pickup is off they can't add or edit a pickup person, nor issue a code (any kind).
      expect(await code(savePerson(off, kid, "Another Amal"))).toBe("not_found");
      expect(await code(savePerson(off, kid, "Friend Farah", friend.id))).toBe("not_found");
      expect(await code(issue(off, kid))).toBe("not_found");
      expect(await code(issue(off, kid, friend.id))).toBe("not_found");
      // A co-guardian can't issue a code for that person before saving them again.
      expect(await code(issue(co, kid, friend.id))).toBe("failed_precondition");

      // Pickup back on: the person and the code release again (a fresh session each).
      await peoplePickup(off.userID, kid, true);
      const s1 = await arrivedSession([kid]);
      expect(await verify(s1, { kind: "person", authorisationId: friend.id }, kid)).toMatchObject({
        outcome: "released",
      });
      const s2 = await arrivedSession([kid]);
      expect(await verify(s2, { kind: "code", code: forFriend.code }, kid)).toMatchObject({
        outcome: "released",
      });

      // Off again; the co-guardian (pickup on) saves the person again and takes them over.
      await peoplePickup(off.userID, kid, false);
      const taken = await savePerson(co, kid, "Friend Farah", friend.id);
      expect(taken.addedBy).toBe(co.userID);
      const fresh = await issue(co, kid, friend.id);
      const s3 = await arrivedSession([kid]);
      expect(await verify(s3, { kind: "person", authorisationId: friend.id }, kid)).toMatchObject({
        outcome: "released",
      });
      const s4 = await arrivedSession([kid]);
      expect(await verify(s4, { kind: "code", code: fresh.code }, kid)).toMatchObject({
        outcome: "released",
      });
      // A co-guardian editing a person whose adder's pickup is on does not take them over.
      const coFriend = await savePerson(co, kid, "Cousin Celine");
      await peoplePickup(off.userID, kid, true);
      const offFriend = await savePerson(off, kid, "Neighbour Nawal");
      expect((await savePerson(co, kid, "Neighbour Nawal", offFriend.id)).addedBy).toBe(off.userID);
      expect(coFriend.addedBy).toBe(co.userID);
    } finally {
      await restore();
    }
  });

  it("people unreachable: a pickup person is refused at the gate, and no person is saved and no code issued (c2)", async () => {
    const restore = await personFromList();
    try {
      const kid = w.u10.athletes[4]!;
      const g = await newGuardian(kid, "Offline Omaira");
      const sitter = await savePerson(g, kid, "Sitter Sahar");
      const eventId = await arrivedSession([kid]);
      const down = vi
        .spyOn(people, "guardianChildrenInternal")
        .mockRejectedValue(new Error("people is down"));
      try {
        expectNeutral(
          await verify(eventId, { kind: "person", authorisationId: sitter.id }, kid),
          PICKUP_NOT_ON_LIST,
          ["Omaira", "Sahar"],
        );
        expect(await code(savePerson(g, kid, "Sitter Sahar", sitter.id))).not.toBe("ok");
        expect(await code(savePerson(g, kid, "Other Ola"))).not.toBe("ok");
        expect(await code(issue(g, kid, sitter.id))).not.toBe("ok");
        expect(await code(issue(g, kid))).not.toBe("ok");
        expect(down).toHaveBeenCalled();
      } finally {
        down.mockRestore();
      }
      expect(
        await verify(eventId, { kind: "person", authorisationId: sitter.id }, kid),
      ).toMatchObject({ outcome: "released" });
    } finally {
      await restore();
    }
  });

  it("a code naming another guardian stands on that guardian's own pickup switch, not the issuer's (c3)", async () => {
    const kid = w.u10.athletes[1]!;
    const issuer = await newGuardian(kid, "Issuing Ilham");
    const named = await newGuardian(kid, "Named Basma");
    const ov = await safety.pickupOverview({ athleteId: kid }, { authData: issuer });
    const basma = ov.people.find((p) => p.isGuardian && p.name === "Named Basma")!;
    // Both issued for B while the issuer's pickup was on.
    const first = await issue(issuer, kid, basma.id);
    const second = await issue(issuer, kid, basma.id);
    const names = ["Ilham", "Basma"];

    // The issuer's pickup is off, B's is on: the code releases to B.
    await peoplePickup(issuer.userID, kid, false);
    const s1 = await arrivedSession([kid]);
    const released = await verify(s1, { kind: "code", code: first.code }, kid);
    expect(released).toMatchObject({ outcome: "released", athleteId: kid });
    expect(released.collector?.name).toBe("Named Basma");

    // The same, but B's pickup is off too: refused, neutrally, and not cancelled.
    await peoplePickup(named.userID, kid, false);
    const s2 = await arrivedSession([kid]);
    expectNeutral(
      await verify(s2, { kind: "code", code: second.code }, kid),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    expect((await codeRow(second.codeId)).cancelledAt).toBeNull();

    // B's pickup back on (the issuer's still off): the same code releases to B.
    await peoplePickup(named.userID, kid, true);
    const s3 = await arrivedSession([kid]);
    expect(await verify(s3, { kind: "code", code: second.code }, kid)).toMatchObject({
      outcome: "released",
    });
  });
});
