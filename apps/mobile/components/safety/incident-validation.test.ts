import { validateIncidentDraft, type IncidentDraft } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * The incident report form routes a problem to its step by the start of the domain's sentence
 * (`app/safety/report-incident.tsx`): "Describe..." and "Record the first aid..." belong to the third
 * step, everything else to the second. This pins those two sentences; if the domain wording changes,
 * change the routing with it.
 */
const draft = (over: Partial<IncidentDraft>): IncidentDraft => ({
  athleteId: "ath_1",
  eventId: null,
  kind: "injury",
  occurredAt: "2026-01-01T10:00:00.000Z",
  location: "Pitch",
  bodyPart: "knee",
  description: "Fell during a drill and hurt the knee",
  firstAidGiven: "Ice",
  suspectedConcussion: false,
  outcome: "",
  ...over,
});
const now = new Date("2026-02-01T00:00:00.000Z");

describe("incident draft sentences used for step routing", () => {
  it("a short description starts with Describe", () => {
    expect(validateIncidentDraft(draft({ description: "short" }), now)).toMatch(/^Describe/);
  });
  it("missing first aid starts with Record the first aid", () => {
    expect(validateIncidentDraft(draft({ firstAidGiven: " " }), now)).toMatch(
      /^Record the first aid/,
    );
  });
  it("a body part problem is not on those two steps", () => {
    expect(validateIncidentDraft(draft({ bodyPart: null }), now)).not.toMatch(
      /^(Describe|Record the first aid)/,
    );
  });
});
