/**
 * @file pickup-can-pick-up.test.ts
 * @description ACA-2769 d1b (CTO PROMOTED, CHILD SAFETY): safety honours people's `canPickUp`. A
 * guardian whose pickup is off in people is never released: not by a code made out to them
 * (theirs or another guardian's), not from the list, not on the person path; and no such code is
 * issued. Nor through someone else (d1v): a person she added, or a code she issued for them, is
 * refused while her pickup is off, and she can't add, edit or code anyone; a guardian who may
 * collect takes such a person over by saving them. `canPickUp` is read from people at decision
 * time (the same people call as the issuer
 * check, `releasingGuardiansInternal`); a people call that fails refuses (fail closed, blocked and
 * alerted). The desk's answer stays neutral: no reason, no name.
 * Runtime: Encore test (safety + people, real handlers and RLS). DB-backed: run under
 * `flock /work/tmp/encore-suite.lock` (one suite at a time on a box).
 */
import { withTenant } from "@academorix/db";
import {
  PICKUP_CHECK_UNAVAILABLE,
  PICKUP_CODE_NO_LONGER_VALID,
  PICKUP_NOT_ON_LIST,
  type PickupPresentation,
} from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { people, safety } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { GuardianLinkRow } from "../../../../academorix/people/src/database/entities/entities";
import { getOrm as peopleOrm } from "../../../../academorix/people/src/database/orm";
import { linkFamily } from "../../../../academorix/people/src/__tests__/testing";
import { soonSession } from "../../../../academorix/scheduling/src/__tests__/test-world";
import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { AuthorisationRow } from "../database/entities/entities";
import { onGuardianLinked } from "../modules/read_model/actions/internal.action";
import { getOrm } from "../database/orm";
import { careWorld, giveFamilyConsent, type CareWorld } from "./test-world";

let w: CareWorld;
/** Minutes ahead for the next session: each release gets its own. */
let next = 400;
beforeAll(async () => {
  w = await careWorld("pcp");
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A new guardian of these children, linked in people (active, pickup on) and in safety. */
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

/** Staff switch a guardian's pickup on or off in people (no event to safety). */
const setCanPickUp = async (userId: string, athleteId: string, canPickUp: boolean) =>
  withTenant(await peopleOrm(), { tenantID: w.tenantId }, (em) =>
    em.nativeUpdate(
      GuardianLinkRow,
      { athleteId: athleteId as never, userId: userId as never },
      { canPickUp, updatedAt: new Date() },
    ),
  );

/** The guardian's own pickup row in safety (the desk's list entry). */
const ownRow = async (userId: string, athleteId: string): Promise<string> => {
  const row = await withTenant(await getOrm(), w.owner, (em) =>
    em.findOne(AuthorisationRow, {
      athleteId: athleteId as never,
      guardianUserId: userId as never,
    }),
  );
  expect(row?.id).toBeTruthy();
  return row!.id as string;
};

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

/** Neutral: blocked, alerted, no person attached, no reason or name in the answer. */
function expectNeutral(
  r: Awaited<ReturnType<typeof verify>>,
  reason: string,
  names: readonly string[],
) {
  expect(r).toMatchObject({ outcome: "blocked", reason, collector: null, alerted: true });
  const text = JSON.stringify(r);
  for (const n of names) expect(text).not.toContain(n);
  expect(text).not.toMatch(/canPickUp|pickup is off|custody|not allowed/i);
}

/** A thrown API error's code. */
async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return (e as { code?: string }).code;
  }
}

describe("safety honours people's canPickUp (ACA-2769 d1b)", () => {
  it("pickup off: refused by their own code, a code made out to them, from the list and on the person path", async () => {
    const child = w.u10.athletes[2]!;
    const off = await guardianOf("Pia Pickupoff", [child]);
    const other = await guardianOf("Omar Otherparent", [child]);
    const offRow = await ownRow(off.userID, child);
    // Issued while pickup is on: her own code, and the other guardian's code made out to her.
    const hers = await issue(off, child);
    const forHer = await issue(other, child, offRow);

    await setCanPickUp(off.userID, child, false);
    const eventId = await sessionWith(child);
    const names = ["Pia", "Pickupoff"];
    expectNeutral(
      await verify(eventId, child, { kind: "code", code: hers.code }),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    expectNeutral(
      await verify(eventId, child, { kind: "code", code: forHer.code }),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    expectNeutral(
      await verify(eventId, child, { kind: "person", authorisationId: offRow }),
      PICKUP_NOT_ON_LIST,
      names,
    );
    // No new code is made out to her, by herself or by the other guardian.
    expect(await codeOf(issue(off, child))).toBe("failed_precondition");
    expect(await codeOf(issue(other, child, offRow))).toBe("failed_precondition");

    // The other guardian (pickup on) is released from the list and by their own code.
    const theirs = await issue(other, child);
    expect((await verify(eventId, child, { kind: "code", code: theirs.code })).outcome).toBe(
      "released",
    );
  });

  it("pickup on: their own code, a code made out to them and the list all release", async () => {
    const child = w.u10.athletes[3]!;
    const on = await guardianOf("Nadia Pickupon", [child]);
    const other = await guardianOf("Tariq Second", [child]);
    const onRow = await ownRow(on.userID, child);
    const hers = await issue(on, child);
    const forHer = await issue(other, child, onRow);

    const e1 = await sessionWith(child);
    expect((await verify(e1, child, { kind: "code", code: hers.code })).outcome).toBe("released");
    const e2 = await sessionWith(child);
    expect((await verify(e2, child, { kind: "code", code: forHer.code })).outcome).toBe("released");
    const e3 = await sessionWith(child);
    expect((await verify(e3, child, { kind: "person", authorisationId: onRow })).outcome).toBe(
      "released",
    );

    // Switched off, then back on: read at decision time each time.
    await setCanPickUp(on.userID, child, false);
    const e4 = await sessionWith(child);
    expect((await verify(e4, child, { kind: "person", authorisationId: onRow })).outcome).toBe(
      "blocked",
    );
    await setCanPickUp(on.userID, child, true);
    expect((await verify(e4, child, { kind: "person", authorisationId: onRow })).outcome).toBe(
      "released",
    );
  });

  // ACA-2769 d1v: "never released, by any path": delegating to someone she adds is a path.
  it("pickup off: no release through someone she added or a code she issued for them", async () => {
    const child = w.u10.athletes[1]!;
    const off = await guardianOf("Dina Delegate", [child]);
    const other = await guardianOf("Faris Fine", [child]);
    const save = (g: AuthData, name: string, id?: string) =>
      safety.savePickupPerson(
        {
          idempotencyKey: idem(),
          ...(id ? { id } : {}),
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
    // Added and coded while her pickup was on.
    const person = await save(off, "Uncle Yusuf");
    const byHer = await issue(off, child, person.id);
    const byOther = await issue(other, child, person.id);

    await setCanPickUp(off.userID, child, false);
    const names = ["Yusuf", "Dina", "Delegate"];
    const e1 = await sessionWith(child);
    expectNeutral(
      await verify(e1, child, { kind: "code", code: byHer.code }),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    // Even the other guardian's code: the person stands on her word, and her word is off.
    expectNeutral(
      await verify(e1, child, { kind: "code", code: byOther.code }),
      PICKUP_CODE_NO_LONGER_VALID,
      names,
    );
    expectNeutral(
      await verify(e1, child, { kind: "person", authorisationId: person.id }),
      PICKUP_NOT_ON_LIST,
      names,
    );
    // She can't add, edit or code anyone while her pickup is off.
    expect(await codeOf(save(off, "Driver New"))).toBe("not_found");
    expect(await codeOf(save(off, "Uncle Yusuf", person.id))).toBe("not_found");
    expect(await codeOf(issue(off, child, person.id))).toBe("failed_precondition");

    // Pickup back on: her code for him releases (it was refused, never cancelled).
    await setCanPickUp(off.userID, child, true);
    expect(
      (await verify(await sessionWith(child), child, { kind: "code", code: byHer.code })).outcome,
    ).toBe("released");

    // Off again; the other guardian (pickup on) saves him and so takes him over: his code works.
    await setCanPickUp(off.userID, child, false);
    await save(other, "Uncle Yusuf", person.id);
    const e3 = await sessionWith(child);
    expect((await verify(e3, child, { kind: "code", code: byOther.code })).outcome).toBe(
      "released",
    );
  });

  it("people unreachable: nothing is released and no code is issued (fail closed)", async () => {
    const child = w.u10.athletes[4]!;
    const g = await guardianOf("Una Reachable", [child]);
    const row = await ownRow(g.userID, child);
    const c = await issue(g, child);
    const eventId = await sessionWith(child);

    const down = () =>
      vi
        .spyOn(people, "releasingGuardiansInternal")
        .mockRejectedValueOnce(new Error("people unavailable"));
    down();
    expectNeutral(
      await verify(eventId, child, { kind: "code", code: c.code }),
      PICKUP_CHECK_UNAVAILABLE,
      ["Una", "Reachable"],
    );
    down();
    expect(await verify(eventId, child, { kind: "person", authorisationId: row })).toMatchObject({
      outcome: "blocked",
      reason: PICKUP_CHECK_UNAVAILABLE,
      alerted: true,
    });
    down();
    expect(await codeOf(issue(g, child))).toBe("failed_precondition");

    // Back up: the same code releases.
    vi.restoreAllMocks();
    expect((await verify(eventId, child, { kind: "code", code: c.code })).outcome).toBe("released");
  });

  // Main's c2 case (hotfix #1135, fefff4c7c5), ported: people can't be asked, so a person a
  // guardian added is not released (neither from the list nor by their code), and no person is
  // saved or edited and no code issued. On this layout people's one decision call is
  // `releasingGuardiansInternal` (main asks `guardianChildrenInternal`), and the desk's answer is
  // PICKUP_CHECK_UNAVAILABLE (main: PICKUP_NOT_ON_LIST); both stay neutral and alerted.
  it("people unreachable: a pickup person is refused at the gate, and no person is saved and no code issued (c2)", async () => {
    const child = w.u10.athletes[3]!;
    const g = await guardianOf("Omaira Offline", [child]);
    const save = (name: string, id?: string) =>
      safety.savePickupPerson(
        {
          idempotencyKey: idem(),
          ...(id ? { id } : {}),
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
    const sitter = await save("Sahar Sitter");
    const before = await issue(g, child, sitter.id);
    const eventId = await sessionWith(child);
    const names = ["Omaira", "Offline", "Sahar", "Sitter"];

    const down = vi
      .spyOn(people, "releasingGuardiansInternal")
      .mockRejectedValue(new Error("people is down"));
    expectNeutral(
      await verify(eventId, child, { kind: "person", authorisationId: sitter.id }),
      PICKUP_CHECK_UNAVAILABLE,
      names,
    );
    expectNeutral(
      await verify(eventId, child, { kind: "code", code: before.code }),
      PICKUP_CHECK_UNAVAILABLE,
      names,
    );
    await expect(save("Sahar Sitter", sitter.id)).rejects.toBeDefined();
    await expect(save("Ola Other")).rejects.toBeDefined();
    expect(await codeOf(issue(g, child, sitter.id))).toBe("failed_precondition");
    expect(await codeOf(issue(g, child))).toBe("failed_precondition");
    expect(down).toHaveBeenCalled();

    // Back up: the code made before the outage releases (it was refused, never cancelled).
    vi.restoreAllMocks();
    expect((await verify(eventId, child, { kind: "code", code: before.code })).outcome).toBe(
      "released",
    );
  });
});
