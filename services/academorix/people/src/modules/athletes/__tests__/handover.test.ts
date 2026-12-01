import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { notifications, people } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/testing";
import { AthleteHandoverRow, GuardianLinkRow } from "../../../database/entities/entities";
import { handoverTenant, runHandover } from "../actions/handover";
import { getOrm } from "../../../database/orm";
import { academyClock, athleteRef, ownLoginGate, userRef } from "../actions/own-login-gate";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";

/*
 * ACA-2775: the 18th-birthday handover on a fixed clock (legal v2.2 T04 / ACA-2550). 1 to 30 days
 * before, the athlete and their guardians are told once; on the academy's own day of the birthday
 * every guardian link becomes `former` (the guardian's access ends, payments too), and the athlete
 * may give a former guardian payments or everything back. The job is idempotent: a rerun tells no
 * one twice and never flips a re-shared guardian back. Off, it does nothing. Another academy's run
 * never reads or changes these rows; RLS on `athlete_handovers` fails closed.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

const at = (iso: string) => new Date(iso);
/** The fixed clock: 2031. The athletes are born in 2013 (13 today, so their own login works now). */
const NOTICE_DAY = at("2031-03-10T09:00:00Z");
const BIRTHDAY = at("2031-03-25T09:00:00Z");

let A: TestWorld;
let B: TestWorld;
const wasFlag = ownLoginGate.flag;
const wasZone = academyClock.zone;

beforeAll(async () => {
  ownLoginGate.flag = async () => true;
  academyClock.zone = async () => "Asia/Dubai";
  A = await buildTestWorld("hoa");
  B = await buildTestWorld("hob");
});
afterAll(() => {
  ownLoginGate.flag = wasFlag;
  academyClock.zone = wasZone;
});

interface Grown {
  athleteId: string;
  guardianId: string;
  self: AuthData;
  selfId: string;
}

/** An athlete born on `dateOfBirth` with one claimed guardian and their own login linked. */
async function athleteBorn(W: TestWorld, dateOfBirth: string): Promise<Grown> {
  const r = await people.createAthlete(
    {
      idempotencyKey: idem(),
      athlete: { firstName: "Rami", lastName: `Grown${letters()}`, dateOfBirth, gender: "male" },
      guardians: [
        {
          firstName: "Sara",
          lastName: "Parent",
          email: `ho.${letters(8)}@example.com`,
          relationship: "mother",
        },
      ],
      documents: [],
      enrollment: { teamId: W.teams.swim.id, jerseyNumber: null },
      membership: null,
    },
    { authData: W.frontDesk },
  );
  const g = r.guardians[0];
  if (!g) throw new Error("the athlete was created without its guardian");
  await W.claim(g.userId);
  const selfId = newPublicId("user");
  await people.linkAthleteLogin({ athleteId: r.athlete.id, userId: selfId }, { authData: W.owner });
  return {
    athleteId: r.athlete.id,
    guardianId: g.userId,
    selfId,
    self: authAs({ tenantID: W.tenantId, userID: selfId, grants: [], name: "Rami" }),
  };
}

const rowsOf = async (W: TestWorld, athleteId: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.find(
      AthleteHandoverRow,
      { athleteId: athleteRef(athleteId) },
      { orderBy: { stage: "asc" } },
    ),
  );

const linkOf = async (W: TestWorld, athleteId: string, userId: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOne(GuardianLinkRow, { athleteId: athleteRef(athleteId), userId: userRef(userId) }),
  );

const sees = (W: TestWorld, userId: string, athleteId: string) =>
  code(people.athleteProfile({ id: athleteId }, { authData: W.guardianAuth(userId) }));

const pays = (W: TestWorld, userId: string, athleteId: string) =>
  people.payerAllowed({ tenantId: W.tenantId, userId, athleteId }).then((r) => r.guardian);

const inbox = async (W: TestWorld, userId: string, kind: string) =>
  (await notifications.notifications({}, { authData: W.guardianAuth(userId) })).items.filter(
    (i) => i.kind === kind,
  );

const share = (x: Grown, guardianId: string, areas: string[]) =>
  people.shareWithFormerGuardian(
    { idempotencyKey: idem(), userId: guardianId, areas },
    { authData: x.self },
  );

describe("the 18th-birthday handover", () => {
  it("tells once 30 days before, hands over on the day, and a rerun changes nothing", async () => {
    const x = await athleteBorn(A, "2013-03-25");

    // 15 days before: the notice, once.
    const first = await handoverTenant(A.tenantId, NOTICE_DAY);
    expect(first.noticed).toBeGreaterThanOrEqual(1);
    const noticed = await rowsOf(A, x.athleteId);
    expect(noticed.map((r) => r.stage)).toEqual(["notice"]);
    expect(noticed[0]?.completedAt).not.toBeNull();
    expect(await inbox(A, x.guardianId, "athlete_handover_soon")).toHaveLength(1);
    expect(await inbox(A, x.selfId, "athlete_handover_soon")).toHaveLength(1);
    const again = await handoverTenant(A.tenantId, NOTICE_DAY);
    expect(again.noticed).toBe(0);
    expect(await inbox(A, x.guardianId, "athlete_handover_soon")).toHaveLength(1);
    // Before the day nothing changes for the guardian.
    expect(await sees(A, x.guardianId, x.athleteId)).toBe("ok");
    expect(await pays(A, x.guardianId, x.athleteId)).toBe(true);
    // The athlete can't re-share before their handover.
    expect(await code(share(x, x.guardianId, ["payments"]))).toBe("failed_precondition");

    // The birthday: the guardian becomes a former guardian (no access, no payments).
    const day = await handoverTenant(A.tenantId, BIRTHDAY);
    expect(day.handedOver).toBeGreaterThanOrEqual(1);
    const done = await rowsOf(A, x.athleteId);
    expect(done.map((r) => r.stage)).toEqual(["handed_over", "notice"]);
    const handedOver = done.find((r) => r.stage === "handed_over");
    expect(handedOver?.completedAt).not.toBeNull();
    expect(handedOver?.academyDay).toBe("2031-03-25");
    expect(handedOver?.formerGuardianIds).toEqual([fromPublicId("user", x.guardianId)]);
    expect((await linkOf(A, x.athleteId, x.guardianId))?.status).toBe("former");
    expect(await sees(A, x.guardianId, x.athleteId)).toBe("not_found");
    expect(await pays(A, x.guardianId, x.athleteId)).toBe(false);
    expect(await inbox(A, x.guardianId, "athlete_handed_over")).toHaveLength(1);
    expect(await inbox(A, x.selfId, "athlete_handed_over")).toHaveLength(1);
    // The former guardian's notice no longer points at the record they can't reach.
    expect((await inbox(A, x.guardianId, "athlete_handed_over"))[0]?.athleteId).toBeNull();
    // The athlete keeps their own record.
    expect((await people.athleteProfile({ id: x.athleteId }, { authData: x.self })).viewer).toBe(
      "self",
    );

    // A rerun (the same day, the next day) hands over no one and tells no one twice.
    expect((await handoverTenant(A.tenantId, BIRTHDAY)).handedOver).toBe(0);
    expect((await handoverTenant(A.tenantId, at("2031-03-26T09:00:00Z"))).handedOver).toBe(0);
    expect(await inbox(A, x.guardianId, "athlete_handed_over")).toHaveLength(1);
  });

  it("the athlete chooses what a former guardian sees; a rerun never flips it back", async () => {
    const x = await athleteBorn(A, "2013-03-24");
    await handoverTenant(A.tenantId, BIRTHDAY);
    expect((await linkOf(A, x.athleteId, x.guardianId))?.status).toBe("former");

    const listed = await people.myFormerGuardians({ authData: x.self });
    expect(listed.guardians).toEqual([
      expect.objectContaining({ userId: x.guardianId, shared: [] }),
    ]);

    // Payments: the former guardian pays, and still sees nothing.
    expect((await share(x, x.guardianId, ["payments"])).shared).toEqual(["payments"]);
    expect(await pays(A, x.guardianId, x.athleteId)).toBe(true);
    expect(await sees(A, x.guardianId, x.athleteId)).toBe("not_found");
    await handoverTenant(A.tenantId, at("2031-03-27T09:00:00Z"));
    expect((await linkOf(A, x.athleteId, x.guardianId))?.shared).toEqual(["payments"]);

    // Everything: the link is active again; the athlete can take it back.
    expect((await share(x, x.guardianId, ["everything"])).shared).toEqual(["everything"]);
    expect(await sees(A, x.guardianId, x.athleteId)).toBe("ok");
    expect(await inbox(A, x.guardianId, "athlete_shared")).not.toHaveLength(0);
    await handoverTenant(A.tenantId, at("2031-03-28T09:00:00Z"));
    expect((await linkOf(A, x.athleteId, x.guardianId))?.status).toBe("active");
    expect((await share(x, x.guardianId, [])).shared).toEqual([]);
    expect(await sees(A, x.guardianId, x.athleteId)).toBe("not_found");
    expect(await pays(A, x.guardianId, x.athleteId)).toBe(false);

    // Only the three choices; only the athlete themself; only their own former guardians.
    expect(await code(share(x, x.guardianId, ["medical"]))).toBe("invalid_argument");
    expect(
      await code(
        people.shareWithFormerGuardian(
          { idempotencyKey: idem(), userId: x.guardianId, areas: ["everything"] },
          { authData: A.guardianAuth(x.guardianId) },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        people.shareWithFormerGuardian(
          { idempotencyKey: idem(), userId: x.guardianId, areas: ["everything"] },
          { authData: A.owner },
        ),
      ),
    ).toBe("not_found");
    const someoneElse = await athleteBorn(A, "2013-03-23");
    await handoverTenant(A.tenantId, BIRTHDAY);
    expect(await code(share(someoneElse, x.guardianId, ["everything"]))).toBe("not_found");
  });

  it("follows the academy's own day, not the UTC day", async () => {
    const x = await athleteBorn(B, "2013-03-11");
    // 21:30 UTC on 10 March is already 11 March in Dubai.
    const evening = at("2031-03-10T21:30:00Z");
    academyClock.zone = async () => null;
    try {
      await handoverTenant(B.tenantId, evening);
      expect((await rowsOf(B, x.athleteId)).map((r) => r.stage)).toEqual(["notice"]);
      expect((await linkOf(B, x.athleteId, x.guardianId))?.status).toBe("active");
    } finally {
      academyClock.zone = async () => "Asia/Dubai";
    }
    await handoverTenant(B.tenantId, evening);
    expect((await linkOf(B, x.athleteId, x.guardianId))?.status).toBe("former");
  });

  it("off: the job does nothing", async () => {
    ownLoginGate.flag = async () => false;
    try {
      expect(await runHandover(BIRTHDAY)).toEqual({ tenants: 0, noticed: 0, handedOver: 0 });
    } finally {
      ownLoginGate.flag = async () => true;
    }
  });

  it("isolation: one academy's run never reads or changes another's; RLS fails closed", async () => {
    const a = await athleteBorn(A, "2013-03-20");
    const b = await athleteBorn(B, "2013-03-20");
    // B's run on the birthday changes B's athlete only.
    await handoverTenant(B.tenantId, BIRTHDAY);
    expect((await linkOf(B, b.athleteId, b.guardianId))?.status).toBe("former");
    expect((await linkOf(A, a.athleteId, a.guardianId))?.status).toBe("active");
    expect(await rowsOf(A, a.athleteId)).toEqual([]);
    // Under B's tenant none of A's handover rows exist; with no tenant set, no row at all.
    await handoverTenant(A.tenantId, BIRTHDAY);
    const underB = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.find(AthleteHandoverRow, { athleteId: athleteRef(a.athleteId) }),
    );
    expect(underB).toEqual([]);
    const bare = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM athlete_handovers`);
    expect(bare[0]?.n).toBe("0");
    // A's athlete can't touch B's guardian, nor B's athlete A's.
    expect(await code(share(b, a.guardianId, ["everything"]))).toBe("not_found");
    expect(
      await code(
        people.shareWithFormerGuardian(
          { idempotencyKey: idem(), userId: b.guardianId, areas: ["everything"] },
          { authData: a.self },
        ),
      ),
    ).toBe("not_found");
  });
});
