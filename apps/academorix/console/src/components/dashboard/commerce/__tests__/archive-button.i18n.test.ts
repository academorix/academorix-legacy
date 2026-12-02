import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * The archive confirm warns that an archived price cannot be brought back. A key missing from a
 * locale would show a raw key or nothing (lead ruling on hr-14-money-ui-6-v3): every t() key this
 * file uses must be in English and Arabic.
 */
const here = (p: string) => new URL(p, import.meta.url);
const source = readFileSync(here("../archive-button.tsx"), "utf8");
const locale = (lang: string) =>
  JSON.parse(
    readFileSync(
      here(`../../../../../../../../packages/figentra/i18n/assets/lang/${lang}.json`),
      "utf8",
    ),
  ) as Record<string, string>;

const keys = [...source.matchAll(/\bt\(\s*"([^"]+)"/g)].map((m) => m[1]!);

describe("archive-button words", () => {
  it("finds the confirm's keys in the file", () => {
    assert.ok(keys.includes("console.money.fu.archive.title"));
    assert.ok(keys.includes("console.money.fu.archive.body"));
  });
  for (const lang of ["en", "ar"]) {
    it(`every key it uses is in ${lang}.json, with words`, () => {
      const words = locale(lang);
      for (const key of keys) assert.ok(words[key]?.trim(), `${lang}.json is missing ${key}`);
    });
  }
});
