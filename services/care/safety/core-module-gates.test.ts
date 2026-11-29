import type { ModuleKey } from "@academorix/api";
import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { config, safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { coreModules } from "../../lib/flag-answer";
import {
  authAs,
  endpointsGatedAs,
  gateTestOperator,
  globalModuleOverride,
  idem,
  moduleEndpoints,
  moduleFiles,
  outcomeOf,
} from "../../lib/testing";
import { gate } from "./gate";

/*
 * The core module gates of safety's pickup, incident, safeguarding, concern, credential, consent, access log and emergency endpoints (CTO ruling D2 (a), ACA-2630): every exposed endpoint of each
 * module's paths in packages/academorix/api/src/flags.gates.ts calls the module's gate (or is named
 * open there with its reason). Switched off for every academy (an operator's global override, the
 * one switch of a core module: no academy can override it), each one refuses with `module_off`
 * before it reads anything; back on, the gate refuses none of them.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });
type Call = (a: AuthData) => Promise<unknown>;

/** Representative endpoints of each module, with well-typed requests (the gate answers first). */
const CASES: [ModuleKey, Record<string, Call>][] = [
  [
    "pickup",
    {
      safetySettings: (a) => safety.safetySettings(as(a)),
    },
  ],
  [
    "incidents",
    {
      adminIncidents: (a) => safety.adminIncidents(as(a)),
      incidents: (a) => safety.incidents({}, as(a)),
    },
  ],
  [
    "safeguarding",
    {
      safeguardingCases: (a) => safety.safeguardingCases(as(a)),
    },
  ],
  [
    "raiseConcern",
    {
      raiseConcern: (a) =>
        safety.raiseConcern(
          {
            idempotencyKey: idem(),
            athleteId: newPublicId("athlete"),
            category: "other",
            severity: "low",
            summary: "Module gate test",
          },
          as(a),
        ),
    },
  ],
  [
    "credentials",
    {
      credentialBoard: (a) => safety.credentialBoard(as(a)),
    },
  ],
  [
    "consents",
    {
      consentReport: (a) => safety.consentReport(as(a)),
    },
  ],
  [
    "accessLog",
    {
      adminAccessLog: (a) => safety.adminAccessLog({}, as(a)),
    },
  ],
  [
    "emergency",
    {
      emergencyBroadcasts: (a) => safety.emergencyBroadcasts(as(a)),
      myEmergencyAlerts: (a) => safety.myEmergencyAlerts(as(a)),
    },
  ],
];

/** A member of an academy: the gate answers before any permission or read. */
const member = () => authAs({ tenantID: newPublicId("tenant"), name: "Gate test" });

/** Switches `key` for every academy as an operator would, then drops the cached answers. */
async function setEveryAcademy(key: ModuleKey, value: boolean | null) {
  await config.setFlagOverride(globalModuleOverride(key, value), { authData: gateTestOperator });
  gate.reset();
}

describe("core module gates: which endpoints they cover", () => {
  it("each module here is core", () => {
    expect(CASES.map(([key]) => key).filter((key) => !coreModules().includes(key))).toEqual([]);
  });

  it.each(CASES)(
    "%s: every exposed endpoint of its paths is gated, minus the open list",
    (key, calls) => {
      expect(endpointsGatedAs(moduleFiles(key), key)).toEqual(moduleEndpoints(key));
      for (const name of Object.keys(calls)) expect(moduleEndpoints(key)).toContain(name);
    },
  );
});

describe("core module gates: switched off for every academy, then back on", () => {
  it.each(CASES)("%s: refuses each call with module_off, then refuses none", async (key, calls) => {
    const a = member();
    await setEveryAcademy(key, false);
    try {
      for (const [name, call] of Object.entries(calls))
        expect({ name, c: await outcomeOf(call(a)) }).toEqual({ name, c: OFF });
    } finally {
      await setEveryAcademy(key, null);
    }
    for (const [name, call] of Object.entries(calls))
      expect({ name, off: (await outcomeOf(call(a))) === OFF }).toEqual({ name, off: false });
  });

  it("names the module in the refusal", async () => {
    for (const [key, calls] of CASES.slice(0, 1))
      for (const call of Object.values(calls).slice(0, 1)) {
        await setEveryAcademy(key, false);
        try {
          await expect(call(member())).rejects.toMatchObject({
            code: "failed_precondition",
            message: expect.stringMatching(new RegExp(`The ${key} module isn't switched on`)),
          });
        } finally {
          await setEveryAcademy(key, null);
        }
      }
  });
});
