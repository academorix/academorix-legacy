import { describe, expect, it } from "vitest";

import {
  AUTHORITIES,
  NEXT,
  ON_SITE,
  ROUTINE,
  failure,
  key,
  make,
} from "../testing/inspection-spine-test-kit";

/*
 * The inspection spine, wave 2 (planning): what the plan sheet and the route screen read beyond wave 1.
 * The version of the kind's pack in force on the day of the visit (and what decides it), the pack version
 * on the visit rows, the authority's rule for one inspector in a row, whether the academy is told (a kind
 * whose rule is "either"), and where each planned stop stands (locked, started, reassigned, closed, amended).
 * Written against `OversightApi` and run for both sample authorities. Written, not run.
 */

const TODAY = "2026-11-14";

describe.each(AUTHORITIES)("planning, wave 2 (%s)", (authorityId) => {
  it("says which version of the pack the day of the visit decides, and the newer one it does not take", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const base = { academyId: "aca_elite", branchId: "br_elite_1", kind: "routine" } as const;
    const now = await t.api.getVisitPackProposal(base);
    expect(now.packVersion).toMatchObject({
      packId: "pack_routine",
      version: 3,
      inForceOn: TODAY,
    });
    expect(now.packVersion.newer).toBeUndefined();
    expect(now.packRef.version).toBe(3);
    // A day before the newest version came into force: the older one applies and the newer one is named.
    const older = await t.api.getVisitPackProposal({ ...base, date: "2026-04-01" });
    expect(older.packVersion).toMatchObject({
      version: 2,
      inForceOn: "2026-04-01",
      newer: { version: 3 },
    });
    expect(older.packRef.version).toBe(2);
    expect(older.items.length).toBeLessThan(now.items.length);
    const bad = await failure(() => t.api.getVisitPackProposal({ ...base, date: "soon" }));
    expect(bad.code).toBe("invalid_argument");
  });

  it("puts the kind and the pack version on the visit rows and the visit's own pack", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const view = await t.api.listInspections({ from: "2025-01-01", to: "2026-12-31" });
    const old = view.items.find((i) => i.id === ROUTINE)!;
    expect(old.visitKind).toBe("routine");
    // A routine visit made before the newest version came into force kept the older one.
    expect(old.packVersion).toBe(2);
    const follow = view.items.find((i) => i.id === ON_SITE)!;
    expect(follow.visitKind).toBe("follow_up");
    expect(follow.packVersion).toBe(3);
    // The list narrows to one of the nine kinds.
    const onlyFollowUps = await t.api.listInspections({
      from: "2025-01-01",
      to: "2026-12-31",
      visitKind: "follow_up",
    });
    expect(onlyFollowUps.items.length).toBeGreaterThan(0);
    expect(onlyFollowUps.items.every((i) => i.visitKind === "follow_up")).toBe(true);
    const badKind = await failure(() =>
      t.api.listInspections({ from: "2025-01-01", to: "2026-12-31", visitKind: "nope" as never }),
    );
    expect(badKind.code).toBe("invalid_argument");
    const entity = await t.api.getEntity({ kind: "inspection", id: ON_SITE });
    expect(entity).toMatchObject({ kind: "inspection", visitKind: "follow_up", packVersion: 3 });
    await t.official("inspector");
    const checklist = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    expect(checklist.pack?.version).toBe(3);
  });

  it("tells the planner the rule for one inspector in a row, and plans with the academy told or not", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const options = await t.api.getInspectionPlanOptions({ academyId: "aca_elite" });
    expect(options.rotation).toEqual({ maxInARow: 2, enforced: false });
    const inspector = options.inspectors[0]!.inspector.id;
    const plan = (over: object) =>
      t.api.planInspection({
        academyId: "aca_elite",
        branchId: "br_elite_1",
        date: "2026-12-03",
        time: "10:00",
        inspectorId: inspector,
        revision: options.revision,
        idempotencyKey: key(),
        ...over,
      } as never);
    // A kind whose rule is fixed takes no choice of notice.
    const fixed = await failure(() => plan({ visitKind: "routine", notice: "unannounced" }));
    expect(fixed.code).toBe("invalid_argument");
    expect(fixed.details.map((d) => d.field)).toContain("notice");
    const nonsense = await failure(() => plan({ visitKind: "measure_in_force", notice: "maybe" }));
    expect(nonsense.code).toBe("invalid_argument");
    const told = await plan({ visitKind: "measure_in_force" });
    expect(told.noticeToAcademy).toBe(true);
    const next = await t.api.getInspectionPlanOptions({ academyId: "aca_elite" });
    const quiet = await t.api.planInspection({
      academyId: "aca_elite",
      branchId: "br_elite_1",
      visitKind: "measure_in_force",
      notice: "unannounced",
      date: "2026-12-04",
      time: "11:00",
      inspectorId: inspector,
      revision: next.revision,
      idempotencyKey: key(),
    });
    expect(quiet.noticeToAcademy).toBe(false);
    expect(quiet.academyToldOn).toBeUndefined();
    expect(quiet.inspection.packVersion).toBe(3);
  });

  it("says where each planned stop stands: ready, started, locked, reassigned, and amended after the close", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const stops = async (date = TODAY) =>
      Object.fromEntries(
        (await t.api.getInspectionRoute({ date })).routes
          .flatMap((r) => r.stops)
          .map((s) => [s.inspection.id, s.lock]),
      );
    const first = await stops();
    expect(first[ON_SITE]).toEqual({ state: "started", presenceLock: "off" });
    expect(first[NEXT]).toEqual({ state: "ready", presenceLock: "off" });
    // The supervisor turns the presence lock on: a stop that is not started is locked until its place is confirmed.
    const rules = await t.api.getVisitRules();
    await t.api.saveVisitRules({
      revision: rules.revision,
      presenceLock: "on",
      idempotencyKey: key(),
    });
    const locked = await stops();
    expect(locked[NEXT]).toEqual({ state: "locked", presenceLock: "on" });
    expect(locked[ON_SITE]?.state).toBe("started");
    // A visit planned for another day only opens on its day.
    const options = await t.api.getInspectionPlanOptions({ academyId: "aca_elite" });
    const planned = await t.api.planInspection({
      academyId: "aca_elite",
      branchId: "br_elite_1",
      visitKind: "routine",
      date: "2026-12-05",
      time: "09:00",
      inspectorId: options.inspectors[0]!.inspector.id,
      revision: options.revision,
      idempotencyKey: key(),
    });
    expect((await stops("2026-12-05"))[planned.inspection.id]?.state).toBe("not_today");
    // The inspector returns the visit to the pool: it reads reassigned.
    await t.official("inspector", 1);
    await t.api.cannotMakeVisit({
      inspectionId: NEXT,
      reason: "breakdown",
      safetyAcknowledged: true,
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    expect((await stops())[NEXT]?.state).toBe("reassigned");
    // A closed visit that was amended says so, with how many and when.
    const day = (await t.api.getVisitChecklist({ inspectionId: ROUTINE })).inspection.date;
    expect((await stops(day))[ROUTINE]).toMatchObject({ state: "closed" });
    expect((await stops(day))[ROUTINE]?.amended).toBeUndefined();
    await t.api.amendVisit({
      inspectionId: ROUTINE,
      itemKey: "trade_licence",
      newValue: { kind: "on_file", state: "confirmed" },
      reason: "The register was read again after the visit.",
      idempotencyKey: key(),
    });
    const amended = (await stops(day))[ROUTINE]!;
    expect(amended.state).toBe("closed");
    expect(amended.amended?.count).toBe(1);
    expect(typeof amended.amended?.lastAt).toBe("string");
  });
});
