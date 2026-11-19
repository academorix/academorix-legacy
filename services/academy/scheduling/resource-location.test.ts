import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../lib/testing";
import { opsWorld, type OpsWorld } from "./test-world";

/*
 * A space's place on the map (Schedule → Map draws a venue with one as a pin; the demo seed gives the two demo venues
 * theirs). A save that omits it leaves it alone; a place outside the globe is refused.
 */

let w: OpsWorld;
let branch: string;
beforeAll(async () => {
  w = await opsWorld("reslocation");
  branch = (await scheduling.resources({}, { authData: w.owner })).items.find(
    (r) => r.id === w.resources.venue,
  )!.branchScopeId;
});

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? "unknown";
  }
};
const read = async (id: string) =>
  (await scheduling.resources({}, { authData: w.owner })).items.find((r) => r.id === id)!;

describe("a space's map location", () => {
  it("is saved with a new venue, kept when a later save omits it, and cleared by null", async () => {
    const venue = await scheduling.saveResource(
      {
        idempotencyKey: idem(),
        kind: "venue",
        name: "Map test venue",
        branchScopeId: branch,
        shared: false,
        location: { lat: 25.1795, lng: 55.2364 },
      },
      { authData: w.owner },
    );
    expect(venue.location).toEqual({ lat: 25.1795, lng: 55.2364 });
    expect((await read(venue.id)).location).toEqual({ lat: 25.1795, lng: 55.2364 });

    // A rename that says nothing about the place keeps it.
    await scheduling.saveResource(
      {
        idempotencyKey: idem(),
        id: venue.id,
        kind: "venue",
        name: "Map test venue renamed",
        branchScopeId: branch,
      },
      { authData: w.owner },
    );
    expect((await read(venue.id)).location).toEqual({ lat: 25.1795, lng: 55.2364 });

    // A new place replaces it, and null takes it off the map.
    await scheduling.saveResource(
      {
        idempotencyKey: idem(),
        id: venue.id,
        kind: "venue",
        name: "Map test venue renamed",
        branchScopeId: branch,
        location: { lat: 25.0784, lng: 55.1391 },
      },
      { authData: w.owner },
    );
    expect((await read(venue.id)).location).toEqual({ lat: 25.0784, lng: 55.1391 });
    await scheduling.saveResource(
      {
        idempotencyKey: idem(),
        id: venue.id,
        kind: "venue",
        name: "Map test venue renamed",
        branchScopeId: branch,
        location: null,
      },
      { authData: w.owner },
    );
    expect((await read(venue.id)).location ?? null).toBeNull();
  });

  it("refuses a place outside the globe or one that is not a number", async () => {
    for (const location of [
      { lat: 91, lng: 0 },
      { lat: 0, lng: 181 },
      { lat: Number.NaN, lng: 0 },
    ])
      expect(
        await failure(
          scheduling.saveResource(
            {
              idempotencyKey: idem(),
              kind: "venue",
              name: "Nowhere",
              branchScopeId: branch,
              location,
            },
            { authData: w.owner },
          ),
        ),
      ).toBe("InvalidArg");
  });
});
