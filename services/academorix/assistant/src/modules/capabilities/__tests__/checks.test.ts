import { describe, expect, it } from "vitest";

import {
  checkDraft,
  languageCheck,
  leakedTerms,
  ratingPhrases,
} from "../functions/checks.function";

describe("checkDraft", () => {
  const ok = { pass: true, expected: "en", foreignWords: 0 };
  // f73a362ad9 (ACA-1310) added the layout-claims check to every draft's results.
  const noLayoutClaim = { pass: true, phrases: [] };
  it("records every result on the draft; any failed check fails the draft", () => {
    expect(checkDraft("Strong first touch.", "Task: brief", "en", 1)).toEqual({
      pass: true,
      attempts: 1,
      leak: { pass: true, terms: [] },
      ratings: { pass: true, phrases: [] },
      language: ok,
      layout: noLayoutClaim,
    });
    expect(checkDraft("Out with a knee injury.", "Task: brief", "en", 2)).toEqual({
      pass: false,
      attempts: 2,
      leak: { pass: false, terms: ["injur"] },
      ratings: { pass: true, phrases: [] },
      language: ok,
      layout: noLayoutClaim,
    });
    expect(checkDraft("Omar is a 6/10, a solid term.", "Task: brief", "en", 1)).toMatchObject({
      pass: false,
      ratings: { pass: false, phrases: ["6/10"] },
    });
  });
});

describe("ratingPhrases", () => {
  it("flags grades and rankings the model introduced, in en / ar / ru", () => {
    expect(ratingPhrases("He is a 6/10.", "Task")).toEqual(["6/10"]);
    expect(ratingPhrases("Rated 7 out of 10.", "Task")).toEqual(["out of 10"]);
    expect(ratingPhrases("The worst in the squad at pressing.", "Task")).toEqual([
      "worst in the squad",
    ]);
    expect(ratingPhrases("هو الأضعف في الفريق", "Task")).toEqual(["الأضعف"]);
    expect(ratingPhrases("Он худший в команде", "Task")).toEqual(["худш"]);
  });

  it("passes counts, fractions of things, and what the person typed", () => {
    expect(ratingPhrases("Came to 8/10 sessions.", "Task")).toEqual([]);
    expect(ratingPhrases("Strong first touch, 12 of 14 sessions.", "Task")).toEqual([]);
    expect(ratingPhrases("You asked about 6/10.", "From the user: is he a 6/10?")).toEqual([]);
  });
});

describe("languageCheck", () => {
  it("fails an answer the model wrote in another language", () => {
    const r = languageCheck("Omar had a strong week and scored twice in training.", "Task", "ar");
    expect(r).toMatchObject({ pass: false, expected: "ar" });
    expect(r.foreignWords).toBeGreaterThanOrEqual(5);
    expect(languageCheck("Омар хорошо провёл неделю и дважды забил", "Task", "en").pass).toBe(
      false,
    );
  });

  it("passes the right script, copied names and notes, and a few stray words", () => {
    expect(languageCheck("قدم عمر أسبوعًا قويًا وسجل هدفين", "Task", "ar").pass).toBe(true);
    expect(
      languageCheck("Good pressing drill — ملاحظة المدرب", "Notes: Good pressing drill", "ar").pass,
    ).toBe(true);
    expect(languageCheck("[test model] Task: brief", "Task: brief", "ru").pass).toBe(true);
  });
});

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

describe("specialTerms (the server's free-text guard, C6 / C7)", () => {
  it("finds health and safeguarding words in EN / AR / RU; ordinary questions pass", async () => {
    const { specialTerms } = await import("../functions/checks.function");
    expect(specialTerms("Is Maya's asthma better?")).toEqual(["asthma"]);
    expect(specialTerms("هل الإصابة خطيرة؟").length).toBeGreaterThan(0);
    expect(specialTerms("У него травма колена").length).toBeGreaterThan(0);
    expect(specialTerms("Who is coming to training on Saturday?")).toEqual([]);
  });
});
