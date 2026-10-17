import { describe, expect, it } from "vitest";

import { leakedTerms } from "./checks";

describe("leakedTerms", () => {
  it("flags special-category terms the model introduced, in en / ar / ru", () => {
    expect(leakedTerms("Omar missed training with a knee injury.", "Task: brief")).toEqual([
      "injur",
    ]);
    expect(leakedTerms("غاب عمر بسبب إصابة في الركبة", "Task: brief")).toEqual(["إصاب"]);
    expect(leakedTerms("Омар пропустил из-за травмы", "Task: brief")).toEqual(["травм"]);
  });

  it("passes terms the person sent and ordinary sports words", () => {
    expect(leakedTerms("Ali was injured in the match.", "From the user: Ali injured")).toEqual([]);
    expect(leakedTerms("Strong first touch, 12 of 14 sessions.", "Task: brief")).toEqual([]);
  });
});
