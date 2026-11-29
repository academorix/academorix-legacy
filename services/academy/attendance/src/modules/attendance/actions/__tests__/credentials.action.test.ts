import { withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance, people, scheduling } from "~encore/clients";

import { idem } from "../../../../../../../lib/testing";
import { draft } from "../../../../../../people/src/__tests__/testing";
import {
  opsWorld,
  soonSession,
  type OpsWorld,
} from "../../../../../../scheduling/src/__tests__/test-world";
import {
  AccessCredentialRow,
  CheckinLogRow,
  GateRow,
} from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";

/*
 * Gate check-in (§13.7): issue → activate → tap marks the athlete present; repeat taps are
 * debounced; a lost / revoked band is refused and keeps its history; another academy's UID is
 * not_found; RLS isolates credentials, gates and the tap log.
 */
const band = () => `04${Math.random().toString(16).slice(2, 12).toUpperCase()}`;

describe("gate check-in", () => {
  let A: OpsWorld;
  let B: OpsWorld;
  let eventA: string;
  let athleteA: string;
  /** Real (people) athletes on A's U10 roster; [0] is athleteA. */
  let held: string[];
  let gateA: string;
  let gateB: string;

  beforeAll(async () => {
    A = await opsWorld("cka");
    B = await opsWorld("ckb");
    // Issuing checks the holder in people, so the band holders are real athletes, put on the
    // U10 roster beside the world's roster-only ones.
    const real = async () =>
      (await people.createAthlete(draft(null) as never, { authData: A.owner })).athlete.id;
    held = [await real(), await real(), await real(), await real()];
    athleteA = held[0]!;
    await scheduling.syncRoster(
      {
        teamId: A.u10.id,
        members: [...held, ...A.u10.athletes].map((id, i) => ({
          athleteId: id,
          firstName: `Kid${i}`,
          lastName: "Band",
          dateOfBirth: "2017-03-01",
        })),
      },
      { authData: A.owner },
    );
    eventA = await soonSession(A, 20);
    gateA = (
      await attendance.createGate(
        { idempotencyKey: idem(), scopeId: A.branch.id, label: "Main door" },
        { authData: A.frontDesk },
      )
    ).id;
    gateB = (
      await attendance.createGate(
        { idempotencyKey: idem(), scopeId: B.branch.id, label: "Main door" },
        { authData: B.frontDesk },
      )
    ).id;
  });

  async function issued(uid: string, w = A, holderId = athleteA) {
    const c = await attendance.issueCredential(
      { idempotencyKey: idem(), uid, kind: "nfc", holderKind: "athlete", holderId },
      { authData: w.frontDesk },
    );
    return attendance.activateCredential(
      { idempotencyKey: idem(), id: c.id },
      { authData: w.frontDesk },
    );
  }

  it("a tap marks the athlete present on today's session (method nfc)", async () => {
    const uid = band();
    const c = await issued(uid);
    expect(c.status).toBe("active");
    expect(c.uidLast4).toBe(uid.slice(-4));
    const r = await attendance.checkIn(
      { idempotencyKey: idem(), uid, gateId: gateA },
      { authData: A.frontDesk },
    );
    expect(r).toMatchObject({ outcome: "checked_in", eventId: eventA, holderId: athleteA });
    const sheet = await attendance.attendance({ eventId: eventA }, { authData: A.owner });
    expect(sheet.marks.find((m) => m.athleteId === athleteA)).toMatchObject({
      status: "present",
      method: "nfc",
    });
  });

  it("a repeat tap within a minute is debounced", async () => {
    const uid = band();
    await issued(uid, A, held[1]!);
    const first = await attendance.checkIn(
      { idempotencyKey: idem(), uid, gateId: gateA },
      { authData: A.frontDesk },
    );
    expect(first.outcome).toBe("checked_in");
    const again = await attendance.checkIn(
      { idempotencyKey: idem(), uid, gateId: gateA },
      { authData: A.frontDesk },
    );
    expect(again.outcome).toBe("already");
  });

  it("the same Idempotency-Key replays the first answer", async () => {
    const uid = band();
    await issued(uid, A, held[2]!);
    const key = idem();
    const one = await attendance.checkIn(
      { idempotencyKey: key, uid, gateId: gateA },
      { authData: A.frontDesk },
    );
    const two = await attendance.checkIn(
      { idempotencyKey: key, uid, gateId: gateA },
      { authData: A.frontDesk },
    );
    expect(two).toEqual(one);
  });

  it("a lost band is refused, revoked, replaced — and its taps stay as history", async () => {
    const uid = band();
    const c = await issued(uid, A, held[3]!);
    await attendance.reportCredentialLost(
      { idempotencyKey: idem(), id: c.id },
      { authData: A.frontDesk },
    );
    const refused = await attendance.checkIn(
      { idempotencyKey: idem(), uid, gateId: gateA },
      { authData: A.frontDesk },
    );
    expect(refused).toMatchObject({ outcome: "refused", credentialStatus: "lost" });
    await attendance.revokeCredential(
      { idempotencyKey: idem(), id: c.id },
      { authData: A.frontDesk },
    );
    // A second revoke is a no-op.
    const again = await attendance.revokeCredential(
      { idempotencyKey: idem(), id: c.id },
      { authData: A.frontDesk },
    );
    expect(again.status).toBe("revoked");
    const fresh = await attendance.replaceCredential(
      { idempotencyKey: idem(), id: c.id, uid: band() },
      { authData: A.frontDesk },
    );
    expect(fresh.status).toBe("active");
    const orm = await getOrm();
    const history = await withTenant(orm, A.owner, (em) =>
      em.find(CheckinLogRow, { credentialId: c.id as never }, { filters: { scope: false } }),
    );
    expect(history.map((h) => h.outcome)).toContain("refused");
    const list = await attendance.listCredentials(
      { holderId: c.holderId },
      { authData: A.frontDesk },
    );
    expect(list.credentials.find((x) => x.id === c.id)).toMatchObject({
      status: "replaced",
      replacedBy: fresh.id,
    });
  });

  it("a live UID can't be issued twice", async () => {
    const uid = band();
    await issued(uid);
    await expect(
      attendance.issueCredential(
        { idempotencyKey: idem(), uid, kind: "nfc", holderKind: "athlete", holderId: athleteA },
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "already_exists" });
  });

  it("guardians can't issue credentials", async () => {
    await expect(
      attendance.issueCredential(
        {
          idempotencyKey: idem(),
          uid: band(),
          kind: "qr",
          holderKind: "athlete",
          holderId: athleteA,
        },
        { authData: A.guardian },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  describe("isolation", () => {
    it("A's UID tapped at B's gate is not_found", async () => {
      const uid = band();
      await issued(uid);
      await expect(
        attendance.checkIn(
          { idempotencyKey: idem(), uid, gateId: gateB },
          { authData: B.frontDesk },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
    });

    it("B can't use A's gate or touch A's credential", async () => {
      const uid = band();
      const c = await issued(uid);
      await expect(
        attendance.checkIn(
          { idempotencyKey: idem(), uid, gateId: gateA },
          { authData: B.frontDesk },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        attendance.revokeCredential(
          { idempotencyKey: idem(), id: c.id },
          { authData: B.frontDesk },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
      const theirs = await attendance.listCredentials({}, { authData: B.frontDesk });
      expect(theirs.credentials.some((x) => x.id === c.id)).toBe(false);
    });

    it("withTenant(B) sees none of A's credentials, gates or taps", async () => {
      const orm = await getOrm();
      const count = (w: OpsWorld) =>
        withTenant(orm, w.owner, async (em) => ({
          creds: await em.count(
            AccessCredentialRow,
            { tenantId: A.tenantId as never },
            { filters: { scope: false } },
          ),
          gates: await em.count(GateRow, { id: gateA as never }, { filters: { scope: false } }),
        }));
      expect((await count(A)).gates).toBe(1);
      expect(await count(B)).toEqual({ creds: 0, gates: 0 });
    });

    it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
      const orm = await getOrm();
      const n = await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(
          `SELECT (SELECT COUNT(*) FROM access_credentials) + (SELECT COUNT(*) FROM gates)
                + (SELECT COUNT(*) FROM checkin_logs) AS n`,
        ),
      );
      expect(Number(n[0]!.n)).toBe(0);
    });
  });
});
