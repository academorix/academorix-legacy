import type { ModuleKey } from "@academorix/api";
import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { config, safety } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { coreModules } from "../../../../platform/service-kit/flag-answer";
import {
  authAs,
  endpointsGatedAs,
  gateTestOperator,
  globalModuleOverride,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "../../../../platform/service-kit/testing";
import { flagStoreUnreachableForTest } from "../../../../platform/config/src/modules/flags/services/store.service";
import { gate } from "../modules/safety/functions/gate";

/*
 * The core module gates of safety's pickup, incident, safeguarding, concern, credential, consent, access log and emergency endpoints (CTO ruling D2 (a), ACA-2630): every exposed endpoint of each
 * module's paths in packages/academorix/api/src/core/flags.gates.ts calls the module's gate (or is named
 * open there with its reason). The server gate never refuses a core module (CTO ruling 30 Nov, 22d
 * round 3): not with a stored OFF for every academy, not while config can't be read; and config
 * refuses an academy's override of it (no academy can switch a core module off).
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

describe("core module gates: never refused (CTO ruling 30 Nov, 22d round 3)", () => {
  it.each(CASES)(
    "%s: a stored OFF for every academy refuses none of its calls",
    async (key, calls) => {
      const a = member();
      await setEveryAcademy(key, false);
      try {
        for (const [name, call] of Object.entries(calls))
          expect({ name, off: (await outcomeOf(call(a))) === OFF }).toEqual({ name, off: false });
      } finally {
        await setEveryAcademy(key, null);
      }
    },
  );

  it.each(CASES)("%s: an unreadable flag store refuses none of its calls", async (_key, calls) => {
    const a = member();
    flagStoreUnreachableForTest(true);
    gate.reset();
    try {
      for (const [name, call] of Object.entries(calls))
        expect({ name, off: (await outcomeOf(call(a))) === OFF }).toEqual({ name, off: false });
    } finally {
      flagStoreUnreachableForTest(false);
      gate.reset();
    }
  });

  it.each(CASES)("%s: no academy can switch it off (config refuses the override)", async (key) => {
    const override = moduleOverride(newPublicId("tenant"), key, false);
    expect(await outcomeOf(config.setFlagOverride(override, { authData: gateTestOperator }))).toBe(
      "config_flag_cannot_be_overridden_at_layer",
    );
  });
});
