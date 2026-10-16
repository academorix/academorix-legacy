import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { PlacementRow } from "./entities";
import { getOrm } from "./orm";
import { applyEnrollment, onScopeChanged } from "./readmodel";

/*
 * wearables ← people.enrollment-changed / tenancy.scope-changed (the placements read model).
 * Handlers are called directly: `encore test` doesn't deliver Pub/Sub. The webhook and EPTS
 * job workers are covered in wearables.test.ts (`processFootbarWebhook`, `runEptsJob`).
 */

const world = () => {
  const tenantId = newPublicId("tenant");
  return {
    tenantId,
    base: { version: 1 as const, tenantId },
    inTenant: async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
      withTenant(await getOrm(), { tenantID: tenantId }, fn),
  };
};

const enrol = (
  w: ReturnType<typeof world>,
  over: {
    kind?: "started" | "ended";
    athleteId: string;
    teamId: string;
    scopePath?: string;
    occurredAt?: string;
    sportKey?: string;
  },
) => ({
  ...w.base,
  dedupeKey: `enr:${over.kind ?? "started"}:${over.athleteId}:${over.teamId}`,
  scopePath: over.scopePath ?? "acad.north.u10",
  kind: over.kind ?? ("started" as const),
  enrollmentId: newPublicId("enrollment"),
  athleteId: over.athleteId,
  teamId: over.teamId,
  seasonId: newPublicId("season"),
  sportKey: over.sportKey ?? "football",
  on: "2026-09-01",
  endReason: null,
  transferId: null,
  occurredAt: over.occurredAt ?? new Date().toISOString(),
});

describe("wearables ← people.enrollment-changed", () => {
  it("a started placement is active in its sport, an ended one inactive; redelivery is a no-op", async () => {
    const w = world();
    const athleteId = newPublicId("athlete");
    const teamId = newPublicId("team");
    const t0 = Date.now();
    const at = (ms: number) => new Date(t0 + ms).toISOString();
    await applyEnrollment(enrol(w, { athleteId, teamId, occurredAt: at(0) }));
    await applyEnrollment(enrol(w, { athleteId, teamId, occurredAt: at(0) })); // redelivery
    const rows = () => w.inTenant((em) => em.find(PlacementRow, {}, { filters: { scope: false } }));
    expect(await rows()).toMatchObject([
      { athleteId, teamId, sportKey: "football", active: true, scopePath: "acad.north.u10" },
    ]);

    await applyEnrollment(enrol(w, { kind: "ended", athleteId, teamId, occurredAt: at(2_000) }));
    expect(await rows()).toMatchObject([{ active: false }]);

    // An older message redelivered late never resurrects the placement.
    await applyEnrollment(enrol(w, { athleteId, teamId, occurredAt: at(1_000) }));
    expect(await rows()).toMatchObject([{ active: false }]);
    // A newer start (re-enrolment) does.
    await applyEnrollment(enrol(w, { athleteId, teamId, occurredAt: at(3_000) }));
    expect(await rows()).toMatchObject([{ active: true }]);
  });

  it("another academy never sees the placement", async () => {
    const w = world();
    const other = world();
    const athleteId = newPublicId("athlete");
    await applyEnrollment(enrol(w, { athleteId, teamId: newPublicId("team") }));
    expect(
      await other.inTenant((em) => em.count(PlacementRow, {}, { filters: { scope: false } })),
    ).toBe(0);
  });
});

describe("wearables ← tenancy.scope-changed (moved)", () => {
  it("rewrites the paths of the placements under the moved node and nothing else", async () => {
    const w = world();
    const athleteId = newPublicId("athlete");
    const moved = newPublicId("team");
    const stays = newPublicId("team");
    await applyEnrollment(enrol(w, { athleteId, teamId: moved, scopePath: "acad.north.u10" }));
    await applyEnrollment(enrol(w, { athleteId, teamId: stays, scopePath: "acad.south.u12" }));
    const scope = (over: Record<string, unknown>) => ({
      ...w.base,
      scopeId: newPublicId("scope"),
      kind: "moved" as const,
      type: "branch",
      path: "acad.east",
      oldPath: "acad.north",
      occurredAt: new Date().toISOString(),
      ...over,
    });
    const path = async (teamId: string) =>
      (
        await w.inTenant((em) =>
          em.findOneOrFail(
            PlacementRow,
            { athleteId: athleteId as never, teamId: teamId as never },
            { filters: { scope: false } },
          ),
        )
      ).scopePath;

    await onScopeChanged(scope({ kind: "renamed" }));
    await onScopeChanged(scope({ oldPath: null }));
    expect(await path(moved)).toBe("acad.north.u10");

    await onScopeChanged(scope({}));
    expect(await path(moved)).toBe("acad.east.u10");
    expect(await path(stays)).toBe("acad.south.u12");
  });
});
