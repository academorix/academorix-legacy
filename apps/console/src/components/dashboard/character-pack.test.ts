import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CHARACTER_IDS,
  characterAlt,
  mentionsCastName,
  parseCharacterManifest,
} from "@academorix/brand/characters";

import {
  characterAltText,
  characterArt,
  characterEntries,
  characterPack,
  characterWrite,
  pickedCharacter,
} from "./character-pack";

/* AC-3: the console draws a library character only from a whole, checked pack. */

const ROOT = "../../../../../packages/academorix/brand/assets/characters/";
const manifest = {
  count: CHARACTER_IDS.length,
  characters: CHARACTER_IDS.map((id) => ({
    id,
    sport: "football",
    ageBand: "8-11",
    alt: "A child in the plain kit",
  })),
};
const heads = Object.fromEntries(
  CHARACTER_IDS.flatMap((id) => [
    [`${ROOT}head/${id}.webp`, `/assets/${id}-512.webp`],
    [`${ROOT}head/${id}@256.webp`, `/assets/${id}-256.webp`],
  ]),
);

describe("characterPack", () => {
  it("accepts a whole pack with a valid manifest", () => {
    const pack = characterPack(heads, manifest);
    assert.ok(pack);
    assert.equal(pack["head/omar@256.webp"], "/assets/omar-256.webp");
  });

  it("refuses no pack, no manifest, a bad manifest or a missing crop", () => {
    assert.equal(characterPack({}, undefined), null);
    assert.equal(characterPack(heads, undefined), null);
    assert.equal(characterPack(heads, { ...manifest, count: 31 }), null);
    const partial = { ...heads };
    delete partial[`${ROOT}head/layla@256.webp`];
    assert.equal(characterPack(partial, manifest), null);
  });
});

describe("characterArt", () => {
  const pack = characterPack(heads, manifest);

  it("picks the 256 crop for small avatars and the 512 crop for large ones and 2x", () => {
    assert.deepEqual(characterArt("omar", 32, pack), {
      src: "/assets/omar-256.webp",
      src2x: "/assets/omar-256.webp",
    });
    assert.deepEqual(characterArt("omar", 96, pack), {
      src: "/assets/omar-256.webp",
      src2x: "/assets/omar-512.webp",
    });
    assert.deepEqual(characterArt("omar", 160, pack), {
      src: "/assets/omar-512.webp",
      src2x: "/assets/omar-512.webp",
    });
  });

  it("answers null without a pack", () => {
    assert.equal(characterArt("omar", 32, null), null);
  });
});

describe("pickedCharacter and characterWrite (AC-6)", () => {
  it("reads a listed pick and ignores anything else", () => {
    assert.equal(pickedCharacter({ character: "omar" }), "omar");
    assert.equal(pickedCharacter({ character: "nobody" }), null);
    assert.equal(pickedCharacter({}), null);
    assert.equal(pickedCharacter(null), null);
  });

  it("writes the character alone, or null for initials", () => {
    assert.deepEqual(characterWrite("layla"), { character: "layla" });
    assert.equal(characterWrite(null), null);
  });
});

/* AC-9: alt text comes from the manifest, never names a child, and follows the language. */
describe("character alt text", () => {
  it("answers the manifest's words, in the viewer's language when the manifest has them", () => {
    const localised = {
      ...manifest,
      characters: manifest.characters.map((c) =>
        c.id === "omar"
          ? { ...c, altByLocale: { ar: "طفل بالزي البسيط", "pt-BR": "Uma criança" } }
          : c,
      ),
    };
    const entries = characterEntries(localised);
    assert.ok(entries);
    assert.equal(characterAltText("omar", "en", entries), "A child in the plain kit");
    assert.equal(characterAltText("omar", "ar", entries), "طفل بالزي البسيط");
    assert.equal(characterAltText("omar", "pt-BR", entries), "Uma criança");
    assert.equal(characterAltText("omar", "ru", entries), "A child in the plain kit");
    assert.equal(characterAltText("salma", "ar", entries), "A child in the plain kit");
  });

  it("falls from a regional locale to its language", () => {
    const parsed = parseCharacterManifest({
      ...manifest,
      characters: manifest.characters.map((c) => ({ ...c, altByLocale: { pt: "Uma criança" } })),
    });
    assert.ok(parsed.ok);
    assert.equal(characterAlt(parsed.characters[0]!, "pt-BR"), "Uma criança");
  });

  it("is null without a checked manifest, so the caller keeps its generic label", () => {
    assert.equal(characterEntries(undefined), null);
    assert.equal(characterEntries({ ...manifest, count: 31 }), null);
    assert.equal(characterAltText("omar", "en", null), null);
  });

  it("refuses a manifest whose alt text names one of the cast", () => {
    const named = {
      ...manifest,
      characters: manifest.characters.map((c) =>
        c.id === "salma" ? { ...c, alt: "Salma in the plain kit" } : c,
      ),
    };
    assert.deepEqual(parseCharacterManifest(named), {
      ok: false,
      reason: "alt text names a child salma",
    });
    assert.equal(characterPack(heads, named), null);
    const localisedName = {
      ...manifest,
      characters: manifest.characters.map((c) =>
        c.id === "adam" ? { ...c, altByLocale: { fr: "Layla en tenue" } } : c,
      ),
    };
    assert.equal(parseCharacterManifest(localisedName).ok, false);
    const badLocale = {
      ...manifest,
      characters: manifest.characters.map((c) =>
        c.id === "adam" ? { ...c, altByLocale: { "not a locale": "A child" } } : c,
      ),
    };
    assert.equal(parseCharacterManifest(badLocale).ok, false);
  });

  it("mentionsCastName matches whole cast names only, in any case", () => {
    assert.equal(mentionsCastName("OMAR holding a ball"), true);
    assert.equal(mentionsCastName("a girl, layla."), true);
    assert.equal(mentionsCastName("A boy in the plain kit"), false);
    assert.equal(mentionsCastName("Leopard print boots"), false);
  });
});
