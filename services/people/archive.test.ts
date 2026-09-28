import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildWorld, draft, idem, type TestWorld } from "./testing";

/*
 * Port of the athlete half of packages/api/src/fixtures/archive.test.ts: archiving is the
 * console's only "delete" — a reason is required, enrollments end, each id succeeds or fails
 * on its own, and archiving twice is a no-op. Teams / branches / seasons belong to structure;
 * its archive guard asks `teamEnrollmentCounts`.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let W: TestWorld;
beforeAll(async () => {
  W = await buildWorld("arc");
});

describe("archive athletes", () => {
  it("requires a reason and archives them (enrollments end)", async () => {
    const a = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    expect(
      await code(
        people.archiveAthletes(
          { idempotencyKey: idem(), ids: [a.athlete.id] },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const r = await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id], reason: "Moved abroad" },
      { authData: W.owner },
    );
    expect(r).toEqual({ archived: [a.athlete.id], failed: [] });
    const d = await people.getAthlete({ id: a.athlete.id }, { authData: W.owner });
    expect(d.athlete.status).toBe("archived");
    expect(d.enrollments.map((e) => e.endReason)).toEqual(["archived"]);
    expect(d.lastStatusChange).toMatchObject({ action: "archive", reason: "Moved abroad" });
  });

  it("is idempotent per record, and each id succeeds or fails on its own", async () => {
    const a = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    const b = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
    await people.requestTransfer(
      {
        idempotencyKey: idem(),
        enrollmentId: b.enrollment!.id,
        toTeamId: W.teams.u10b.id,
        effectiveOn: "2099-01-01",
        reason: "Move",
      },
      { authData: W.owner },
    );
    await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id], reason: "Left" },
      { authData: W.owner },
    );
    const r = await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id, b.athlete.id, "ath_nope"], reason: "Tidy-up" },
      { authData: W.owner },
    );
    expect(r.archived).toEqual([a.athlete.id]); // already archived: no-op success
    expect(r.failed.map((f) => f.id)).toEqual([b.athlete.id, "ath_nope"]);
    expect(r.failed[0]!.reason).toMatch(/open transfer/);
  });

  it("is for status roles only; the team guard counts active enrollments", async () => {
    const a = await people.createAthlete(draft(W.teams.swim.id) as never, {
      authData: W.frontDesk,
    });
    const r = await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id], reason: "x" },
      { authData: W.frontDesk },
    );
    expect(r.archived).toEqual([]);
    expect(r.failed[0]!.reason).toMatch(/can't archive/);
    const before = await people.teamEnrollmentCounts({
      tenantId: W.tenantId,
      teamIds: [W.teams.swim.id, W.teams.u12.id],
    });
    expect(before.counts[W.teams.u12.id]).toBe(0);
    expect(before.counts[W.teams.swim.id]).toBeGreaterThanOrEqual(1);
    await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [a.athlete.id], reason: "Left" },
      { authData: W.owner },
    );
    const after = await people.teamEnrollmentCounts({
      tenantId: W.tenantId,
      teamIds: [W.teams.swim.id],
    });
    expect(after.counts[W.teams.swim.id]).toBe(before.counts[W.teams.swim.id]! - 1);
  });
});
