import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * F9 (HIGH RISK verdicts): the medical card's empty state must not say that only the guardian and the staff
 * on duty can see the card. The card is seen by the child's guardians (co-guardians too), the academy's
 * medical staff with the restricted permission, and the on-duty coach only inside the session window
 * (AGENTS.md, PII table). The sentence names all three in every language and adds no promise.
 */
const dir = resolve(
  __dirname,
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "packages",
  "figentra",
  "i18n",
  "assets",
  "lang",
);
const load = (l: string) =>
  JSON.parse(readFileSync(resolve(dir, `${l}.json`), "utf8")) as Record<string, string>;

const KEY = "mobile.safety.medical.emptyBody";

// "Only you" / "لا يراها إلا أنت" / "только вы"
const ONLY_YOU = /only you|إلا أنت|только вы/i;
// Guardians, medical staff, on-duty coach, in each language.
const WHO: Record<string, RegExp[]> = {
  en: [/guardians/i, /medical staff/i, /on-duty coach/i, /only during sessions/i],
  ar: [/أولياء أمر/, /الطاقم الطبي/, /المدرب المناوب/, /أثناء الحصص/],
  ru: [/опекуны/i, /медицинский персонал/i, /дежурный тренер/i, /только во время занятий/i],
};
// Promises the screen must not make: "no one else", "never", "always", "encrypted", "secure".
const PROMISE =
  /no one else|nobody else|never|always|encrypt|secure|لا أحد|دائمًا|أبدًا|никто|никогда|всегда/i;

describe("the medical card's empty state names who can see the card (F9)", () => {
  for (const lang of ["en", "ar", "ru"]) {
    const text = load(lang)[KEY] ?? "";

    it(`${lang}: the key exists and still names the child`, () => {
      expect(text).toContain("{first}");
    });
    it(`${lang}: it no longer says only you and the staff on duty`, () => {
      expect(text).not.toMatch(ONLY_YOU);
    });
    for (const re of WHO[lang]!)
      it(`${lang}: it names ${re}`, () => {
        expect(text).toMatch(re);
      });
    it(`${lang}: it adds no promise`, () => {
      expect(text).not.toMatch(PROMISE);
    });
  }

  it("agrees with the card prompt a guardian sees elsewhere (same three readers)", () => {
    for (const lang of ["en", "ar", "ru"]) {
      const prompt = load(lang)["mobile.safety.cardPrompt.body"] ?? "";
      for (const re of WHO[lang]!) expect(prompt).toMatch(re);
    }
  });
});
