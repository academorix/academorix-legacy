import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { CARD_FAILURE_COPY, cardFailureOf } from "../card-failure-model";

describe("cardFailureOf (ACA-1891)", () => {
  it("a form that never opened is not a refusal", () => {
    expect(cardFailureOf({ opened: false, code: "Failed" })).toBe("not_opened");
    expect(cardFailureOf({ opened: false, type: "card_error" })).toBe("not_opened");
  });

  it("a card error or a decline code is a refusal", () => {
    expect(cardFailureOf({ code: "Failed", type: "card_error" })).toBe("refused");
    expect(cardFailureOf({ code: "Failed", declineCode: "insufficient_funds" })).toBe("refused");
    expect(cardFailureOf({ code: "Failed", stripeErrorCode: "incorrect_cvc" })).toBe("refused");
  });

  it("a timeout and an unreachable provider are worded as such", () => {
    expect(cardFailureOf({ code: "Timeout" })).toBe("timed_out");
    expect(cardFailureOf({ code: "Failed", type: "api_connection_error" })).toBe("unreachable");
  });

  it("anything else is a neutral failure, never a refusal", () => {
    expect(cardFailureOf({ code: "Failed" })).toBe("failed");
    expect(cardFailureOf({ code: "Failed", type: "api_error" })).toBe("failed");
    expect(cardFailureOf({ code: "Failed", stripeErrorCode: "resource_missing" })).toBe("failed");
    expect(cardFailureOf({})).toBe("failed");
  });

  it("only a refusal uses the refusal body", () => {
    for (const [kind, copy] of Object.entries(CARD_FAILURE_COPY)) {
      expect(copy.body === "mobile.payments.addCard.refusedBody").toBe(kind === "refused");
    }
  });

  it("every key is in en, ar and ru", () => {
    const here = fileURLToPath(new URL(".", import.meta.url));
    const dir = join(
      here,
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
    for (const lang of ["en", "ar", "ru"]) {
      const cat = JSON.parse(readFileSync(join(dir, `${lang}.json`), "utf8")) as Record<
        string,
        string
      >;
      for (const { title, body } of Object.values(CARD_FAILURE_COPY)) {
        expect(cat[title], `${lang} ${title}`).toBeTruthy();
        expect(cat[body], `${lang} ${body}`).toBeTruthy();
      }
    }
  });
});
