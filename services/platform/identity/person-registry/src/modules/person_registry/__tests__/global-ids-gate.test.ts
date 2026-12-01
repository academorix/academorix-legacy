import { join } from "node:path";

import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, person_registry } from "~encore/clients";

import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../../academorix/academy/people/src/__tests__/testing";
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
 * The Global IDs module gate (ACA-2583): with `globalIds` off for an academy, every exposed
 * person-registry endpoint (issue an Academorix ID, look one up, send, list, decide and end link
 * requests, the overview, a shared record and a member's own IDs) refuses with `module_off`,
 * after the registry's own enabled check. With the module on, nothing is refused by the gate.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });
const HAND_WRITTEN = ["../actions/registry.action.ts", "../actions/views.action.ts"].map((f) =>
  join(__dirname, f),
);

/** The generated endpoints (api.ts, `meta.module: "globalIds"`). */
const GENERATED = ["decideLinkRequest", "endLinkRequest", "registerPerson", "sentLinks"];

/** Switches `globalIds` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "globalIds", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** Representative reads (the gate answers before any read). */
const calls: Record<string, (a: AuthData) => Promise<unknown>> = {
  linksOverview: (a) => person_registry.linksOverview(as(a)),
  receivedLinks: (a) => person_registry.receivedLinks(as(a)),
  myAcademorixIds: (a) => person_registry.myAcademorixIds(as(a)),
};

describe("global IDs gate: which endpoints it covers", () => {
  it("every exposed endpoint of person-registry calls the gate (nothing is open on purpose)", () => {
    expect(endpointsGatedAs(moduleFiles("globalIds"), "globalIds")).toEqual(
      moduleEndpoints("globalIds"),
    );
    expect(moduleEndpoints("globalIds")).toEqual(exposedEndpoints(moduleFiles("globalIds")));
  });

  it("every hand-written exposed endpoint calls the gate", () => {
    expect(endpointsGatedAs(HAND_WRITTEN, "globalIds")).toEqual(exposedEndpoints(HAND_WRITTEN));
  });

  it("every generated endpoint gates right after the registry check and the session", () => {
    const api = declaredEndpoints(join(__dirname, "../actions/api.action.ts")).filter(
      (e) => e.exposed,
    );
    expect(api.map((e) => e.name).sort()).toEqual(GENERATED);
    const first =
      'registryGate(); const a = tenantCaller(); await gate.requireModule("globalIds", a.tenantID);';
    for (const e of api) {
      const body = e.body.replace(/\s+/g, " ");
      const gateAt = body.indexOf(first);
      // before the input check, the permission, the row rule, the replay and the transaction
      const later = ["prepare", "authorise", "can(a,", "idempotent(", "withGlobal(", "getOrm("]
        .map((step) => body.indexOf(step))
        .filter((at) => at >= 0);
      expect({ name: e.name, gated: gateAt >= 0, first: later.every((at) => at > gateAt) }).toEqual(
        { name: e.name, gated: true, first: true },
      );
    }
  });
});

describe("global IDs gate: the module is off", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("gigate");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("refuses each one with module_off", async () => {
    for (const [name, call] of Object.entries(calls))
      expect({ name, c: await outcomeOf(call(w.owner)) }).toEqual({ name, c: OFF });
  });

  it("names the reason", async () => {
    await expect(person_registry.linksOverview(as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/globalIds module isn't switched on/),
    });
  });

  it("refuses before the input check, the permission and any read (no transaction is opened)", async () => {
    // a malformed athlete id is invalid_argument from prepare; an unknown link not_found from a read
    const bad = { idempotencyKey: idem(), athleteId: "not-an-id", dateOfBirth: "2014-3-2" };
    expect(await outcomeOf(person_registry.registerPerson(bad, as(w.owner)))).toBe(OFF);
    expect(await outcomeOf(person_registry.sentLinks(as(w.owner)))).toBe(OFF);
    const link = { idempotencyKey: idem(), id: newPublicId("personLink") };
    expect(
      await outcomeOf(person_registry.decideLinkRequest({ ...link, approve: false }, as(w.owner))),
    ).toBe(OFF);
    expect(await outcomeOf(person_registry.endLinkRequest(link, as(w.owner)))).toBe(OFF);
  });
});

describe("global IDs gate: a replay while the module is off", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("girpl");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("a replayed registerPerson key answers module_off, not the answer stored while it was on", async () => {
    const req = {
      idempotencyKey: idem(),
      athleteId: newPublicId("athlete"),
      dateOfBirth: "2014-03-02",
    };
    const first = await person_registry.registerPerson(req, as(w.owner));
    expect(first.created).toBe(true);
    // while the module is on, the same key replays the stored answer
    expect(await person_registry.registerPerson(req, as(w.owner))).toEqual(first);
    await setModule(w.tenantId, false);
    expect(await outcomeOf(person_registry.registerPerson(req, as(w.owner)))).toBe(OFF);
  });
});

describe("global IDs gate: the module is on", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("gion");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("nothing is refused by the gate", async () => {
    for (const [name, call] of Object.entries(calls))
      expect({ name, c: await outcomeOf(call(w.owner)) }).not.toEqual({ name, c: OFF });
  });

  it("the received link requests answer", async () => {
    expect(await outcomeOf(person_registry.receivedLinks(as(w.owner)))).toBe("ok");
  });
});
