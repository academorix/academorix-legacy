import { beforeAll, describe, expect, it, vi } from "vitest";
import { competition } from "~encore/clients";

import { idem } from "../../lib/testing";
import { draftFor, past, world, type World } from "./test-world";
import * as events from "../../platform/live/events";

/*
 * Live table invalidation: every committed write publishes a `record-changed` v1 notice
 * (ids only, no PII) so console tables refresh. One test per resource key.
 */

let w: World;
beforeAll(async () => {
  w = await world("live");
});

const PERSON_NAMES = ["P0", "P1", "U10Boys", "U12Girls"];

describe("live publish", () => {
  it("createCompetition publishes competition create", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const d = await competition.createCompetition(draftFor(w), { authData: w.owner });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "competition",
        id: d.competition.id,
        op: "create",
      }),
    );
    expect(typeof spy.mock.calls[0]![0]!.scopePath).toBe("string");
    const json = JSON.stringify(spy.mock.calls);
    for (const name of PERSON_NAMES) {
      expect(json).not.toContain(name);
    }
    spy.mockRestore();
  });

  it("enterFixtureResult publishes fixture update and competition update (standings change)", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const d = await competition.createCompetition(draftFor(w), { authData: w.owner });
    const fx = (
      await competition.fixtures(
        { competitionId: d.competition.id, oursOnly: true },
        { authData: w.owner },
      )
    ).fixtures;
    const f = fx[0]!;
    const ourSide = f.ourSide === "home" ? "home" : "away";
    const score =
      ourSide === "home"
        ? { kind: "score", home: 2, away: 1, decider: null }
        : { kind: "score", home: 1, away: 2, decider: null };

    spy.mockClear();
    await competition.enterFixtureResult(
      { idempotencyKey: idem(), fixtureId: f.id, version: f.version, result: score },
      { authData: w.coach },
    );
    expect(spy).toHaveBeenCalledTimes(2);
    const fixtureCall = spy.mock.calls.find((c) => c[0]!.resource === "fixture")!;
    expect(fixtureCall[0]).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "fixture",
      id: f.id,
      op: "update",
    });
    expect(typeof fixtureCall[0]!.scopePath).toBe("string");
    const compCall = spy.mock.calls.find((c) => c[0]!.resource === "competition")!;
    expect(compCall[0]).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      resource: "competition",
      id: d.competition.id,
      op: "update",
    });
    expect(typeof compCall[0]!.scopePath).toBe("string");
    const json = JSON.stringify(spy.mock.calls);
    for (const name of PERSON_NAMES) {
      expect(json).not.toContain(name);
    }
    spy.mockRestore();
  });

  it("rescheduleFixture publishes fixture update", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    const d = await competition.createCompetition(
      draftFor(w, { name: "Future", firstFixtureAt: past(-10), doubleRoundRobin: false }),
      { authData: w.owner },
    );
    const f = d.rounds[0]!.fixtures.find((x) => x.team)!;

    spy.mockClear();
    await competition.rescheduleFixture(
      { idempotencyKey: idem(), fixtureId: f.id, startsAt: past(-12) },
      { authData: w.owner },
    );
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        tenantId: w.tenantId,
        resource: "fixture",
        id: f.id,
        op: "update",
      }),
    );
    expect(typeof spy.mock.calls[0]![0]!.scopePath).toBe("string");
    const json = JSON.stringify(spy.mock.calls);
    for (const name of PERSON_NAMES) {
      expect(json).not.toContain(name);
    }
    spy.mockRestore();
  });

  it("permission denied publishes nothing", async () => {
    const spy = vi.spyOn(events.recordChanged, "publish").mockResolvedValue("msg");
    try {
      await competition.createCompetition(draftFor(w), { authData: w.coach });
      expect.fail("should have thrown");
    } catch (e) {
      expect((e as { code?: string }).code).toBe("permission_denied");
    }
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
