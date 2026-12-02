import type { ModuleKey } from "@academorix/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, safety } from "~encore/clients";

import {
  sessionLaterToday,
  soonSession,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import {
  gateTestOperator,
  globalModuleOverride,
  idem,
  outcomeOf,
} from "../../../../platform/service-kit/testing";
import { flagStoreUnreachableForTest } from "../../../../platform/config/src/modules/flags/services/store.service";
import { gate } from "../modules/safety/functions/gate";
import { careWorld, giveFamilyConsent, settled, type CareWorld } from "./test-world";

/*
 * The family's safety home and the core modules it shows (ACA-2630, verifier D1; CTO ruling 30 Nov,
 * 22d round 3): `familySafety` is open on purpose (its own cards are the family's); the tracker and
 * live codes are `pickup`'s, the incidents to sign `incidents`' and the open alerts `emergency`'s.
 * All three are core, and the server gate never refuses a core module: with a stored OFF for every
 * academy, or with config unreadable, every part stays filled and no endpoint answers `module_off`.
 */

const OFF = "module_off";
let w: CareWorld;
let adam = "";

/** Switches `key` for every academy as an operator would, then drops the cached answers. */
async function setEveryAcademy(key: ModuleKey, value: boolean | null) {
  await config.setFlagOverride(globalModuleOverride(key, value), { authData: gateTestOperator });
  gate.reset();
}

/** Which of Adam's parts the guardian's safety home fills. */
async function parts() {
  const fam = await safety.familySafety({ authData: w.guardian });
  const c = fam.children.find((x) => x.athleteId === adam);
  if (!c) throw new Error("Adam is not on his guardian's safety home");
  return {
    tracker: c.tracker.session !== null,
    codes: c.liveCodes > 0,
    incidents: c.incidentsAwaitingSignOff > 0,
    alerts: fam.openAlerts > 0,
  };
}

const ALL = { tracker: true, codes: true, incidents: true, alerts: true };

beforeAll(async () => {
  w = await careWorld("famgate");
  adam = w.u10.athletes[0] ?? "";
  await giveFamilyConsent(w.guardian);
  // Today's session for the tracker, a live code, an incident to sign and an open alert.
  await sessionLaterToday(w);
  await safety.issuePickupCode(
    { idempotencyKey: idem(), athleteId: adam, authorisationId: null },
    { authData: w.guardian },
  );
  await safety.reportIncident(
    {
      idempotencyKey: idem(),
      athleteId: adam,
      eventId: null,
      kind: "injury",
      occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
      location: "Pitch 1",
      bodyPart: "Knee",
      description: "Grazed knee in a sliding tackle.",
      firstAidGiven: "Cleaned and covered",
      suspectedConcussion: false,
      outcome: "Carried on training",
    },
    { authData: w.headCoach },
  );
  const alerted = await soonSession(w, 40);
  const b = await safety.sendEmergencyBroadcast(
    {
      idempotencyKey: idem(),
      kind: "lightning",
      title: "Lightning — pitch closed",
      message: "Lightning nearby. Training is paused; athletes are inside the clubhouse.",
      eventIds: [alerted],
      cancelSessions: false,
    },
    { authData: w.owner },
  );
  await settled(w, b.id);
}, 180_000);

afterAll(async () => {
  for (const key of CORE_PARTS) await setEveryAcademy(key, null);
});

const CORE_PARTS: readonly ModuleKey[] = ["pickup", "incidents", "emergency"];

/** Each core module's own endpoint for the guardian: none of them may answer module_off. */
async function refusals() {
  const as = { authData: w.guardian };
  return {
    pickup: (await outcomeOf(safety.sessionTracker({ athleteId: adam }, as))) === OFF,
    incidents: (await outcomeOf(safety.incidents({}, as))) === OFF,
    emergency: (await outcomeOf(safety.myEmergencyAlerts(as))) === OFF,
  };
}

const NONE = { pickup: false, incidents: false, emergency: false };

describe("familySafety: its core modules' parts are never closed", () => {
  it("all on: every part is filled", async () => {
    expect(await parts()).toEqual(ALL);
    expect(await refusals()).toEqual(NONE);
  });

  it.each(CORE_PARTS)(
    "%s with a stored OFF for every academy: every part stays filled, nothing refuses",
    async (key: ModuleKey) => {
      await setEveryAcademy(key, false);
      try {
        expect(await parts()).toEqual(ALL);
        expect(await refusals()).toEqual(NONE);
      } finally {
        await setEveryAcademy(key, null);
      }
    },
  );

  it("an unreadable flag store closes no part and refuses nothing", async () => {
    flagStoreUnreachableForTest(true);
    gate.reset();
    try {
      expect(await parts()).toEqual(ALL);
      expect(await refusals()).toEqual(NONE);
    } finally {
      flagStoreUnreachableForTest(false);
      gate.reset();
    }
  });
});
