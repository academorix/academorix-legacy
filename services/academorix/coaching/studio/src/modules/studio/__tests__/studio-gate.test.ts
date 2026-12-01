import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, studio } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../operations/scheduling/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import {
  declaredEndpoints,
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "#lib/testing";
import { gate } from "../functions/gate.function";

/*
 * The Coach Studio module gate (ACA-2583): with `studio` off for an academy, boards, drills,
 * formations, lineups, plans, props, curricula, the event map, a session's Studio items, the AI
 * proposals and drafts and a player's roles refuse with `module_off` before anything is read or
 * written, for every role. A team's lineups list (the schedule's matches view) and an athlete's
 * event map (the athlete profile) are read by other modules' screens and stay open. With the
 * module on, nothing is refused by the gate.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });
const FILES = [
  "../../ai/actions/ai.action.ts",
  "../../boards/actions/boards.action.ts",
  "../../library/actions/curricula.action.ts",
  "../../library/actions/drills.action.ts",
  "../../event_maps/actions/event-map.action.ts",
  "../../planning/actions/formations.action.ts",
  "../../planning/actions/lineups.action.ts",
  "../../planning/actions/plans.action.ts",
  "../../props/actions/props.action.ts",
  "../../ai/actions/session-draft.action.ts",
  "../../planning/actions/sessions.action.ts",
].map((f) => join(__dirname, f));
const OPEN = ["athleteEventMap", "studioLineups"];

/** Switches `studio` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "studio", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** A few gated endpoints with a well-typed request (the gate answers first). */
function calls(): Record<string, (a: AuthData) => Promise<unknown>> {
  return {
    studioTeams: (a) => studio.studioTeams(as(a)),
    studioBoards: (a) => studio.studioBoards({}, as(a)),
    studioDrills: (a) => studio.studioDrills({}, as(a)),
    studioCurricula: (a) => studio.studioCurricula({}, as(a)),
    myRoles: (a) => studio.myRoles(as(a)),
    archiveStudioProp: (a) =>
      studio.archiveStudioProp({ idempotencyKey: idem(), id: "prp_gate" }, as(a)),
  };
}

describe("studio gate: every endpoint is accounted for", () => {
  it("every exposed endpoint but the two open reads calls the gate first", () => {
    // every exposed endpoint of the module's paths (studio and studio-sync, a new file included),
    // minus the map's open-on-purpose list
    expect(endpointsGatedAs(moduleFiles("studio"), "studio")).toEqual(moduleEndpoints("studio"));
    expect(exposedEndpoints(moduleFiles("studio"))).toEqual(
      [...moduleEndpoints("studio"), ...OPEN].sort(),
    );
    const gated = exposedEndpoints(FILES).filter((n) => !OPEN.includes(n));
    expect(endpointsGatedAs(FILES, "studio")).toEqual(gated);
    const first = 'tenantCaller(); await gate.requireModule("studio", a.tenantID);';
    for (const e of FILES.flatMap((f) => declaredEndpoints(f)).filter((x) =>
      gated.includes(x.name),
    )) {
      const next = e.body.slice(e.body.indexOf("tenantCaller();")).replace(/\s+/g, " ");
      expect({ name: e.name, gated: next.startsWith(first) }).toEqual({
        name: e.name,
        gated: true,
      });
    }
    for (const name of OPEN) expect(endpointsGatedAs(FILES, "studio")).not.toContain(name);
  });

  it("the live board handshake (studio-sync) calls its gate first", () => {
    const stream = join(
      __dirname,
      "../../../../../studio-sync/src/modules/studio_sync/actions/stream.action.ts",
    );
    expect(endpointsGatedAs([stream], "studio")).toEqual(["studioSync"]);
  });
});

describe("studio gate: the module is off", () => {
  let w: OpsWorld;

  beforeAll(async () => {
    w = await opsWorld("stdoff");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("refuses them with module_off, for every role", async () => {
    for (const who of [w.owner, w.headCoach, w.coach, w.guardian]) {
      for (const [name, call] of Object.entries(calls())) {
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  it("names the module", async () => {
    await expect(studio.studioTeams(as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("The studio module isn't switched on"),
    });
  });

  it("the lineups list and an athlete's event map stay open", async () => {
    expect(await outcomeOf(studio.studioLineups({}, as(w.owner)))).toBe("ok");
    expect(
      await outcomeOf(studio.athleteEventMap({ athleteId: w.u10.athletes[0] ?? "" }, as(w.owner))),
    ).not.toBe(OFF);
  });
});

describe("studio gate: the module is on", () => {
  let w: OpsWorld;

  beforeAll(async () => {
    w = await opsWorld("stdon");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("nothing is refused by the gate", async () => {
    for (const who of [w.owner, w.headCoach]) {
      for (const [name, call] of Object.entries(calls())) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("the coach's teams and boards answer", async () => {
    expect(await outcomeOf(studio.studioTeams(as(w.headCoach)))).toBe("ok");
    expect(await outcomeOf(studio.studioBoards({}, as(w.headCoach)))).toBe("ok");
  });
});
