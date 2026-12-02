import { join } from "node:path";

import { newPublicId } from "@academorix/db";
import { FOOTBAR_CONSENT_TEXT_VERSION } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, wearables } from "~encore/clients";

import { buildTestWorld, type TestWorld } from "../../../../../people/src/__tests__/testing";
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
import { handleFootbarCallback } from "../actions/connect.action";
import { gate } from "../functions/gate.function";
import type { EventSource } from "../services/sessions.service";
import { consentGiverFixture } from "../../../contracts/testing/test-fixtures";
import {
  fakeFootbar,
  wearablesWorld,
  type WearablesWorld,
} from "../../../contracts/testing/test-world";
import { setFootbarFetchForTests } from "../services/footbar-config.service";

/*
 * The wearables module gate (ACA-2583): with `wearables` off for an academy, connecting,
 * confirming and disconnecting Footbar, an athlete's link, sessions, team and event load, EPTS
 * quotes, fetches and timelines and the Settings integration page refuse with `module_off`.
 * Footbar's own browser callback and webhook stay open (the provider calls them). With the module
 * on, nothing is refused by the gate.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });
const HAND_WRITTEN = ["../actions/connect.action.ts", "../actions/epts.action.ts"].map((f) =>
  join(__dirname, f),
);
const noEvents: EventSource = async () => [];

/** The generated endpoints (api.ts, `meta.module: "wearables"`). */
const GENERATED = [
  "disconnectFootbar",
  "eptsTimeline",
  "eventLoad",
  "fetchEpts",
  "footbarIntegration",
  "footbarStatus",
  "teamLoad",
  "wearableSession",
  "wearableSessions",
];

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
  it("every exposed endpoint of the module's paths calls the gate, minus the open-on-purpose list", () => {
    expect(endpointsGatedAs(moduleFiles("wearables"), "wearables")).toEqual(
      moduleEndpoints("wearables"),
    );
    // open on purpose: Footbar's own browser callback and webhook, both URL forms (the provider
    // calls them; an academy with the module off imports nothing, ACA-3064)
    expect(exposedEndpoints(moduleFiles("wearables"))).toEqual(
      [
        ...moduleEndpoints("wearables"),
        "footbarCallback",
        "footbarWebhook",
        "footbarWebhookByQuery",
      ].sort(),
    );
  });

  it("every hand-written exposed endpoint calls the gate, except Footbar's callback", () => {
    expect(exposedEndpoints(HAND_WRITTEN)).toEqual(
      [...endpointsGatedAs(HAND_WRITTEN, "wearables"), "footbarCallback"].sort(),
    );
  });

  it("every generated endpoint gates right after the session: before prepare, the replay and the transaction", () => {
    const api = declaredEndpoints(join(__dirname, "../actions/api.action.ts")).filter(
      (e) => e.exposed,
    );
    expect(api.map((e) => e.name).sort()).toEqual(GENERATED);
    const first = 'const a = tenantCaller(); await gate.requireModule("wearables", a.tenantID);';
    for (const e of api) {
      const body = e.body.replace(/\s+/g, " ");
      const gateAt = body.indexOf(first);
      const later = ["prepare", "requirePermission(", "idempotent(", "withTenant(", "getOrm("]
        .map((step) => body.indexOf(step))
        .filter((at) => at >= 0);
      expect({ name: e.name, gated: gateAt >= 0, first: later.every((at) => at > gateAt) }).toEqual(
        { name: e.name, gated: true, first: true },
      );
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

  it("refuses before the input check and any read (no transaction is opened)", async () => {
    // a malformed id would be invalid_argument from prepare; an unknown one not_found from a read
    expect(await outcomeOf(wearables.wearableSession({ id: "not-an-id" }, as(w.owner)))).toBe(OFF);
    expect(
      await outcomeOf(wearables.eptsTimeline({ wearableSessionId: "not-an-id" }, as(w.owner))),
    ).toBe(OFF);
    expect(
      await outcomeOf(
        wearables.fetchEpts(
          {
            idempotencyKey: idem(),
            wearableSessionId: newPublicId("wearableSession"),
            confirmationToken: "gate",
          },
          as(w.owner),
        ),
      ),
    ).toBe(OFF);
  });
});

describe("wearables gate: a replay while the module is off", () => {
  let w: WearablesWorld;
  /*
   * The athlete is a child: under the from-18 rule (ACA-2674, pinned on here) their guardian
   * connects Footbar; disconnecting stays with the owner, who holds `wearables.connect`.
   */
  const consentGiver = consentGiverFixture();

  beforeAll(async () => {
    consentGiver.pin();
    w = await wearablesWorld("wrrpl");
    setFootbarFetchForTests(fakeFootbar().fetch);
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    setFootbarFetchForTests(null);
    consentGiver.restore();
    await setModule(w.tenantId, null);
  });

  it("a replayed disconnect key answers module_off, not the answer stored while it was on", async () => {
    const started = await wearables.connectFootbar(
      {
        idempotencyKey: idem(),
        athleteId: w.athleteId,
        consent: true,
        shownTextVersion: FOOTBAR_CONSENT_TEXT_VERSION,
      },
      as(consentGiver.guardianOf(w)),
    );
    const callback = await handleFootbarCallback(
      { code: "fixture-code", state: started.state },
      noEvents,
    );
    expect(callback.outcome).toBe("connected");
    const req = { idempotencyKey: idem(), athleteId: w.athleteId, keepImported: false };
    const first = await wearables.disconnectFootbar(req, as(w.owner));
    expect(first.status).toBe("revoked");
    // while the module is on, the same key replays the stored answer
    expect(await wearables.disconnectFootbar(req, as(w.owner))).toEqual(first);
    await setModule(w.tenantId, false);
    expect(await outcomeOf(wearables.disconnectFootbar(req, as(w.owner)))).toBe(OFF);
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
