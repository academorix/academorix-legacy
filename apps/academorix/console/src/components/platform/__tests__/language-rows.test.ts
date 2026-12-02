import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { filterLanguages, languageRows, LANGUAGE_MENU_MAX } from "../language-rows.ts";

const langs = [
  { code: "en", label: "English", nativeLabel: "English" },
  { code: "ar", label: "Arabic", nativeLabel: "العربية" },
  { code: "ru", label: "Russian", nativeLabel: "Русский", beta: true },
];

describe("language rows", () => {
  it("writes each language in its own script with the English name beside it", () => {
    const rows = languageRows(langs);
    assert.equal(rows[1]!.label, "العربية");
    assert.equal(rows[1]!.description, "Arabic");
    assert.equal(rows[2]!.beta, true);
  });
  it("searches native name, English name and code", () => {
    const rows = languageRows(langs);
    assert.deepEqual(
      filterLanguages(rows, "Рус").map((r) => r.id),
      ["ru"],
    );
    assert.deepEqual(
      filterLanguages(rows, "arab").map((r) => r.id),
      ["ar"],
    );
    assert.deepEqual(
      filterLanguages(rows, "en")
        .map((r) => r.id)
        .includes("en"),
      true,
    );
  });
  it("switches from a menu to a dialog above seven", () => {
    assert.equal(LANGUAGE_MENU_MAX, 7);
  });
});
