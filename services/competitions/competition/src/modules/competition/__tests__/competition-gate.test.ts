import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { competition, config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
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
} from "../../../../../../platform/service-kit/testing";
import { gate } from "../functions/gate.function";
import { world, type World } from "../../../__tests__/test-world";

/*
 * The competition module gate (ACA-2583): with `competition` off for an academy, competitions,
 * entries, results, ladders and the match-day log refuse with `module_off` before anything is
 * read or written, for every role. The fixture list and one fixture (the schedule's matches view,
 * the coach dashboard, the family's card), the team website pages (`teams`) and the past-matches
 * import (the schedule's migration import) are not this module's and keep answering. With the
 * module on, nothing is refused by the gate.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });
const file = (name: string) => join(__dirname, name);
const FILES = [
  "../actions/api.action.ts",
  "../actions/endpoints.action.ts",
  "../../ladders/actions/ladders.action.ts",
  "../../match_day/events/match-events.event.ts",
  "../actions/scoreboard-links.ts",
].map(file);
const ALL = [
  ...FILES,
  file("../actions/past-matches-import.action.ts"),
  file("../actions/site-results.action.ts"),
];
const FIXTURE = "fix_01JGATEGATEGATEGATEGATEGA";

/** The gated endpoints that call the gate themselves, right after the session. */
const DIRECT = [
  "addLadderPlayer",
  "archiveLadder",
  "cancelFixture",
  "challengeLadderPlayer",
  "competition",
  "competitions",
  "confirmFullTime",
  "createCompetition",
  "createLadder",
  "createScoreboardLink",
  "enterFixtureResult",
  "enterLadderResult",
  "forfeitLadderChallenge",
  "ladder",
  "ladders",
  "matchEventLog",
  "matchLive",
  "removeLadderPlayer",
  "reorderLadder",
  "rescheduleFixture",
  "revokeScoreboardLink",
  "scoreboardLinks",
  "syncMatchEvents",
  "updateLadder",
  "voidMatchEvent",
  "withdrawLadderChallenge",
];
/** The manager writes that pass through `manageCompetition`, which calls the gate first. */
const VIA_MANAGE = ["addCompetitionEntry", "archiveCompetition", "withdrawCompetitionEntry"];
/** Not this module's: they stay open. */
const OPEN = [
  "fixture",
  "fixtures",
  "importPastMatches",
  // public: the token is the credential; it answers null (never module_off) while the module is off
  "publicScoreboardLink",
  "saveTeamSite",
  "siteResultTeams",
  "teamSite",
];

/** Switches `competition` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "competition", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** A few gated endpoints with a well-typed request (the gate answers first). */
function calls(): Record<string, (a: AuthData) => Promise<unknown>> {
  return {
    competitions: (a) => competition.competitions({}, as(a)),
    ladders: (a) => competition.ladders({}, as(a)),
    matchEventLog: (a) => competition.matchEventLog({ fixtureId: FIXTURE }, as(a)),
    cancelFixture: (a) =>
      competition.cancelFixture({ idempotencyKey: idem(), fixtureId: FIXTURE }, as(a)),
    archiveCompetition: (a) =>
      competition.archiveCompetition({ idempotencyKey: idem(), id: "cmp_gate" }, as(a)),
    archiveLadder: (a) =>
      competition.archiveLadder({ idempotencyKey: idem(), id: "ldr_gate" }, as(a)),
  };
}

describe("competition gate: every endpoint is accounted for", () => {
  it("each gated endpoint calls the gate first; the rest are the open ones", () => {
    // the row's `calls` count too: the three manager writes gate through manageCompetition
    expect(endpointsGatedAs(FILES, "competition")).toEqual([...DIRECT, ...VIA_MANAGE].sort());
    const first = 'tenantCaller(); await gate.requireModule("competition", a.tenantID);';
    for (const e of FILES.flatMap((f) => declaredEndpoints(f)).filter((x) =>
      DIRECT.includes(x.name),
    )) {
      const next = e.body.slice(e.body.indexOf("tenantCaller();")).replace(/\s+/g, " ");
      expect({ name: e.name, gated: next.startsWith(first) }).toEqual({
        name: e.name,
        gated: true,
      });
    }
    for (const e of declaredEndpoints(file("../actions/endpoints.action.ts")).filter((x) =>
      VIA_MANAGE.includes(x.name),
    ))
      expect({ name: e.name, via: e.body.includes("manageCompetition(") }).toEqual({
        name: e.name,
        via: true,
      });
    expect(exposedEndpoints(ALL)).toEqual([...DIRECT, ...VIA_MANAGE, ...OPEN].sort());
  });

  it("every exposed endpoint of the module's paths is gated, minus the open-on-purpose list", () => {
    // manageCompetition is the map's `calls`: the three manager writes count through it
    expect(endpointsGatedAs(moduleFiles("competition"), "competition")).toEqual(
      moduleEndpoints("competition"),
    );
    expect(moduleEndpoints("competition")).toEqual([...DIRECT, ...VIA_MANAGE].sort());
    expect(exposedEndpoints(moduleFiles("competition"))).toEqual(
      [...DIRECT, ...VIA_MANAGE, ...OPEN].sort(),
    );
  });
});

describe("competition gate: the module is off", () => {
  let w: World;

  beforeAll(async () => {
    w = await world("cmpoff");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("refuses them with module_off, for every role", async () => {
    for (const who of [w.owner, w.coach, w.guardian]) {
      for (const [name, call] of Object.entries(calls())) {
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  it("names the module", async () => {
    await expect(competition.competitions({}, as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("The competition module isn't switched on"),
    });
  });

  it("the fixture list stays open (the schedule reads it)", async () => {
    expect(await outcomeOf(competition.fixtures({}, as(w.owner)))).toBe("ok");
  });
});

describe("competition gate: the module is on", () => {
  let w: World;

  beforeAll(async () => {
    w = await world("cmpon");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("nothing is refused by the gate", async () => {
    for (const who of [w.owner, w.coach]) {
      for (const [name, call] of Object.entries(calls())) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("the competitions list and the ladders answer", async () => {
    expect(await outcomeOf(competition.competitions({}, as(w.owner)))).toBe("ok");
    expect(await outcomeOf(competition.ladders({}, as(w.owner)))).toBe("ok");
  });
});
