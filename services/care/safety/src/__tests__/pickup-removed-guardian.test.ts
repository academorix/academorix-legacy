/**
 * @file pickup-removed-guardian.test.ts
 * @description ACA-2769 (SAFEGUARDING): a guardian who loses their link to a child loses every way
 * to get that child released. Their live codes are cancelled when the link ends (people's
 * guardian-linked "unlinked", people's endGuardianLinks, a return hold opening, an account
 * erasure); verifyPickup refuses a code whose issuer is not a CURRENTLY linked guardian per people
 * (the source of truth) even when safety never heard (the event lost, out of order, a code issued
 * in a race); the people they added are suspended until a remaining guardian confirms them again;
 * a stale guardian-linked (an older seq) can't re-link them. The desk's answer is neutral: "Code
 * no longer valid", no reason and no name.
 * Runtime: Encore test (safety + people, real handlers and RLS). DB-backed: run under
 * `flock /work/tmp/encore-suite.lock` (one suite at a time on a box).
 */
import { withTenant } from "@academorix/db";
import {
  PICKUP_CODE_NO_LONGER_VALID,
  PICKUP_NOT_ON_LIST,
  type PickupPresentation,
} from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { people, safety } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { holdReturn } from "../../../../academorix/people/src/modules/athletes/services/core.service";
import { GuardianLinkRow } from "../../../../academorix/people/src/database/entities/entities";
import { getOrm as peopleOrm } from "../../../../academorix/people/src/database/orm";
import { linkFamily } from "../../../../academorix/people/src/__tests__/testing";
import { soonSession } from "../../../../academorix/scheduling/src/__tests__/test-world";
import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { AuthorisationRow, CodeRow, GuardianRow } from "../database/entities/entities";
import {
  onAthleteRegistered,
  onGuardianLinked,
} from "../modules/read_model/actions/internal.action";
import { onAccountErased } from "../modules/read_model/actions/member-erasure.action";
import { getOrm } from "../database/orm";
import { careWorld, code, giveFamilyConsent, type CareWorld } from "./test-world";

let w: CareWorld;
/** Minutes ahead for the next session: each release gets its own. */
let next = 30;
beforeAll(async () => {
  w = await careWorld("pkr");
});

/** A new guardian of these children, linked in people (active) and in safety, consent given. */
async function guardianOf(name: string, children: readonly string[]): Promise<AuthData> {
  const g = authAs({
    tenantID: w.tenantId,
    grants: [grant("guardian", w.rootPath)],
    name,
  });
  await linkFamily(w.tenantId, g.userID, children);
  for (const athleteId of children)
    await onGuardianLinked({
      version: 1,
      dedupeKey: `test.linked:${athleteId}:${g.userID}`,
      tenantId: w.tenantId,
      athleteId,
      userId: g.userID,
      kind: "linked",
      childCount: children.length,
      occurredAt: new Date().toISOString(),
    });
  await giveFamilyConsent(g);
  return g;
}

/** people's side of a link change, with no event to safety (as if the event were lost). */
const setPeopleLink = async (userId: string, athleteId: string, status: string) =>
  withTenant(await peopleOrm(), { tenantID: w.tenantId }, (em) =>
    em.nativeUpdate(
      GuardianLinkRow,
      { athleteId: athleteId as never, userId: userId as never },
      { status: status as never, updatedAt: new Date() },
    ),
  );

/** The "unlinked" safety hears (people's guardian-linked). */
const unlinked = (userId: string, athleteId: string, seq?: number) =>
  onGuardianLinked({
    version: 1,
    dedupeKey: `test.unlinked:${athleteId}:${userId}:${seq ?? "none"}`,
    tenantId: w.tenantId,
    athleteId,
    userId,
    kind: "unlinked",
    childCount: 0,
    ...(seq === undefined ? {} : { seq }),
    occurredAt: new Date().toISOString(),
  });

const issue = (g: AuthData, athleteId: string, authorisationId: string | null = null) =>
  safety.issuePickupCode({ idempotencyKey: idem(), athleteId, authorisationId }, { authData: g });

/** A session in its own slot, with the child arrived, ready for a release. */
async function sessionWith(athleteId: string): Promise<string> {
  const eventId = await soonSession(w, (next += 5));
  await safety.advanceSession(
    { idempotencyKey: idem(), eventId, athleteIds: [athleteId], stage: "arrived" },
    { authData: w.frontDesk },
  );
  return eventId;
}

const verify = (eventId: string, athleteId: string, presented: PickupPresentation) =>
  safety.verifyPickup(
    { idempotencyKey: idem(), eventId, athleteId, presented: presented as never },
    { authData: w.headCoach },
  );

const codeState = async (codeId: string | undefined) => {
  expect(codeId).toBeTruthy();
  const row = await withTenant(await getOrm(), w.owner, (em) =>
    em.findOne(CodeRow, { id: codeId as never }),
  );
  return row?.cancelledAt ? "cancelled" : "live";
};

/** The refusal: neutral, no person attached, the catalogue code for the apps. */
function expectNeutralRefusal(r: Awaited<ReturnType<typeof verify>>, names: readonly string[]) {
  expect(r).toMatchObject({
    outcome: "blocked",
    reason: PICKUP_CODE_NO_LONGER_VALID,
    reasonCode: "safety_pickup_code_no_longer_valid",
    collector: null,
    alerted: true,
  });
  const text = JSON.stringify(r);
  for (const n of names) expect(text).not.toContain(n);
  expect(text).not.toMatch(/removed|unlinked|suspended|erased/i);
}

describe("a removed guardian's code no longer releases the child (ACA-2769)", () => {
  it("removing a guardian refuses their code; another guardian's code still works", async () => {
    const child = w.u10.athletes[2]!;
    const gone = await guardianOf("Rami Removed", [child]);
    const stays = await guardianOf("Huda Stays", [child]);
    const theirs = await issue(gone, child);
    const mine = await issue(stays, child);

    await setPeopleLink(gone.userID, child, "ended");
    await unlinked(gone.userID, child);
    expect(await codeState(theirs.codeId)).toBe("cancelled");
    expect(await codeState(mine.codeId)).toBe("live");

    const eventId = await sessionWith(child);
    expectNeutralRefusal(await verify(eventId, child, { kind: "code", code: theirs.code }), [
      "Rami",
      "Removed",
    ]);
    const ok = await verify(eventId, child, { kind: "code", code: mine.code });
    expect(ok.outcome).toBe("released");
  });

  it("refuses a code issued at the same moment as the unlink", async () => {
    const child = w.u10.athletes[3]!;
    const g = await guardianOf("Racy Guardian", [child]);
    // Both orders: either the issue is refused, or the code it made is.
    const [raced] = await Promise.allSettled([
      issue(g, child),
      (async () => {
        await setPeopleLink(g.userID, child, "ended");
        await unlinked(g.userID, child);
      })(),
    ]);
    const eventId = await sessionWith(child);
    const madeCodes = raced.status === "fulfilled" ? [raced.value.code] : [];
    const issueRefusals =
      raced.status === "rejected" ? [(raced.reason as { code?: string }).code] : [];
    expect(issueRefusals.every((c) => c === "not_found")).toBe(true);
    for (const made of madeCodes)
      expectNeutralRefusal(await verify(eventId, child, { kind: "code", code: made }), ["Racy"]);

    // Deterministic: a code that committed after the cancel scan (its cancel undone here) is
    // still refused, because people no longer links its issuer.
    const g2 = await guardianOf("Late Commit", [child]);
    const late = await issue(g2, child);
    await setPeopleLink(g2.userID, child, "ended");
    await unlinked(g2.userID, child);
    await withTenant(await getOrm(), w.owner, (em) =>
      em.nativeUpdate(CodeRow, { id: late.codeId! as never }, { cancelledAt: null }),
    );
    expectNeutralRefusal(await verify(eventId, child, { kind: "code", code: late.code }), [
      "Late",
      "Commit",
    ]);
  });

  it("the event lost or out of order: people's answer still refuses the code", async () => {
    const child = w.u10.athletes[4]!;
    const g = await guardianOf("Lost Event", [child]);
    const c = await issue(g, child);
    // people ended the link; safety never heard (lost "unlinked"): its guardian row still stands.
    await setPeopleLink(g.userID, child, "ended");
    const eventId = await sessionWith(child);
    expectNeutralRefusal(await verify(eventId, child, { kind: "code", code: c.code }), ["Lost"]);
    // The guardian themselves on the list is refused too (their own row is filtered out).
    const own = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOne(AuthorisationRow, {
        athleteId: child as never,
        guardianUserId: g.userID as never,
      }),
    );
    const list = await verify(eventId, child, { kind: "person", authorisationId: own!.id });
    expect(list).toMatchObject({ outcome: "blocked", reason: PICKUP_NOT_ON_LIST, collector: null });

    // "unlinked" (seq 200) then a stale "linked" (seq 100): the link stays ended in safety and
    // their own pickup row stays revoked; an unversioned "linked" is ignored too.
    await unlinked(g.userID, child, 200);
    for (const seq of [100, undefined])
      await onGuardianLinked({
        version: 1,
        dedupeKey: `test.stale:${child}:${g.userID}:${seq ?? "none"}`,
        tenantId: w.tenantId,
        athleteId: child,
        userId: g.userID,
        kind: "linked",
        childCount: 1,
        ...(seq === undefined ? {} : { seq }),
        occurredAt: new Date().toISOString(),
      });
    // A late athlete-registered (add-only) that still lists them doesn't add them back either.
    await onAthleteRegistered({
      version: 1,
      dedupeKey: `test.registered:${child}`,
      tenantId: w.tenantId,
      scopeId: "scp_test",
      scopePath: w.u10.path,
      athleteId: child,
      athlete: { firstName: "Kid4", lastName: "Family4", dateOfBirth: "2017-01-15" },
      guardians: [{ userId: g.userID, isPrimary: true }],
      enrollment: null,
      source: "create",
      sourceId: null,
      actorUserId: null,
      occurredAt: new Date().toISOString(),
    } as never);
    const after = await withTenant(await getOrm(), w.owner, async (em) => ({
      link: await em.findOne(GuardianRow, {
        athleteId: child as never,
        userId: g.userID as never,
      }),
      own: await em.findOne(AuthorisationRow, { id: own!.id as never }),
    }));
    expect(after.link).toBeNull();
    expect(after.own?.revokedAt).not.toBeNull();
    // A newer "linked" (a staff-confirmed return) still links them.
    await onGuardianLinked({
      version: 1,
      dedupeKey: `test.relinked:${child}:${g.userID}`,
      tenantId: w.tenantId,
      athleteId: child,
      userId: g.userID,
      kind: "linked",
      childCount: 1,
      seq: 300,
      occurredAt: new Date().toISOString(),
    });
    const back = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOne(GuardianRow, { athleteId: child as never, userId: g.userID as never }),
    );
    expect(back).not.toBeNull();
  });

  it("a suspended guardian's live code is refused", async () => {
    const child = w.u10.athletes[3]!;
    const g = await guardianOf("Suspended Guardian", [child]);
    const c = await issue(g, child);
    // people's suspension publishes "unlinked" (invites.ts); here the link alone is enough.
    await setPeopleLink(g.userID, child, "suspended");
    const eventId = await sessionWith(child);
    expectNeutralRefusal(await verify(eventId, child, { kind: "code", code: c.code }), [
      "Suspended",
    ]);
    await unlinked(g.userID, child);
    expect(await codeState(c.codeId)).toBe("cancelled");
  });

  // Main's h1v case (hotfix #1135, a1cc07e0ac's file), ported: the code is made out to a guardian
  // who is removed; the issuer still stands. Refused neutrally before and after safety hears.
  it("a code another guardian issued FOR a guardian who is then removed is refused, with no name (h1v)", async () => {
    const child = w.u10.athletes[2]!;
    const issuer = await guardianOf("Issuing Imad", [child]);
    const named = await guardianOf("Named Nadia", [child]);
    const nadia = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOne(AuthorisationRow, {
        athleteId: child as never,
        guardianUserId: named.userID as never,
      }),
    );
    expect(nadia?.id).toBeTruthy();
    const whileLost = await issue(issuer, child, nadia!.id);
    const afterUnlink = await issue(issuer, child, nadia!.id);
    const own = await issue(issuer, child);
    const eventId = await sessionWith(child);
    const names = ["Nadia", "Imad"];

    // Removed in people, the "unlinked" event lost: the issuer stands, the named guardian doesn't.
    await setPeopleLink(named.userID, child, "ended");
    expectNeutralRefusal(
      await verify(eventId, child, { kind: "code", code: whileLost.code }),
      names,
    );
    // The event arrives: the named guardian's row is revoked; the code is refused just as neutrally.
    await unlinked(named.userID, child);
    expectNeutralRefusal(
      await verify(eventId, child, { kind: "code", code: afterUnlink.code }),
      names,
    );
    // The issuer's own code still releases.
    expect((await verify(eventId, child, { kind: "code", code: own.code })).outcome).toBe(
      "released",
    );
  });
});

describe("the people a removed guardian added are suspended (ACA-2769)", () => {
  it("refused at the desk with no name or photo; a remaining guardian confirms them again", async () => {
    const child = w.u10.athletes[2]!;
    const gone = await guardianOf("Nadia Gone", [child]);
    const stays = await guardianOf("Omar Stays", [child]);
    const person = await safety.savePickupPerson(
      {
        idempotencyKey: idem(),
        athleteId: child,
        name: "Driver Zaid",
        relationship: "driver",
        phone: null,
        photoRef: null,
        validFrom: "2020-01-01",
        validUntil: null,
        days: null,
      },
      { authData: gone },
    );
    // A code the REMAINING guardian issued for that person.
    const forPerson = await issue(stays, child, person.id);

    await setPeopleLink(gone.userID, child, "ended");
    await unlinked(gone.userID, child);
    const ov = await safety.pickupOverview({ athleteId: child }, { authData: stays });
    expect(ov.people.find((p) => p.id === person.id)?.state).toBe("suspended");
    expect(await codeState(forPerson.codeId)).toBe("cancelled");

    const eventId = await sessionWith(child);
    // Off the release list the coach and the desk read: no entry, no name (main hotfix #1135).
    const listOf = async (id: string) =>
      (await safety.sessionSafety({ eventId: id }, { authData: w.headCoach })).roster.find(
        (r) => r.athleteId === child,
      )!.pickupList;
    const off = await listOf(eventId);
    expect(off.map((p) => p.authorisationId)).not.toContain(person.id);
    expect(JSON.stringify(off)).not.toContain("Zaid");
    const byList = await verify(eventId, child, { kind: "person", authorisationId: person.id });
    expect(byList).toMatchObject({
      outcome: "blocked",
      reason: PICKUP_NOT_ON_LIST,
      collector: null,
    });
    expect(JSON.stringify(byList)).not.toContain("Zaid");

    // One step: the remaining guardian saves the person again.
    await safety.savePickupPerson(
      {
        idempotencyKey: idem(),
        id: person.id,
        athleteId: child,
        name: "Driver Zaid",
        relationship: "driver",
        phone: null,
        photoRef: null,
        validFrom: "2020-01-01",
        validUntil: null,
        days: null,
      },
      { authData: stays },
    );
    const fresh = await issue(stays, child, person.id);
    const next = await sessionWith(child);
    // Back on the list once re-confirmed.
    expect((await listOf(next)).map((p) => p.authorisationId)).toContain(person.id);
    const ok = await verify(next, child, { kind: "code", code: fresh.code });
    expect(ok).toMatchObject({ outcome: "released" });
    expect(ok.collector?.name).toBe("Driver Zaid");
  });

  it("the event lost: people they added still never release, and they can't add anyone (d1v)", async () => {
    const child = w.u10.athletes[3]!;
    const gone = await guardianOf("Lina Lost", [child]);
    const stays = await guardianOf("Sami Stays", [child]);
    const save = (g: AuthData, name: string) =>
      safety.savePickupPerson(
        {
          idempotencyKey: idem(),
          athleteId: child,
          name,
          relationship: "driver",
          phone: null,
          photoRef: null,
          validFrom: "2020-01-01",
          validUntil: null,
          days: null,
        },
        { authData: g },
      );
    const person = await save(gone, "Driver Karim");
    // A code the REMAINING guardian issued for that person.
    const forPerson = await issue(stays, child, person.id);

    // people ended the link; safety never heard (lost "unlinked"): nothing was suspended or
    // cancelled, and safety's guardian row for her still stands.
    await setPeopleLink(gone.userID, child, "ended");
    expect(await codeState(forPerson.codeId)).toBe("live");

    const eventId = await sessionWith(child);
    expectNeutralRefusal(await verify(eventId, child, { kind: "code", code: forPerson.code }), [
      "Karim",
      "Lina",
    ]);
    const byList = await verify(eventId, child, { kind: "person", authorisationId: person.id });
    expect(byList).toMatchObject({
      outcome: "blocked",
      reason: PICKUP_NOT_ON_LIST,
      collector: null,
    });
    expect(JSON.stringify(byList)).not.toContain("Karim");

    // She can no longer name or edit a pickup person: people decides, not safety's copy.
    await expect(save(gone, "Driver New")).rejects.toThrow();
    await expect(
      safety.savePickupPerson(
        {
          idempotencyKey: idem(),
          id: person.id,
          athleteId: child,
          name: "Driver Karim",
          relationship: "driver",
          phone: null,
          photoRef: null,
          validFrom: "2020-01-01",
          validUntil: null,
          days: null,
        },
        { authData: gone },
      ),
    ).rejects.toThrow();

    // The remaining guardian's own people and code are untouched.
    const mine = await issue(stays, child);
    expect(
      await verify(await sessionWith(child), child, { kind: "code", code: mine.code }),
    ).toMatchObject({ outcome: "released" });
  });
});

describe("a return hold cancels every live code the person issued in the academy (ACA-2769)", () => {
  it("people's endGuardianLinks cancels them at once, for every child, without the event", async () => {
    const a = w.u10.athletes[2]!;
    const b = w.u10.athletes[4]!;
    const g = await guardianOf("Two Children", [a, b]);
    const ca = await issue(g, a);
    const cb = await issue(g, b);
    const out = await people.endGuardianLinks(
      { subjectUserId: g.userID, cause: "removed" },
      { authData: w.owner },
    );
    expect(out.linksEnded).toBe(2);
    // Pub/Sub isn't delivered under `encore test`: this is the synchronous call alone.
    expect(await codeState(ca.codeId)).toBe("cancelled");
    expect(await codeState(cb.codeId)).toBe("cancelled");
    const rows = await withTenant(await getOrm(), w.owner, (em) =>
      em.find(GuardianRow, { userId: g.userID as never }),
    );
    expect(rows).toHaveLength(0);
    const eventId = await sessionWith(a);
    expectNeutralRefusal(await verify(eventId, a, { kind: "code", code: ca.code }), ["Two"]);
  });

  it("a hold opened later (holdReturn) cancels the codes too", async () => {
    const child = w.u10.athletes[3]!;
    const g = await guardianOf("Held Later", [child]);
    const c = await issue(g, child);
    await holdReturn(w.tenantId, g.userID, { endedAt: null, endCause: "removed" });
    expect(await codeState(c.codeId)).toBe("cancelled");
    const eventId = await sessionWith(child);
    expectNeutralRefusal(await verify(eventId, child, { kind: "code", code: c.code }), ["Held"]);
  });
});

describe("account erasure cancels the erased guardian's codes (ACA-2769)", () => {
  it("their live codes are cancelled and the issuer check refuses them", async () => {
    const child = w.u10.athletes[4]!;
    const g = await guardianOf("Erin Erased", [child]);
    const c = await issue(g, child);
    await onAccountErased({ version: 1, userId: g.userID });
    expect(await codeState(c.codeId)).toBe("cancelled");
    // The guardian link is kept (in people and safety); the issuer's own pickup row is revoked,
    // so even an un-cancelled copy of the code is refused.
    await withTenant(await getOrm(), w.owner, (em) =>
      em.nativeUpdate(CodeRow, { id: c.codeId! as never }, { cancelledAt: null }),
    );
    const eventId = await sessionWith(child);
    expectNeutralRefusal(await verify(eventId, child, { kind: "code", code: c.code }), ["Erin"]);
  });
});

describe("issuing takes the athlete's lock (ACA-2769)", () => {
  it("an issue racing an unlink never leaves a live code that releases", async () => {
    const child = w.u10.athletes[4]!;
    const g = await guardianOf("Lock Race", [child]);
    const results = await Promise.allSettled([
      issue(g, child),
      issue(g, child),
      (async () => {
        await setPeopleLink(g.userID, child, "ended");
        await unlinked(g.userID, child);
      })(),
      issue(g, child),
    ]);
    const eventId = await sessionWith(child);
    const made = results.flatMap((r) =>
      r.status === "fulfilled" && r.value && "code" in r.value ? [r.value.code] : [],
    );
    for (const c of made)
      expect((await verify(eventId, child, { kind: "code", code: c })).outcome).toBe("blocked");
    expect(await code(issue(g, child))).toBe("not_found");
  });
});

// CTO (1 Dec ~09:40Z, P1 c3 pin): a code naming ANOTHER guardian is honoured only on THAT
// guardian's own standing (linked in people, own row unrevoked, own canPickUp on); the issuer's
// pickup switch doesn't matter. On development a guardian whose pickup is off issues no code at
// all (d1v), so both codes here are made while the issuer's pickup is still on.
describe("a code naming another guardian stands on that guardian's own standing (ACA-2769)", () => {
  /** Staff switch a guardian's pickup on or off in people (no event to safety). */
  const setCanPickUp = async (userId: string, athleteId: string, canPickUp: boolean) =>
    withTenant(await peopleOrm(), { tenantID: w.tenantId }, (em) =>
      em.nativeUpdate(
        GuardianLinkRow,
        { athleteId: athleteId as never, userId: userId as never },
        { canPickUp, updatedAt: new Date() },
      ),
    );

  it("the issuer's pickup off: released while the named guardian may collect, refused once they can't", async () => {
    const child = w.u10.athletes[2]!;
    const issuer = await guardianOf("Ilham Issuer", [child]);
    const named = await guardianOf("Basma Named", [child]);
    const namedRow = await withTenant(await getOrm(), w.owner, (em) =>
      em.findOne(AuthorisationRow, {
        athleteId: child as never,
        guardianUserId: named.userID as never,
      }),
    );
    expect(namedRow?.id).toBeTruthy();
    const first = await issue(issuer, child, namedRow!.id);
    const second = await issue(issuer, child, namedRow!.id);

    // The issuer's pickup off, the named guardian's on: the code releases (to the named guardian).
    await setCanPickUp(issuer.userID, child, false);
    expect(
      (await verify(await sessionWith(child), child, { kind: "code", code: first.code })).outcome,
    ).toBe("released");

    // The named guardian's pickup off too: refused, neutral, and the code is not cancelled.
    await setCanPickUp(named.userID, child, false);
    expectNeutralRefusal(
      await verify(await sessionWith(child), child, { kind: "code", code: second.code }),
      ["Basma", "Named", "Ilham", "Issuer"],
    );
    expect(await codeState(second.codeId)).toBe("live");
  });
});
