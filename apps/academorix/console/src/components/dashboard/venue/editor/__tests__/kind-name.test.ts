import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createTranslator } from "@academorix/i18n";
import { KINDS, kindOf } from "@academorix/venue";

import { kindName } from "../kind-name.ts";

/*
 * The space kinds' names live in the `venue` catalogue part (locales/<lang>/venue.json), not in the main catalogue.
 * After the part move (ACA-2653 R1) a check against the main catalogue's keys was always false, so every language
 * showed the library's English label. These tests build the translator the way the Venue views run: the main
 * catalogue without the part, with the part laid over it as overrides (`<PartStrings>`).
 */
const partFile = (lang: string): Record<string, string> =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../../../../../../../packages/figentra/i18n/assets/lang/${lang}/venue.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
const keyOf = (kind: string) => `console.venueEditor.kind.${kind}`;

test("a language's part line is the name, not the library's English label", () => {
  const t = createTranslator({
    locale: "ar",
    messages: {},
    fallback: {},
    overrides: { [keyOf("padel")]: "ملعب بادل" },
  });
  assert.equal(kindName(t, "padel"), "ملعب بادل");
  assert.notEqual(kindName(t, "padel"), kindOf("padel").label);
});

test("a language that lacks the line gets English's part line (the part loader lays English under it)", () => {
  const en = partFile("en");
  const t = createTranslator({ locale: "de", messages: {}, fallback: {}, overrides: en });
  assert.equal(kindName(t, "padel"), en[keyOf("padel")]);
});

test("a kind the catalogue has no line for shows the library's label, never a key or an empty name", () => {
  const t = createTranslator({ locale: "en", messages: {}, fallback: {}, overrides: {} });
  assert.equal(kindName(t, "padel"), kindOf("padel").label);
  assert.equal(kindName(t, "not-a-kind"), kindOf("not-a-kind").label);
  assert.notEqual(kindName(t, "not-a-kind"), "");
});

test("English's part has a line for every kind in the library, so none falls back by accident", () => {
  const en = partFile("en");
  for (const kind of Object.keys(KINDS)) assert.ok(keyOf(kind) in en, `${keyOf(kind)} is missing`);
});
