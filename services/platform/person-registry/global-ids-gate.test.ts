import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, person_registry } from "~encore/clients";

import { buildTestWorld, type TestWorld } from "../../academy/people/testing";
import type { AuthData } from "../../lib/auth-data";
import {
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  moduleOverride,
  outcomeOf,
} from "../../lib/testing";
import { moduleGate } from "./gate";

/*
 * The Global IDs module gate (ACA-2583): with `globalIds` off for an academy, every exposed
 * person-registry endpoint (issue an Academorix ID, look one up, send, list, decide and end link
 * requests, the overview, a shared record and a member's own IDs) refuses with `module_off`,
 * after the registry's own enabled check. With the module on, nothing is refused by the gate.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });
const HAND_WRITTEN = ["registry.ts", "views.ts"].map((f) => join(__dirname, f));

/** The handlers of the generated endpoints (api.ts): each starts with the gate. */
const HANDLERS = [
  "registerPersonHandler",
  "sentLinksHandler",
  "decideLinkRequestHandler",
  "endLinkRequestHandler",
];

/** The first statement of `export async function <name>(` in `src`. */
function firstStatement(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  if (start < 0) return "";
  const open = src.indexOf("> {\n", start);
  return src.slice(open + 4, src.indexOf("\n", open + 4)).trim();
}

/** Switches `globalIds` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "globalIds", value), {
    authData: gateTestOperator,
  });
  moduleGate.reset();
}

/** Representative reads (the gate answers before any read). */
const calls: Record<string, (a: AuthData) => Promise<unknown>> = {
  linksOverview: (a) => person_registry.linksOverview(as(a)),
  receivedLinks: (a) => person_registry.receivedLinks(as(a)),
  myAcademorixIds: (a) => person_registry.myAcademorixIds(as(a)),
};

describe("global IDs gate: which endpoints it covers", () => {
  it("every hand-written exposed endpoint calls the gate", () => {
    expect(endpointsGatedAs(HAND_WRITTEN, "globalIds")).toEqual(exposedEndpoints(HAND_WRITTEN));
  });

  it("every generated endpoint's handler starts with the gate", () => {
    const src = readFileSync(join(__dirname, "links.ts"), "utf8");
    for (const name of HANDLERS)
      expect({ name, first: firstStatement(src, name) }).toEqual({
        name,
        first: 'await moduleGate.requireModule("globalIds", a.tenantID);',
      });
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
