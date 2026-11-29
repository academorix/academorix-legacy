// node --test docs/history/review-packs/printer-proof/make.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  PICK_HEADER,
  buildPdf,
  checkIcc,
  coloursMd,
  loadColours,
  loadFonts,
  pickForm,
  screenHex,
  tokenOklch,
} from "./make.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../..");
const css = readFileSync(join(ROOT, "packages/academorix/brand/tokens.css"), "utf8");
const spec = JSON.parse(readFileSync(join(HERE, "colours.json"), "utf8"));
const colours = loadColours(spec, css);
const fonts = loadFonts();

/** A header-only stand-in for a CMYK output profile (never a real profile). */
function fakeIcc(space = "CMYK", cls = "prtr") {
  const b = Buffer.alloc(128);
  b.write(cls, 12, "latin1");
  b.write(space, 16, "latin1");
  b.write("acsp", 36, "latin1");
  return b;
}

test("oklch white and black map to the sRGB ends", () => {
  assert.deepEqual(screenHex({ l: 1, c: 0, h: 0 }), { hex: "#ffffff", inSrgb: true });
  assert.deepEqual(screenHex({ l: 0, c: 0, h: 0 }), { hex: "#000000", inSrgb: true });
});

test("every colour reads its token from the brand tokens", () => {
  assert.deepEqual(tokenOklch(css, "volt"), { l: 0.92, c: 0.209, h: 130 });
  for (const c of colours) assert.match(c.hex, /^#[0-9a-f]{6}$/);
  assert.throws(() => tokenOklch(css, "no-such-token"), /no oklch/);
});

test("Volt keeps the decided Pantone order: 802 C, 801 C, 375 C", () => {
  const volt = colours.find((c) => c.token === "volt");
  assert.deepEqual(
    volt.pantone.map((p) => p.name),
    ["PANTONE 802 C", "PANTONE 801 C", "PANTONE 375 C"],
  );
  assert.ok(volt.pantone.every((p) => p.status === "decided"));
});

test("a bad CMYK build is refused", () => {
  const bad = (cmyk) => ({ colours: [{ name: "X", token: "volt", use: "", cmyk, pantone: [] }] });
  assert.throws(() => loadColours(bad([100, 100, 100, 100]), css), /over 300%/);
  assert.throws(() => loadColours(bad([10, 0, 0]), css), /4 values/);
  assert.throws(() => loadColours(bad([10.5, 0, 0, 0]), css), /whole percents/);
});

test("the draft sheet is one A4 page with bleed, spot inks and embedded fonts, but no X-4 claim", () => {
  const pdf = buildPdf(colours, { fonts, proofDate: spec.proofDate }).toString("latin1");
  assert.ok(pdf.startsWith("%PDF-1.6"));
  assert.ok(pdf.trimEnd().endsWith("%%EOF"));
  assert.equal(pdf.match(/\/Type \/Page /g).length, 1);
  assert.match(pdf, /\/TrimBox \[8\.504 8\.504 603\.78 850\.394\]/);
  assert.match(pdf, /\/Separation \/PANTONE#20802#20C \/DeviceCMYK/);
  assert.match(pdf, /\/FontFile2 /);
  assert.match(pdf, /\/Trapped \/False/);
  assert.doesNotMatch(pdf, /GTS_PDFXVersion/);
  assert.doesNotMatch(pdf, /OutputIntents/);
});

test("same input gives the same bytes", () => {
  const a = buildPdf(colours, { fonts, proofDate: spec.proofDate });
  const b = buildPdf(colours, { fonts, proofDate: spec.proofDate });
  assert.ok(a.equals(b));
});

test("with a CMYK output profile the sheet declares PDF/X-4 and its output intent", () => {
  const pdf = buildPdf(colours, {
    fonts,
    proofDate: spec.proofDate,
    icc: fakeIcc(),
    condition: "FOGRA51",
    conditionInfo: "PSO Coated v3",
  }).toString("latin1");
  assert.match(pdf, /<pdfxid:GTS_PDFXVersion>PDF\/X-4<\/pdfxid:GTS_PDFXVersion>/);
  assert.match(pdf, /\/S \/GTS_PDFX \/OutputConditionIdentifier \(FOGRA51\)/);
  assert.match(pdf, /\/DestOutputProfile \d+ 0 R/);
});

test("an RGB or display profile is refused as the output intent", () => {
  assert.throws(() => checkIcc(fakeIcc("RGB ")), /not a CMYK profile/);
  assert.throws(() => checkIcc(fakeIcc("CMYK", "mntr")), /not an output/);
  assert.throws(() => checkIcc(Buffer.alloc(10)), /not an ICC profile/);
});

test("the pick form has one blank row per colour", () => {
  const lines = pickForm(colours).trimEnd().split("\n");
  assert.equal(lines.length, colours.length + 1);
  assert.equal(lines[0], PICK_HEADER.join(","));
  assert.match(
    lines[1],
    /^Volt,--volt,#[0-9a-f]{6},C25 M0 Y90 K0,PANTONE 802 C \/ PANTONE 801 C \/ PANTONE 375 C,,,,,,,$/,
  );
});

test("colours.md carries the 801 C note", () => {
  assert.match(coloursMd(colours, spec.proofDate), /801 C as a fluorescent blue/);
});
