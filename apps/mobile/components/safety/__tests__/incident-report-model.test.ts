import { describe, expect, it } from "vitest";

import {
  buildIncidentDraft,
  firstIncidentIssue,
  hhmm,
  todayAt,
  type IncidentFormFields,
} from "../incident-report-model";

// Local-time construction, so the tests hold in any time zone.
const NOW = new Date(2026, 10, 17, 10, 30, 45);

const fields = (over: Partial<IncidentFormFields> = {}): IncidentFormFields => ({
  athleteId: "ath_1" as IncidentFormFields["athleteId"],
  eventId: null,
  kind: "injury",
  at: "10:00",
  location: "Pitch 2",
  venue: undefined,
  bodyPart: "knee",
  description: "Fell during a drill and hurt the knee",
  firstAid: "Ice",
  concussion: false,
  outcome: "Went home with a parent",
  ...over,
});

describe("hhmm", () => {
  it("pads hours and minutes", () => {
    expect(hhmm(new Date(2026, 0, 1, 7, 5))).toBe("07:05");
    expect(hhmm(NOW)).toBe("10:30");
  });
});

describe("todayAt", () => {
  it("puts the time on today's date, seconds zero", () => {
    expect(todayAt("09:15", NOW)).toBe(new Date(2026, 10, 17, 9, 15, 0, 0).toISOString());
    expect(todayAt(" 9:15 ", NOW)).toBe(new Date(2026, 10, 17, 9, 15, 0, 0).toISOString());
  });
  it("rejects what is not a time", () => {
    expect(todayAt("24:00", NOW)).toBeNull();
    expect(todayAt("10:60", NOW)).toBeNull();
    expect(todayAt("noon", NOW)).toBeNull();
    expect(todayAt("", NOW)).toBeNull();
  });
  it("does not move the clock it is given", () => {
    const before = NOW.getTime();
    todayAt("01:00", NOW);
    expect(NOW.getTime()).toBe(before);
  });
});

describe("buildIncidentDraft", () => {
  it("is null until an athlete is chosen", () => {
    expect(buildIncidentDraft(fields({ athleteId: null }), NOW)).toBeNull();
  });
  it("trims, falls back to the venue and marks an unreadable time", () => {
    const d = buildIncidentDraft(
      fields({ location: "  ", venue: "Main hall", bodyPart: " ", at: "x", description: " text " }),
      NOW,
    )!;
    expect(d.location).toBe("Main hall");
    expect(d.bodyPart).toBeNull();
    expect(d.occurredAt).toBe("invalid");
    expect(d.description).toBe("text");
  });
});

describe("firstIncidentIssue (the old step routing, fixed clock)", () => {
  const issue = (over: Partial<IncidentFormFields> = {}, now = NOW) =>
    firstIncidentIssue(buildIncidentDraft(fields(over), now), now);

  it("a complete report has no issue", () => {
    expect(issue()).toBeNull();
  });
  it("no athlete: step 1", () => {
    expect(issue({ athleteId: null })).toEqual({ step: 1, reason: "chooseAthlete" });
  });
  it("no location (and no venue): step 2", () => {
    expect(issue({ location: " " })).toEqual({ step: 2, reason: "where" });
  });
  it("a time in the future: step 2, by the clock it is checked against", () => {
    expect(issue({ at: "10:31" })).toMatchObject({
      step: 2,
      sentence: "An incident can't be in the future",
    });
    expect(issue({ at: "10:30" })).toBeNull();
    // The same entry is fine a minute later: why the clock must stay fresh.
    expect(issue({ at: "10:31" }, new Date(2026, 10, 17, 10, 31, 5))).toBeNull();
  });
  it("a short description or missing first aid: step 3", () => {
    expect(issue({ description: "short" })).toMatchObject({ step: 3, reason: "sentence" });
    expect(issue({ firstAid: " " })).toMatchObject({ step: 3, reason: "sentence" });
  });
  it("an injury without a body part: step 2", () => {
    expect(issue({ bodyPart: " " })).toMatchObject({ step: 2, reason: "sentence" });
  });
  it("a missing outcome: step 3, after everything else passes", () => {
    expect(issue({ outcome: " " })).toEqual({ step: 3, reason: "outcome" });
  });
});

describe("firstIncidentIssue: the earliest step's problem comes first", () => {
  it("an empty body part on step 2 is reported before a short description on step 3", () => {
    const d = buildIncidentDraft(fields({ bodyPart: "", description: "short" }), NOW);
    const issue = firstIncidentIssue(d, NOW);
    expect(issue).toMatchObject({ step: 2, reason: "sentence", field: "bodyPart" });
  });

  it("with step 2 complete, a step-3 problem is still reported on step 3", () => {
    const d = buildIncidentDraft(fields({ description: "short" }), NOW);
    expect(firstIncidentIssue(d, NOW)).toMatchObject({ step: 3, field: "description" });
  });
});
