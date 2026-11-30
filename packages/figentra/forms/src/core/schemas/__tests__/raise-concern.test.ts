import { describe, expect, it } from "vitest";

import {
  RAISE_CONCERN_DEFAULTS,
  raiseConcernForm,
  type RaiseConcernWords,
} from "../raise-concern.schema";

const words: RaiseConcernWords = {
  athlete: "Athlete",
  athletePlaceholder: "Search your athletes",
  category: "What is it about?",
  urgency: "How urgent?",
  whatHappened: "What happened",
  whatHappenedPlaceholder: "What you saw or were told",
  athleteRequired: "Pick the athlete",
  categoryRequired: "Pick what it is about",
  urgencyRequired: "Pick how urgent it is",
  summaryTooShort: "Say a little more",
};
const ctx = {
  athletes: [{ id: "ath_1", label: "Sam Lee" }],
  categories: [{ id: "neglect", label: "Neglect" }],
  urgencies: [{ id: "medium", label: "Medium" }],
};
const form = raiseConcernForm(words);
const ok = {
  athleteId: "ath_1",
  category: "neglect",
  severity: "medium",
  summary: "Arrived with a bruise and would not say how.",
};

describe("raise a concern form (ACA-166)", () => {
  it("keeps the four fields, in the screen's order, with the console's words", () => {
    expect(form.fieldsFor(ctx).map((f) => [f.name, f.label])).toEqual([
      ["athleteId", "Athlete"],
      ["category", "What is it about?"],
      ["severity", "How urgent?"],
      ["summary", "What happened"],
    ]);
  });

  it("starts at medium urgency with nothing else filled in", () => {
    expect(RAISE_CONCERN_DEFAULTS).toEqual({
      athleteId: "",
      category: "",
      severity: "medium",
      summary: "",
    });
  });

  it("accepts a full concern and trims what happened", () => {
    const r = form.parse({ ...ok, summary: `  ${ok.summary}  ` }, ctx);
    expect(r).toEqual({ ok: true, data: ok });
  });

  it("needs the athlete, the category and the urgency", () => {
    const errors = form.validate({ ...ok, athleteId: "", category: "", severity: "" }, ctx);
    expect(errors.athleteId).toBe("Pick the athlete");
    expect(errors.category).toBe("Pick what it is about");
    expect(errors.severity).toBe("Pick how urgent it is");
  });

  it("needs at least ten characters about what happened, not counting spaces around it", () => {
    expect(form.validate({ ...ok, summary: "   ten chars!   " }, ctx).summary).toBeUndefined();
    expect(form.validate({ ...ok, summary: "  short  " }, ctx).summary).toBe("Say a little more");
  });
});
