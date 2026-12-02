import { join } from "node:path";

import type { ModuleKey } from "@academorix/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, development } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import {
  declaredEndpoints,
  endpointsGatedAs,
  gateTestOperator,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "#lib/testing";
import { gate } from "../functions/gate.function";
import { daysAgo, devWorld, type DevWorld } from "../../../__tests__/test-world";
import { syntheticName } from "../../../../../../platform/service-kit/synthetic-auth";

/*
 * Development's module gates (ACA-2583): `goals`, `performance`, `pathways` and `awards` each
 * refuse every exposed endpoint of their own with `module_off` while the module is off for the
 * academy, for every role, before anything is read or written; the player card, assessments,
 * the card-suggestion queue and gradings belong to none of them and keep answering. The queue
 * (pbSuggestions, decidePbSuggestion, wearableSuggestions) serves the mobile assess sheet and stays
 * open with `performance` off (CTO ruling Dev3, 28 Nov 2026), its own checks unchanged. With the
 * module on, nothing is refused by the gate.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });
const file = (name: string) => join(__dirname, name);
const API = file("../actions/api.action.ts");

/** Switches one module for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, key: ModuleKey, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, key, value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** Every exposed endpoint of `files` that is gated as `key` starts at the gate after the session. */
function startsAtTheGate(files: readonly string[], key: ModuleKey, names: readonly string[]) {
  const first = `tenantCaller(); await gate.requireModule("${key}", a.tenantID);`;
  for (const f of files)
    for (const e of declaredEndpoints(f).filter((x) => names.includes(x.name))) {
      const next = e.body.slice(e.body.indexOf("tenantCaller();")).replace(/\s+/g, " ");
      expect({ name: e.name, gated: next.startsWith(first) }).toEqual({
        name: e.name,
        gated: true,
      });
    }
}

interface ModuleCase {
  key: ModuleKey;
  files: string[];
  /** Every exposed endpoint gated as `key`, sorted. */
  gated: string[];
  /** A few of them with a well-typed request (the gate answers first). */
  calls: (w: DevWorld) => Record<string, (a: AuthData) => Promise<unknown>>;
  /** A read that answers `ok` for the owner while the module is on. */
  onRead: (w: DevWorld) => Promise<unknown>;
}

const CASES: ModuleCase[] = [
  {
    key: "goals",
    files: [file("../actions/api-goals.action.ts"), API],
    gated: [
      "athleteGoals",
      "checkInGoal",
      "cheerGoal",
      "confirmMilestone",
      "createGoal",
      "decideGoal",
      "dropGoal",
      "extendGoal",
      "goal",
      "goalOptions",
      "goalSettings",
      "saveGoalSettings",
      "teamGoals",
    ],
    calls: (w) => ({
      athleteGoals: (a) => development.athleteGoals({ athleteId: w.u10.athletes[0] ?? "" }, as(a)),
      teamGoals: (a) => development.teamGoals({ teamId: w.u10.id }, as(a)),
      goalSettings: (a) => development.goalSettings(as(a)),
      dropGoal: (a) =>
        development.dropGoal(
          { idempotencyKey: idem(), goalId: "gol_gate", reason: "module gate" },
          as(a),
        ),
    }),
    onRead: (w) => development.goalSettings(as(w.owner)),
  },
  {
    key: "performance",
    files: [file("../actions/api-tests.action.ts"), API],
    gated: [
      "athletePerformance",
      "normTable",
      "recordTestResults",
      "saveNormTable",
      "teamTestBoard",
      "testBattery",
      "testSession",
      "testSessions",
    ],
    calls: (w) => ({
      testSessions: (a) => development.testSessions({}, as(a)),
      athletePerformance: (a) =>
        development.athletePerformance({ athleteId: w.u10.athletes[0] ?? "" }, as(a)),
      normTable: (a) => development.normTable({ testKey: "sprint_20m" }, as(a)),
      saveNormTable: (a) =>
        development.saveNormTable(
          { idempotencyKey: idem(), testKey: "sprint_20m", rows: [] },
          as(a),
        ),
    }),
    onRead: (w) => development.testSessions({}, as(w.owner)),
  },
  {
    key: "pathways",
    files: [
      file("../actions/api-pathways.action.ts"),
      file("../actions/api-scouting.action.ts"),
      API,
    ],
    gated: [
      "addScoutingNote",
      "inviteProspectToTrial",
      "pathwayBoard",
      "pathways",
      "promoteAthlete",
      "recommendForPromotion",
      "savePathway",
      "saveProspect",
      "saveWatchList",
      "scoutingNotes",
      "scoutingOverview",
      "setWatchListEntry",
    ],
    calls: (w) => ({
      pathways: (a) => development.pathways(as(a)),
      scoutingOverview: (a) => development.scoutingOverview(as(a)),
      recommendForPromotion: (a) =>
        development.recommendForPromotion(
          {
            idempotencyKey: idem(),
            pathwayId: "pth_gate",
            athleteId: w.u10.athletes[0] ?? "",
            recommended: true,
          },
          as(a),
        ),
    }),
    onRead: (w) => development.pathways(as(w.owner)),
  },
  {
    key: "awards",
    files: [file("../actions/api-awards.action.ts"), API],
    gated: [
      "awardTemplates",
      "awards",
      "exportCertificatesPdf",
      "issueAward",
      "revokeAward",
      "saveAwardTemplate",
      "shareAward",
    ],
    calls: () => ({
      awardTemplates: (a) => development.awardTemplates(as(a)),
      awards: (a) => development.awards({}, as(a)),
      revokeAward: (a) =>
        development.revokeAward(
          { idempotencyKey: idem(), awardId: "awd_gate", reason: "module gate" },
          as(a),
        ),
    }),
    onRead: (w) => development.awardTemplates(as(w.owner)),
  },
];

describe("development gates: every module's endpoints call the gate first", () => {
  it.each(CASES)("$key", ({ key, files, gated }) => {
    expect(endpointsGatedAs(files, key)).toEqual(gated);
    // every exposed endpoint of the module's paths, minus the map's open-on-purpose list and the
    // endpoints of api.ts a sibling module gates
    expect(endpointsGatedAs(moduleFiles(key), key)).toEqual(moduleEndpoints(key));
    expect(moduleEndpoints(key)).toEqual(gated);
    startsAtTheGate(files, key, gated);
  });

  it("the endpoints that belong to no gated module stay ungated", () => {
    const keys: ModuleKey[] = ["goals", "performance", "pathways", "awards"];
    const open = ["playerCard", "athleteAssessments", "cardHistoryOf", "gradings", "grading"];
    for (const key of keys)
      for (const name of open) expect(endpointsGatedAs([API], key)).not.toContain(name);
    for (const name of ["pbSuggestions", "decidePbSuggestion"])
      expect(
        endpointsGatedAs([file("../actions/api-tests.action.ts")], "performance"),
      ).not.toContain(name);
  });
});

describe.each(CASES)("development gate $key: the module is off", ({ key, calls }) => {
  let w: DevWorld;

  beforeAll(async () => {
    w = await devWorld(`${key.slice(0, 5)}off`);
    await setModule(w.tenantId, key, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, key, null);
  });

  it("refuses its endpoints with module_off, for every role", async () => {
    for (const who of [w.owner, w.headCoach, w.coach, w.guardian]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  it("names the module", async () => {
    const [first] = Object.values(calls(w));
    if (!first) throw new Error("no call");
    await expect(first(w.owner)).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining(`The ${key} module isn't switched on`),
    });
  });

  it("the player card stays open", async () => {
    expect(
      await outcomeOf(
        development.athleteAssessments({ athleteId: w.u10.athletes[0] ?? "" }, as(w.owner)),
      ),
    ).toBe("ok");
  });
});

describe.each(CASES)("development gate $key: the module is on", ({ key, calls, onRead }) => {
  let w: DevWorld;

  beforeAll(async () => {
    w = await devWorld(`${key.slice(0, 5)}on`);
    await setModule(w.tenantId, key, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, key, null);
  });

  it("nothing is refused by the gate", async () => {
    for (const who of [w.owner, w.headCoach]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("a read answers", async () => {
    expect(await outcomeOf(onRead(w))).toBe("ok");
  });
});

describe("development gate performance: the card-suggestion queue stays open, its checks apply", () => {
  let w: DevWorld;
  let suggestionId = "";

  beforeAll(async () => {
    w = await devWorld("pbqoff");
    // A PB (baseline, then a better time) and a wearable proposal, queued while the module was on.
    await setModule(w.tenantId, "performance", true);
    const athleteId = w.u10.athletes[0] ?? "";
    const times: { days: number; value: number }[] = [
      { days: 30, value: 4.2 },
      { days: 10, value: 3.7 },
    ];
    for (const { days, value } of times)
      await development.recordTestResults(
        {
          idempotencyKey: idem(),
          teamId: w.u10.id,
          testedOn: daysAgo(days),
          results: [{ athleteId, testKey: "sprint_20m", value }],
        },
        as(w.coach),
      );
    // The wearable proposal is for another U10 athlete: on the same athlete's `pac` it would
    // supersede the PB's pending suggestion (supersedePending), as it would in production.
    await development.proposeCardSuggestion(
      {
        athleteId: w.u10.athletes[1] ?? "",
        enrollmentId: w.u10.enrollments[1] ?? "",
        source: "wearable",
        attribute: "pac",
        to: 72,
        basis: "Best sprint 8.4 m/s",
      },
      as(w.owner),
    );
    await setModule(w.tenantId, "performance", false);
    const q = await development.pbSuggestions({ status: "pending" }, as(w.coach));
    suggestionId = q.suggestions.find((s) => s.source === "test")?.id ?? "";
  });

  afterAll(async () => {
    await setModule(w.tenantId, "performance", null);
  });

  it("the athlete's coach still reads both queues", async () => {
    expect(suggestionId).not.toBe("");
    expect((await development.wearableSuggestions({}, as(w.coach))).suggestions.length).toBe(1);
  });

  it("families never see a draft; another team's coach sees none of these", async () => {
    for (const who of [w.guardian, w.otherGuardian, w.otherCoach]) {
      expect((await development.pbSuggestions({}, as(who))).suggestions).toEqual([]);
      expect((await development.wearableSuggestions({}, as(who))).suggestions).toEqual([]);
    }
  });

  it("only the athlete's coach decides", async () => {
    const decide = (who: AuthData) =>
      development.decidePbSuggestion(
        { idempotencyKey: idem(), suggestionId, decision: "approve" },
        as(who),
      );
    for (const who of [w.guardian, w.otherGuardian, w.otherCoach])
      expect({ who: syntheticName(who), c: await outcomeOf(decide(who)) }).toEqual({
        who: syntheticName(who),
        c: "development_suggestion_not_found",
      });
    expect(await outcomeOf(decide(w.coach))).toBe("ok");
  });
});
