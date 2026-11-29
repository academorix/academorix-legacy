import { describe, expect, it } from "vitest";

import { SITE_WORD_USED_PLACES, wordPlaceOf, wordPlacesOf } from "../site-word-places";
import { SITE_WORD_PLACES } from "../site-words";

describe("where a phrase is used", () => {
  it("maps a source file to one place", () => {
    expect(wordPlaceOf("booking-forms/trial")).toBe("trial");
    expect(wordPlaceOf("booking-forms/code-form")).toBe("booking_form");
    expect(wordPlaceOf("sections/gallery")).toBe("gallery");
    expect(wordPlaceOf("email/family")).toBe("email");
    expect(wordPlaceOf("frame")).toBe("frame");
    expect(wordPlaceOf("something/new")).toBe("site");
  });

  it("lists each place once, the phrase's own finer places first", () => {
    expect(
      wordPlacesOf(["booking-forms/trial", "booking-forms/trial-start", "sections/trials"]),
    ).toEqual(["trial"]);
    expect(wordPlacesOf(["booking-forms/trial", "frame"], ["header", "hero"])).toEqual([
      "header",
      "hero",
      "trial",
      "frame",
    ]);
  });

  it("knows every place the fixed list of phrases names", () => {
    for (const p of SITE_WORD_PLACES) expect(SITE_WORD_USED_PLACES).toContain(p);
  });
});
