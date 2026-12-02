import { validateIncidentDraft, type IncidentDraft } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  INCIDENT_FIELD_STEP,
  firstIncidentIssue,
  incidentFieldProblem,
  type IncidentField,
} from "../incident-report-model";

/*
 * The incident report form finds the step of a problem by a stable field code (`incidentFieldProblem`),
 * never by the start of the domain's English sentence. The domain still says whether a draft is refused;
 * these cases pin that the two agree on every rule, so a reworded sentence can never move a problem to
 * the wrong step, and a new domain rule is noticed here.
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
  outcome: "Went home",
  ...over,
});
const now = new Date("2026-02-01T00:00:00.000Z");

const CASES: [IncidentField, Partial<IncidentDraft>, 2 | 3][] = [
  ["kind", { kind: "nonsense" as IncidentDraft["kind"] }, 2],
  ["when", { occurredAt: "invalid" }, 2],
  ["future", { occurredAt: "2026-03-01T10:00:00.000Z" }, 2],
  ["description", { description: "short" }, 3],
  ["bodyPart", { bodyPart: null }, 2],
  ["firstAid", { firstAidGiven: " " }, 3],
  ["concussion", { kind: "near_miss", suspectedConcussion: true, bodyPart: null }, 2],
];

describe("incident field codes agree with the domain's rules", () => {
  it("a valid draft has neither a sentence nor a field problem", () => {
    expect(validateIncidentDraft(draft({}), now)).toBeNull();
    expect(incidentFieldProblem(draft({}), now)).toBeNull();
  });

  for (const [field, over, step] of CASES)
    it(`${field}: refused by the domain, coded, and on step ${step}`, () => {
      const d = draft(over);
      expect(validateIncidentDraft(d, now)).not.toBeNull();
      expect(incidentFieldProblem(d, now)).toBe(field);
      expect(INCIDENT_FIELD_STEP[field]).toBe(step);
      expect(firstIncidentIssue(d, now)).toMatchObject({ reason: "sentence", field, step });
    });

  it("the first problem wins in the domain's order", () => {
    const d = draft({ description: "short", firstAidGiven: "", bodyPart: null });
    expect(incidentFieldProblem(d, now)).toBe("description");
  });
});
