/**
 * Incident kinds as an academy setting (`incidents.hiddenKinds`, ACA-2708): an academy (or Ops, for
 * every academy) switches kinds off, the report form offers the rest and the server refuses a new
 * report of a switched-off kind. Injury, illness and other are the safeguarding minimum and can
 * never be switched off: the setting refuses them and a stored value naming them is ignored.
 */
import { describe, expect, it } from "vitest";

import {
  HIDEABLE_INCIDENT_KINDS,
  hiddenIncidentKindsFrom,
  INCIDENT_KIND_LABELS,
  INCIDENT_KINDS,
  incidentKindsHiddenProblem,
  isIncidentKindOff,
  offeredIncidentKinds,
  SAFEGUARDING_INCIDENT_KINDS,
} from "../incident";

describe("incident kinds: academy setting with a safeguarding minimum (ACA-2708)", () => {
  it("the catalogue is the labels, in order; the minimum is injury, illness, other", () => {
    expect([...INCIDENT_KINDS]).toEqual(Object.keys(INCIDENT_KIND_LABELS));
    expect([...SAFEGUARDING_INCIDENT_KINDS]).toEqual(["injury", "illness", "other"]);
    expect([...HIDEABLE_INCIDENT_KINDS]).toEqual(["behaviour", "near_miss"]);
  });

  it("nothing stored offers every kind", () => {
    expect(offeredIncidentKinds()).toEqual([...INCIDENT_KINDS]);
    expect(offeredIncidentKinds([])).toEqual([...INCIDENT_KINDS]);
    expect(offeredIncidentKinds(null)).toEqual([...INCIDENT_KINDS]);
  });

  it("a switched-off kind is not offered and a new report of it is refused", () => {
    expect(offeredIncidentKinds(["near_miss"])).toEqual([
      "injury",
      "illness",
      "behaviour",
      "other",
    ]);
    expect(isIncidentKindOff("near_miss", ["near_miss"])).toBe(true);
    expect(isIncidentKindOff("behaviour", ["near_miss"])).toBe(false);
  });

  it("a stored value naming the minimum never switches it off", () => {
    const stored = ["injury", "illness", "other", "behaviour", "near_miss"];
    expect(hiddenIncidentKindsFrom(stored)).toEqual(["behaviour", "near_miss"]);
    expect(offeredIncidentKinds(stored)).toEqual(["injury", "illness", "other"]);
    for (const k of SAFEGUARDING_INCIDENT_KINDS) expect(isIncidentKindOff(k, stored)).toBe(false);
  });

  it("unknown or malformed stored values switch nothing off", () => {
    expect(hiddenIncidentKindsFrom(["nope", 3, null])).toEqual([]);
    expect(hiddenIncidentKindsFrom("near_miss")).toEqual([]);
    expect(hiddenIncidentKindsFrom(["near_miss", "near_miss"])).toEqual(["near_miss"]);
    expect(isIncidentKindOff("nope", ["nope"])).toBe(false);
  });

  it("the setting refuses the minimum, unknown kinds, repeats and non-lists", () => {
    expect(incidentKindsHiddenProblem([])).toBeNull();
    expect(incidentKindsHiddenProblem(["behaviour", "near_miss"])).toBeNull();
    expect(incidentKindsHiddenProblem(["injury"])).toMatch(/never be switched off/);
    expect(incidentKindsHiddenProblem(["other", "near_miss"])).toMatch(/never be switched off/);
    expect(incidentKindsHiddenProblem(["nope"])).toBe("Choose from the kinds listed");
    expect(incidentKindsHiddenProblem("near_miss")).toBe("Choose from the kinds listed");
    expect(incidentKindsHiddenProblem([3])).toBe("Choose from the kinds listed");
    expect(incidentKindsHiddenProblem(["near_miss", "near_miss"])).toBe("Each kind only once");
  });
});
