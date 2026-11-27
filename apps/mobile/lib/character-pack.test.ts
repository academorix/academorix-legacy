/**
 * The phone's ready-made characters (ACA-1302): the pack-completeness gate the picker is derived
 * from, the crop for a size, the stored pick and the portrait order.
 */
import { CHARACTER_IDS, characterFile, characterFiles } from "@academorix/brand/characters";
import { describe, expect, it } from "vitest";

import {
  athletePortrait,
  characterPack,
  characterSource,
  characterWrite,
  pickedCharacter,
} from "./character-pack";

const manifest = () => ({
  count: 32,
  characters: CHARACTER_IDS.map((id) => ({
    id,
    sport: "football",
    ageBand: "8-11",
    alt: "A smiling child in a plain navy training kit",
  })),
});

/** A whole pack: every file on disk, every head crop with a Metro asset id. */
const whole = () => {
  const heads: Record<string, number> = {};
  let n = 1;
  for (const id of CHARACTER_IDS) {
    heads[characterFile(id, "head")] = n++;
    heads[characterFile(id, "head256")] = n++;
  }
  return { files: characterFiles(), heads, manifest: manifest() };
};

describe("the character pack on the phone", () => {
  it("is unavailable with no pack, which is what the app ships until ACA-1180", () => {
    expect(characterPack({ files: [], heads: {}, manifest: undefined })).toBeNull();
  });

  it("is available only when the brand checks pass for all 32 ids", () => {
    expect(characterPack(whole())).not.toBeNull();
    // The manifest is missing, short or wrong.
    expect(characterPack({ ...whole(), manifest: undefined })).toBeNull();
    expect(characterPack({ ...whole(), manifest: { ...manifest(), count: 31 } })).toBeNull();
    const short = manifest();
    short.characters.pop();
    expect(characterPack({ ...whole(), manifest: short })).toBeNull();
    // A file of the pack is missing on disk (a full cut-out counts too).
    const files = characterFiles().filter((f) => f !== "full/zara.webp");
    expect(characterPack({ ...whole(), files })).toBeNull();
    // A head crop is not in the native table.
    const heads = { ...whole().heads };
    delete heads["head/omar@256.webp"];
    expect(characterPack({ ...whole(), heads })).toBeNull();
  });

  it("picks the 256 crop up to 128 px on the screen, the 512 crop above", () => {
    const pack = characterPack(whole());
    const small = whole().heads["head/mei@256.webp"];
    const large = whole().heads["head/mei.webp"];
    expect(characterSource("mei", 40, 3, pack)).toBe(small);
    expect(characterSource("mei", 64, 2, pack)).toBe(small);
    expect(characterSource("mei", 64, 3, pack)).toBe(large);
    expect(characterSource("mei", 140, 1, pack)).toBe(large);
    expect(characterSource("mei", 64, 2, null)).toBeNull();
  });

  it("reads and writes the pick as the server stores it", () => {
    expect(pickedCharacter({ character: "zara" })).toBe("zara");
    expect(pickedCharacter({ character: "nobody" })).toBeNull();
    expect(pickedCharacter({ style: "flat" })).toBeNull();
    expect(pickedCharacter(null)).toBeNull();
    expect(pickedCharacter("zara")).toBeNull();
    expect(characterWrite("omar")).toEqual({ character: "omar" });
    expect(characterWrite(null)).toBeNull();
  });

  it("shows a photo, else a drawable character, else the initials", () => {
    expect(athletePortrait({ photo: true, picked: "omar", drawable: true })).toBe("photo");
    expect(athletePortrait({ photo: false, picked: "omar", drawable: true })).toBe("character");
    // No pack (or its picture failed): the initials tile, never a drawn character.
    expect(athletePortrait({ photo: false, picked: "omar", drawable: false })).toBe("initials");
    expect(athletePortrait({ photo: false, picked: null, drawable: false })).toBe("initials");
  });
});
