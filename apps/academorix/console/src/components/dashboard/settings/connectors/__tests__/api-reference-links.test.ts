import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  API_BASE_URL,
  apiReferenceUrl,
  helpCentreLanguage,
  HELP_CENTRE_URL,
} from "../api-reference-links.ts";

describe("API reference launcher (ACA-1251)", () => {
  it("opens the reference in the three Help Centre languages", () => {
    assert.equal(
      apiReferenceUrl("reference", "en"),
      `${HELP_CENTRE_URL}/en/developers/get-started/introduction`,
    );
    assert.equal(
      apiReferenceUrl("reference", "ar"),
      `${HELP_CENTRE_URL}/ar/developers/get-started/introduction`,
    );
    assert.equal(
      apiReferenceUrl("events", "ru"),
      `${HELP_CENTRE_URL}/ru/developers/webhooks/catalog`,
    );
  });

  it("reads English for a language the Help Centre does not serve", () => {
    for (const locale of ["hi", "zh-Hans", "pt-BR", "fil", "", "xx"])
      assert.equal(helpCentreLanguage(locale), "en", locale);
  });

  it("reads a regional tag by its language", () => {
    assert.equal(helpCentreLanguage("ar-AE"), "ar");
    assert.equal(helpCentreLanguage("RU_ru"), "ru");
  });

  it("names an https API base address with no trailing slash", () => {
    assert.ok(API_BASE_URL.startsWith("https://"));
    assert.ok(!API_BASE_URL.endsWith("/"));
  });
});
