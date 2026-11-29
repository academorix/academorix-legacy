import type { ModuleKey } from "@academorix/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, safety } from "~encore/clients";

import { sessionLaterToday, soonSession } from "../../academy/scheduling/test-world";
import { gateTestOperator, globalModuleOverride, idem } from "../../lib/testing";
import { gate } from "./gate";
import { careWorld, code, giveFamilyConsent, settled, type CareWorld } from "./test-world";

/*
 * The family's safety home follows each module it shows (ACA-2630, verifier D1): `familySafety`
 * is open on purpose (its own cards are the family's), but the tracker and live codes are
 * `pickup`'s, the incidents to sign `incidents`' and the open alerts `emergency`'s. Switched off
 * for every academy (an operator's global override, the one switch of a core module), a module's
 * part answers empty while its own endpoint refuses with `module_off`; the other parts stay.
 */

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
  for (const key of ["pickup", "incidents", "emergency"] as const) await setEveryAcademy(key, null);
});

describe("familySafety: each module's part follows that module", () => {
  it("all on: every part is filled", async () => {
    expect(await parts()).toEqual(ALL);
  });

  it("pickup off: no tracker and no live codes, as sessionTracker refuses; back on, both return", async () => {
    await setEveryAcademy("pickup", false);
    try {
      expect(await parts()).toEqual({ ...ALL, tracker: false, codes: false });
      expect(await code(safety.sessionTracker({ athleteId: adam }, { authData: w.guardian }))).toBe(
        "failed_precondition",
      );
    } finally {
      await setEveryAcademy("pickup", null);
    }
    expect(await parts()).toEqual(ALL);
  });

  it("incidents off: nothing to sign is counted, as incidents refuses; back on, it is", async () => {
    await setEveryAcademy("incidents", false);
    try {
      expect(await parts()).toEqual({ ...ALL, incidents: false });
      expect(await code(safety.incidents({}, { authData: w.guardian }))).toBe(
        "failed_precondition",
      );
    } finally {
      await setEveryAcademy("incidents", null);
    }
    expect(await parts()).toEqual(ALL);
  });

  it("emergency off: no open alert is counted, as myEmergencyAlerts refuses; back on, it is", async () => {
    await setEveryAcademy("emergency", false);
    try {
      expect(await parts()).toEqual({ ...ALL, alerts: false });
      expect(await code(safety.myEmergencyAlerts({ authData: w.guardian }))).toBe(
        "failed_precondition",
      );
    } finally {
      await setEveryAcademy("emergency", null);
    }
    expect(await parts()).toEqual(ALL);
  });
});
