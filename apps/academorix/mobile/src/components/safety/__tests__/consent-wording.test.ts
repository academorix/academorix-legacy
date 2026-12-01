import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { consentTextVersion } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * M3 (HIGH RISK, consent wording): a consent screen must promise nothing the app does not do. Nothing
 * in the code blurs a child's face in team photos, so no photo-consent string says so, in any of the
 * three languages. The owner's sentence on what the photo consent covers is still owed.
 */
const dir = resolve(
  __dirname,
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
const load = (l: string) =>
  JSON.parse(readFileSync(resolve(dir, `${l}.json`), "utf8")) as Record<string, string>;

const KEYS = [
  "mobile.safety.consents.blurredTitle",
  "mobile.safety.consents.blurredBody",
  "mobile.safety.consents.photoOffBody",
  "mobile.safety.hub.blurredInPhotos",
  "mobile.safety.hub.consentsPhotoOff",
  "mobile.cardPhoto.agreeBody",
  "mobile.cardPhoto.withdrawBody",
];

// blur, blurred, blurs / تموي / تمويه / размы / размыт
const BLUR = /blur|تموي|موّه|مموّه|размы|размыт/i;

describe("photo consent wording promises no blur (M3)", () => {
  const en = load("en");
  for (const lang of ["en", "ar", "ru"]) {
    const cat = load(lang);
    for (const key of KEYS)
      it(`${lang}: ${key} makes no blur promise`, () => {
        // What the reader sees. Russian has no native review recorded, so a consent text it lacks
        // shows the English (CTO ruling of 29 Nov 2026, fail closed); Arabic keeps its own words.
        const shown = lang === "ru" ? (cat[key] ?? en[key]) : cat[key];
        expect(shown, `${key} exists`).toBeTypeOf("string");
        expect(shown).not.toMatch(BLUR);
      });
  }

  it("the consent screen no longer says the photo consent decides a blur", () => {
    const src = readFileSync(
      resolve(__dirname, "..", "..", "..", "app", "safety", "consents", "[athleteId].tsx"),
      "utf8",
    );
    expect(src).not.toContain("decides the blur");
  });
});

/*
 * M3 part 2 (owner words, 18 Nov 10:10): the card-photo Agree says what the one photo consent covers,
 * Withdraw says the same in reverse, and what is true without the yes replaces every blur promise.
 */
describe("photo consent says what it covers (M3 part 2)", () => {
  const en = load("en");

  it("the Agree text is the owner's sentence", () => {
    expect(en["mobile.cardPhoto.agreeBody"]).toBe(
      "This is {first}'s Photos setting. Yes means a photo of {first} may appear on the player card, the card may be shared as a picture, and {first} may appear in team photos and posts that the squad's families see.",
    );
  });

  it("the Withdraw text is the same in reverse and carries the true line", () => {
    const w = en["mobile.cardPhoto.withdrawBody"];
    expect(w).toContain("will not appear on the player card");
    expect(w).toContain("will not be shared as a picture");
    expect(w).toContain("will not appear in team photos and posts that the squad's families see");
    expect(w).toContain("Without this yes, the academy does not share photos that show {first}.");
  });

  it("the true line replaces the blur promise where the photo consent is shown as off", () => {
    const line = "Without this yes, the academy does not share photos that show {first}.";
    expect(en["mobile.safety.consents.blurredBody"]).toBe(line);
    expect(en["mobile.safety.consents.photoOffBody"]).toContain(line);
  });

  it("Arabic carries the same two decisions and keeps the first name; Russian shows the English", () => {
    const decisions = [
      "mobile.cardPhoto.agreeBody",
      "mobile.cardPhoto.withdrawBody",
      "mobile.safety.consents.blurredBody",
      "mobile.safety.consents.photoOffBody",
    ];
    const ar = load("ar");
    for (const key of decisions) expect(ar[key], `ar ${key}`).toContain("{first}");
    // No native review of Russian is recorded (CTO ruling of 29 Nov 2026): these consent texts
    // leave the catalogue and the reader sees the English, which keeps the first name.
    const ru = load("ru");
    for (const key of decisions) {
      expect(Object.hasOwn(ru, key), `ru ${key}`).toBe(false);
      expect(load("en")[key], `en ${key}`).toContain("{first}");
    }
  });

  it("the withdraw dialog passes the first name to its text", () => {
    const src = readFileSync(
      resolve(__dirname, "..", "..", "..", "app", "safety", "consents", "[athleteId].tsx"),
      "utf8",
    );
    expect(src).toContain('t("mobile.cardPhoto.withdrawBody", { first })');
  });

  it("the photo wording stays unversioned until the ruling (a version would ask every family again)", () => {
    // ACA-2125 counts a yes to older words as "ask again"; every photo yes on record carries no
    // version, so versioning photo is a server decision of its own, not part of the phone revamp.
    expect(consentTextVersion("photo")).toBeNull();
  });
});

/*
 * MV4 (HIGH RISK, consent): the Photos decision is asked in the owner's one set of words, so
 * every place it is asked, the card panel and the generic Photos row, shows those words.
 * And the child is drawn with the character avatar, never an initials tile.
 */
describe("the generic Photos row reads the versioned words (MV4)", () => {
  const src = readFileSync(
    resolve(__dirname, "..", "..", "..", "app", "safety", "consents", "[athleteId].tsx"),
    "utf8",
  );

  it("the dialog is chosen by the kind, not by where it was asked from", () => {
    expect(src).toContain('const photo = kind === "photo";');
    expect(src).not.toMatch(/\bcard\b\s*=\s*false/);
    expect(src).not.toMatch(/change\([^)]*,\s*true\)/);
  });

  it("titles, bodies and buttons for the Photos kind are the card photo's versioned words", () => {
    for (const key of [
      "mobile.cardPhoto.agreeTitle",
      "mobile.cardPhoto.withdrawTitle",
      "mobile.cardPhoto.agreeBody",
      "mobile.cardPhoto.withdrawBody",
      "mobile.cardPhoto.agree",
      "mobile.cardPhoto.withdraw",
    ])
      expect(src, key).toContain(`t("${key}"`);
  });

  it("the narrower generic photo-off body is no longer read by the screen", () => {
    expect(src).not.toContain("mobile.safety.consents.photoOffBody");
  });

  it("turning Photos on or off from any row reaches the versioned dialog", () => {
    // The generic row calls change(k, ...) for every kind, including "photo".
    expect(src).toContain("change(k, !on, first)");
    expect(src).toMatch(
      /photo\s*\?\s*next\s*\?\s*`\$\{t\("mobile\.cardPhoto\.agreeBody", \{ first \}\)\}[^`]*`\s*:[^]*t\("mobile\.cardPhoto\.withdrawBody", \{ first \}\)/,
    );
  });

  it("the child is drawn with the character avatar, not an initials tile", () => {
    expect(src).toMatch(/<Face\s+kind="athlete"/);
    expect(src).not.toContain('face="initials"');
  });
});
