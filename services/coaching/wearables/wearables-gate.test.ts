import { readFileSync } from "node:fs";
import { join } from "node:path";

import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, wearables } from "~encore/clients";

import { buildTestWorld, type TestWorld } from "../../academy/people/testing";
import type { AuthData } from "../../lib/auth-data";
import {
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  moduleOverride,
  outcomeOf,
} from "../../lib/testing";
import { gate } from "./gate";

/*
 * The wearables module gate (ACA-2583): with `wearables` off for an academy, connecting,
 * confirming and disconnecting Footbar, an athlete's link, sessions, team and event load, EPTS
 * quotes, fetches and timelines and the Settings integration page refuse with `module_off`.
 * Footbar's own browser callback and webhook stay open (the provider calls them). With the module
 * on, nothing is refused by the gate.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });
const HAND_WRITTEN = ["connect.ts", "epts.ts"].map((f) => join(__dirname, f));

/** The handlers of the generated endpoints (api.ts): each starts with the gate. */
const HANDLERS: Record<string, string[]> = {
  "connect.ts": ["footbarStatusHandler", "disconnectFootbarHandler"],
  "epts.ts": ["fetchEptsHandler", "eptsTimelineHandler"],
  "integration.ts": ["footbarIntegrationHandler"],
  "sessions.ts": [
    "wearableSessionsHandler",
    "wearableSessionHandler",
    "teamLoadHandler",
    "eventLoadHandler",
  ],
};

/** The first statement of `export async function <name>(` in `src`. */
function firstStatement(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  if (start < 0) return "";
  const open = src.indexOf("> {\n", start);
  return src.slice(open + 4, src.indexOf("\n", open + 4)).trim();
}

/** Switches `wearables` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "wearables", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** Representative endpoints, generated and hand-written (the gate answers before any read). */
function calls(w: TestWorld): Record<string, (a: AuthData) => Promise<unknown>> {
  const athleteId = newPublicId("athlete");
  return {
    footbarIntegration: (a) => wearables.footbarIntegration(as(a)),
    footbarStatus: (a) => wearables.footbarStatus({ athleteId }, as(a)),
    wearableSessions: (a) => wearables.wearableSessions({ teamId: w.teams.u10.id }, as(a)),
    connectFootbar: (a) => wearables.connectFootbar({ athleteId, consent: true }, as(a)),
    confirmFootbarConnect: (a) =>
      wearables.confirmFootbarConnect({ athleteId, state: "gate-state" }, as(a)),
    quoteEpts: (a) =>
      wearables.quoteEpts({ wearableSessionId: newPublicId("wearableSession") }, as(a)),
  };
}

describe("wearables gate: which endpoints it covers", () => {
  it("every hand-written exposed endpoint calls the gate, except Footbar's callback", () => {
    expect(exposedEndpoints(HAND_WRITTEN)).toEqual(
      [...endpointsGatedAs(HAND_WRITTEN, "wearables"), "footbarCallback"].sort(),
    );
  });

  it("every generated endpoint's handler starts with the gate", () => {
    for (const [file, names] of Object.entries(HANDLERS)) {
      const src = readFileSync(join(__dirname, file), "utf8");
      for (const name of names)
        expect({ name, first: firstStatement(src, name) }).toEqual({
          name,
          first: 'await gate.requireModule("wearables", a.tenantID);',
        });
    }
  });
});

describe("wearables gate: the module is off", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("wrgate");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("refuses each one with module_off", async () => {
    for (const [name, call] of Object.entries(calls(w)))
      expect({ name, c: await outcomeOf(call(w.owner)) }).toEqual({ name, c: OFF });
  });

  it("names the reason", async () => {
    await expect(wearables.footbarIntegration(as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/wearables module isn't switched on/),
    });
  });
});

describe("wearables gate: the module is on", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("wron");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("nothing is refused by the gate", async () => {
    for (const [name, call] of Object.entries(calls(w)))
      expect({ name, c: await outcomeOf(call(w.owner)) }).not.toEqual({ name, c: OFF });
  });

  it("the integration page answers", async () => {
    expect(await outcomeOf(wearables.footbarIntegration(as(w.owner)))).toBe("ok");
  });
});
