import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHARACTER_IDS } from "@academorix/brand/characters";

import { characterArt, characterPack, characterWrite, pickedCharacter } from "../character-pack";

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
