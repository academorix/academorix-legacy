import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES, type LngLat } from "../index";

/*
 * "Draw an area" on the coverage layer (design canvas, board CcCoverage), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities. A line goes
 * in; the places outside the drive time inside it, and its size, come out.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `coveragedraw-test-${(n += 1)}`;
})();

async function make(authorityId: string, role = "head_of_licensing") {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role)!;
  await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
  return api;
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

/** A square round a point, `d` degrees to each side. */
const around = ([lng, lat]: LngLat, d: number): LngLat[] => [
  [lng - d, lat - d],
  [lng + d, lat - d],
  [lng + d, lat + d],
  [lng - d, lat + d],
];

describe.each(AUTHORITIES)("draw an area on the coverage (%s)", (authorityId) => {
  it("is a read: listed in the registry, not among the writes", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.getDrawnArea).toBe("map");
    expect(OVERSIGHT_WRITES).not.toContain("getDrawnArea");
  });

  it("names the places a line holds, in the coverage's order, and how large it is", async () => {
    const api = await make(authorityId);
    const view = await api.getCoverage({ sport: "swimming", minutes: 20 });
    expect(view.gaps.length).toBeGreaterThan(2);
    const [first, second] = view.gaps;
    const one = await api.getDrawnArea({
      sport: "swimming",
      minutes: 20,
      polygon: around(first!.at, 0.01),
    });
    expect(one.gapIds).toContain(first!.id);
    expect(one.gapIds).not.toContain(second!.id);
    expect(one.km2).toBeGreaterThanOrEqual(10);
    // A line round every place holds all of them, whichever way round it was drawn.
    const lngs = view.gaps.map((g) => g.at[0]);
    const lats = view.gaps.map((g) => g.at[1]);
    const all: LngLat[] = [
      [Math.min(...lngs) - 0.1, Math.min(...lats) - 0.1],
      [Math.min(...lngs) - 0.1, Math.max(...lats) + 0.1],
      [Math.max(...lngs) + 0.1, Math.max(...lats) + 0.1],
      [Math.max(...lngs) + 0.1, Math.min(...lats) - 0.1],
    ];
    const everything = await api.getDrawnArea({ sport: "swimming", minutes: 20, polygon: all });
    expect(everything.gapIds).toEqual(view.gaps.map((g) => g.id));
    const wider = await api.getDrawnArea({
      sport: "swimming",
      minutes: 20,
      polygon: [...all].reverse(),
    });
    expect(wider).toEqual(everything);
    expect(everything.km2).toBeGreaterThan(one.km2);
  });

  it("holds nothing where no place outside the drive time lies", async () => {
    const api = await make(authorityId);
    const view = await api.getCoverage({ sport: "swimming", minutes: 20 });
    const [lng, lat] = view.gaps[0]!.at;
    const empty = await api.getDrawnArea({
      sport: "swimming",
      minutes: 20,
      polygon: around([lng + 2, lat + 2], 0.01),
    });
    expect(empty.gapIds).toEqual([]);
  });

  it("follows the drive time: a place inside it is no longer a gap to draw round", async () => {
    const api = await make(authorityId);
    const at20 = await api.getCoverage({ sport: "swimming", minutes: 20 });
    const at30 = await api.getCoverage({ sport: "swimming", minutes: 30 });
    const dropped = at20.gaps.find((g) => !at30.gaps.some((x) => x.id === g.id));
    if (!dropped) return;
    const drawn = await api.getDrawnArea({
      sport: "swimming",
      minutes: 30,
      polygon: around(dropped.at, 0.01),
    });
    expect(drawn.gapIds).not.toContain(dropped.id);
  });

  it("refuses a line that is not one", async () => {
    const api = await make(authorityId);
    const ask = (polygon: unknown) =>
      failure(() =>
        api.getDrawnArea({ sport: "swimming", minutes: 20, polygon: polygon as LngLat[] }),
      );
    for (const polygon of [
      [],
      [[55, 25]],
      [
        [55, 25],
        [56, 25],
      ],
      // a straight line
      [
        [55, 25],
        [56, 25],
        [57, 25],
      ],
      [
        [55, 25],
        [56, 25],
        [Number.NaN, 26],
      ],
      [
        [55, 25],
        [56, 25],
        [181, 26],
      ],
      Array.from({ length: 301 }, (_, i) => [55 + i / 1000, 25 + (i % 2) / 100]),
      "not a line",
    ]) {
      const error = await ask(polygon);
      expect(isApiError(error, "invalid_argument")).toBe(true);
      expect((error as { details: { field: string }[] }).details[0]!.field).toBe("polygon");
    }
  });

  it("answers not_found for a scope outside reach, and needs the map section", async () => {
    const api = await make(authorityId);
    const error = await failure(() =>
      api.getDrawnArea({
        sport: "swimming",
        minutes: 20,
        polygon: around([55, 25], 0.1),
        scope: "area_nowhere",
      }),
    );
    expect(isApiError(error, "not_found")).toBe(true);
    const calls = await make(authorityId, "call_centre");
    const denied = await failure(() =>
      calls.getDrawnArea({ sport: "swimming", minutes: 20, polygon: around([55, 25], 0.1) }),
    );
    expect(isApiError(denied, "permission_denied")).toBe(true);
  });
});
