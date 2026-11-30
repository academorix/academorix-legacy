import { describe, expect, it } from "vitest";

import { smsBody } from "../actions/site-form-mail.action";

/*
 * The text message that carries a website form's code (sites revamp, fifteen languages): marketing
 * sends the catalogue's words in the form's language; without them the service writes its own
 * (English, Arabic, Russian, English for any other language). A message without the code is never sent.
 */

describe("the text message of a website form's code", () => {
  it("is the words marketing sent, in the family's language, when they carry the code", () => {
    expect(smsBody("hi", "आपका कोड 481973 है, Elite। 10 मिनट।", "Elite", "481973", 10)).toBe(
      "आपका कोड 481973 है, Elite। 10 मिनट।",
    );
  });

  it("falls back to the service's own words, English for a language it does not write", () => {
    expect(smsBody("en", undefined, "Elite", "481973", 10)).toBe(
      "481973 is your code for Elite. It works for 10 minutes. Never share it.",
    );
    expect(smsBody("ar", undefined, "Elite", "481973", 10)).toContain("481973");
    expect(smsBody("ru", undefined, "Elite", "481973", 10)).toContain("Elite");
    expect(smsBody("zh-Hans", undefined, "Elite", "481973", 10)).toBe(
      smsBody("en", undefined, "Elite", "481973", 10),
    );
  });

  it("never sends words that do not carry the code, and cuts what is too long", () => {
    expect(smsBody("de", "Ihr Code ist bereit", "Elite", "481973", 10)).toBe(
      smsBody("en", undefined, "Elite", "481973", 10),
    );
    expect(smsBody("de", ` 481973 ${"x".repeat(400)}`, "Elite", "481973", 10)).toHaveLength(300);
  });
});
