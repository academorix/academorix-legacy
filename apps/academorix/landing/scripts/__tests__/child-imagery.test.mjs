#!/usr/bin/env node
/*
 * A child on a public page is the drawn 3D cast, never a realistic generated face (ACA-2814;
 * apps/academorix/docs/src/internal/standards/ui.md "Imagery"). This guard lists the allowed cast
 * sources and fails when a realistic child picture comes back on the pages the ticket cleaned: the
 * home and /about player cards, the /ai hero, the /founding strip and the /solutions heroes. Pure:
 * reads files.
 *
 *   node scripts/run-node-tests.mjs scripts/__tests__/child-imagery.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { CAST_HEADS } from "../../src/components/land/kit/live-shot-heads.ts";
import { PHOTOS } from "../../src/functions/marketing/photos.function.ts";

const WEB = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(join(WEB, p), "utf8");

/** The only pictures of a child a public page may draw: the cast's drawn characters. */
const ALLOWED_CAST = [
  "char-hana",
  "char-idris",
  "char-layla",
  "char-lina",
  "char-maya",
  "char-musa",
  "char-noura",
  "char-zayd",
];

/** A cast photo id (the realistic cut-outs ACA-2814 removed from `public/cast`), however it is written. */
const CAST_PHOTO =
  /\/cast\/photo-|["'`]photo-(?:adam|aisha|hana|idris|layla|lina|maya|noura|omar|salem|sofia|zayd)["'`]/;

/** The content of the pages ACA-2814 cleaned, where a library photo of a child must not return. */
const CLEANED = [
  "src/constants/marketing/content/docs/land/home.constant.ts",
  "src/constants/marketing/content/docs/land/company.constant.ts",
  "src/constants/marketing/content/docs/land/ai.constant.ts",
  "src/constants/marketing/content/docs/land/founding.constant.ts",
  "src/constants/marketing/content/docs/land/roles.constant.ts",
];

/** Every .ts / .tsx under a folder of the landing, relative to apps/academorix/landing. */
function sources(dir) {
  return readdirSync(join(WEB, dir)).flatMap((name) => {
    const p = `${dir}/${name}`;
    if (statSync(join(WEB, p)).isDirectory()) return sources(p);
    return /\.tsx?$/.test(name) ? [p] : [];
  });
}

describe("the cast is the only child face (ACA-2814)", () => {
  test("public/cast holds the drawn characters only", () => {
    const files = readdirSync(join(WEB, "public/cast")).filter((n) => n !== "email");
    assert.deepEqual(files.sort(), ALLOWED_CAST.map((c) => `${c}.webp`).sort());
    const email = readdirSync(join(WEB, "public/cast/email"));
    assert.deepEqual(email.sort(), ALLOWED_CAST.map((c) => `${c}.png`).sort());
  });

  test("the live shots swap heads for the same characters", () => {
    assert.deepEqual([...CAST_HEADS].sort(), ALLOWED_CAST);
  });

  test("no landing source names a cast photo", () => {
    assert.ok(CAST_PHOTO.test('photo: "photo-zayd"') && !CAST_PHOTO.test('_key: "photo-consent"'));
    const found = sources("src").filter((p) => CAST_PHOTO.test(read(p)));
    assert.deepEqual(found, []);
  });

  test("the player card draws the character, never the content's photo", () => {
    const s = read("src/components/land/kit/player-card.tsx");
    assert.match(s, /portrait: castPortrait\(card\.character\)/);
    assert.doesNotMatch(s, /card\.photo/);
    assert.doesNotMatch(s, /pc-echo/, "one face per card: no echo copy");
  });

  test("the cleaned pages use no library photo of a child", () => {
    const children = new Set(
      Object.entries(PHOTOS)
        .filter(([, m]) => m.roles.includes("athlete"))
        .map(([id]) => id),
    );
    assert.ok(children.size > 20, `only ${children.size} child photos in the library`);
    const found = CLEANED.flatMap((p) =>
      [...read(p).matchAll(/\bimg-\d{3}\b/g)]
        .filter((m) => children.has(m[0]))
        .map((m) => `${p}: ${m[0]}`),
    );
    assert.deepEqual(found, []);
  });

  test("the /ai hero shows each sport's athlete as their character", () => {
    const s = read("src/constants/marketing/content/docs/land/ai.constant.ts");
    const hero = s.slice(s.indexOf('_type: "aiJourneyHero"'), s.indexOf('_type: "aiHeart"'));
    const chars = [...hero.matchAll(/character: "(char-[a-z]+)"/g)].map((m) => m[1]);
    assert.ok(chars.length >= 4, "the hero carousel has its characters");
    for (const c of chars) assert.ok(ALLOWED_CAST.includes(c), c);
    assert.doesNotMatch(hero, /photo: \{ photo:/);
  });
});
