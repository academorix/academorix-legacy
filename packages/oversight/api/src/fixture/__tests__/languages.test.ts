import { describe, expect, it } from "vitest";

import { AUTHORITY_DEFINITIONS } from "../authorities";

/*
 * Both sample authorities work in the fifteen languages of the landing page and the console (owner,
 * 16 Nov). The app offers a language once its catalogue is complete enough; the profile is what the
 * authority works in.
 */
const FIFTEEN = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
];

describe("the sample authorities' languages", () => {
  it("lists all fifteen, English first", () => {
    expect(AUTHORITY_DEFINITIONS).toHaveLength(2);
    for (const authority of AUTHORITY_DEFINITIONS)
      expect([...authority.profile.languages], authority.profile.country).toEqual(FIFTEEN);
  });
});
