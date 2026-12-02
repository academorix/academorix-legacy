/**
 * The press kit's truth (ACA-2340): the sizes, file counts and date the press page shows are read
 * from the ZIPs in public/press (`scripts/gen-press-files.mjs` → `src/functions/marketing/press-files.function.ts`),
 * formatted per language by `src/functions/marketing/press-kit.function.ts`, and the page's content never types a
 * size, a date or a Coming status.
 *
 * Run: `pnpm --filter @academorix/landing test` (through scripts/run-node-tests.mjs: TypeScript sources).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { OUT, readKit, render, zipEntries } = await import("../gen-press-files.mjs");
const { PRESS_FILES, PRESS_KIT_DATE, kitDate, megabytes, pressValues } =
  await import("../../src/functions/marketing/press-kit.function.ts");

test("press-files.ts is the generator's output for the ZIPs on disk", () => {
  assert.equal(readFileSync(OUT, "utf8"), render(), "run: node scripts/gen-press-files.mjs");
});

test("the ZIPs are read: three files with real sizes, counts and a date", () => {
  const kit = readKit();
  assert.deepEqual(Object.keys(kit.files).sort(), ["full", "logos", "pictures"]);
  for (const f of Object.values(kit.files)) {
    assert.ok(f.bytes > 1000, `${f.href} is ${f.bytes} bytes`);
    assert.ok(f.files > 0, `${f.href} holds no file`);
  }
  // The full kit holds the logo pack and the pictures, nothing less.
  assert.equal(kit.files.full.files, kit.files.logos.files + kit.files.pictures.files);
  assert.match(kit.date, /^20\d\d-\d\d-\d\d$/);
  const names = zipEntries(
    readFileSync(new URL("../../public/press/academorix-logos.zip", import.meta.url)),
  );
  assert.ok(
    names.some((e) => e.name.endsWith(".svg")),
    "the logo pack holds SVGs",
  );
});

test("sizes are decimal megabytes with one decimal, Western digits in every language", () => {
  assert.equal(megabytes(1_830_170, "en"), "1.8");
  assert.equal(megabytes(259_848, "ar"), "0.3");
  assert.equal(megabytes(1_569_910, "ru"), "1,6");
  assert.equal(kitDate("en", "2026-11-15"), "15 Nov 2026");
  assert.match(kitDate("ar", "2026-11-15"), /^15 .+ 2026$/);
  const v = pressValues("en", "pictures");
  assert.equal(v.mb, megabytes(PRESS_FILES.pictures.bytes, "en"));
  assert.equal(v.files, String(PRESS_FILES.pictures.files));
  assert.equal(v.date, kitDate("en", PRESS_KIT_DATE));
});

test("the press page types no size, no kit date and nothing Coming", () => {
  const doc = readFileSync(
    new URL("../../src/constants/marketing/content/docs/land/company.constant.ts", import.meta.url),
    "utf8",
  );
  const press = doc.slice(doc.indexOf("const PRESS: PageDoc"), doc.indexOf("export const DOCS"));
  assert.ok(press.length > 1000, "the press document was not found");
  assert.doesNotMatch(press, /\d[.,]\d\s*MB/, "a typed size: use {mb}");
  assert.doesNotMatch(
    press,
    /\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* 20\d\d/,
    "a typed date: use {date}",
  );
  assert.doesNotMatch(press, /"coming"/, "a Coming status on the press page");
  const ui = ["hero.tsx", "press.tsx"].map((f) =>
    readFileSync(
      new URL(`../../src/components/land/sections/company/${f}`, import.meta.url),
      "utf8",
    ),
  );
  for (const src of ui) assert.doesNotMatch(src, /kind="coming"/, "a Coming chip in the press kit");
});

test("the colour and type sheet is the generator's output, every brand HEX and face on it (ACA-2341)", async () => {
  const { SHEET, render: renderSheet } = await import("../gen-press-sheet.mjs");
  const { SHEET_SWATCHES, SHEET_SCALE, PRESS_SHEET_HREF } =
    await import("../../src/functions/marketing/press-sheet.function.ts");
  const { paletteEntry } = await import("../../src/functions/marketing/brand-palette.function.ts");
  const { TYPE_FACES } = await import("../../src/functions/marketing/brand-facts.function.ts");
  const svg = readFileSync(SHEET, "utf8");
  assert.equal(svg, renderSheet(), "run: node scripts/gen-press-sheet.mjs");
  assert.ok(SHEET.endsWith(PRESS_SHEET_HREF), "the card links the generated file");
  for (const { colour } of [...SHEET_SWATCHES, ...SHEET_SCALE]) {
    assert.ok(svg.includes(paletteEntry(colour).hex), `${colour} HEX missing`);
  }
  for (const face of Object.values(TYPE_FACES)) {
    for (const family of face.families) assert.ok(svg.includes(family), `${family} missing`);
  }
  // No words in the picture: brand names, codes and family names only.
  assert.doesNotMatch(svg, /\b(the|and|for|with)\b/i, "a sentence in the sheet");
});

test("the paragraph about us is offered in English and Arabic, verbatim (ACA-2341)", async () => {
  const { ABOUT_PARAGRAPH, ABOUT_PARAGRAPH_AR } =
    await import("../../src/constants/marketing/content/about-paragraph.constant.ts");
  const { STRINGS } =
    await import("../../src/constants/marketing/content/ar/land/company.constant.ts");
  const { TECHNICAL_KEYS } =
    await import("../../src/constants/marketing/content/translate.constant.ts");
  assert.match(ABOUT_PARAGRAPH_AR, /[\u0600-\u06FF]/, "the Arabic paragraph is Arabic");
  assert.equal(STRINGS[ABOUT_PARAGRAPH], ABOUT_PARAGRAPH_AR, "/ar and the Arabic version agree");
  assert.ok(TECHNICAL_KEYS.has("verbatim"), "verbatim text is never translated");
  const doc = readFileSync(
    new URL("../../src/constants/marketing/content/docs/land/company.constant.ts", import.meta.url),
    "utf8",
  );
  assert.match(doc, /\{ language: "en", verbatim: ABOUT_PARAGRAPH \}/);
  assert.match(doc, /\{ language: "ar", verbatim: ABOUT_PARAGRAPH_AR \}/);
});
