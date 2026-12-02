/**
 * The ready-made character map in `@academorix/brand/characters` (AC-2) against the avatar config
 * in `@academorix/domain` (AC-1). Lives here because this package depends on both (as
 * `default-avatar-set.test.ts` does).
 */
import {
  CHARACTER_IDS,
  characterAssetPath,
  characterAssetSpecifier,
  characterCropForSize,
  characterFiles,
  missingCharacterFiles,
  parseCharacterManifest,
} from "@academorix/brand/characters";
import { describe, expect, it } from "vitest";

import { AVATAR_CHARACTERS } from "@academorix/domain";

const manifest = () => ({
  count: 32,
  characters: [...CHARACTER_IDS].reverse().map((id) => ({
    id,
    sport: "football",
    ageBand: "8-11",
    alt: "A smiling child in a plain navy training kit",
  })),
});

describe("the character asset map (AC-2)", () => {
  it("keys the same ids, in the same order, as the avatar config", () => {
    expect([...CHARACTER_IDS]).toEqual([...AVATAR_CHARACTERS]);
  });

  it("maps every id to three crops under assets/characters", () => {
    expect(characterAssetPath("omar", "full")).toBe("assets/characters/full/omar.webp");
    expect(characterAssetPath("omar", "head")).toBe("assets/characters/head/omar.webp");
    expect(characterAssetPath("layla", "head256")).toBe("assets/characters/head/layla@256.webp");
    expect(characterAssetSpecifier("mei", "head")).toBe(
      "@academorix/brand/assets/characters/head/mei.webp",
    );
    const files = characterFiles();
    expect(files).toHaveLength(96);
    expect(new Set(files).size).toBe(96);
  });

  it("picks the 256 head up to 128 px and the 512 head above", () => {
    expect(characterCropForSize(32)).toBe("head256");
    expect(characterCropForSize(128)).toBe("head256");
    expect(characterCropForSize(160)).toBe("head");
  });

  it("names the files a copied pack is missing", () => {
    expect(missingCharacterFiles(characterFiles())).toEqual([]);
    const partial = characterFiles().filter((f) => f !== "head/salma@256.webp");
    expect(missingCharacterFiles(partial)).toEqual(["head/salma@256.webp"]);
  });

  it("accepts a whole manifest and answers it in the list's order", () => {
    const r = parseCharacterManifest(manifest());
    expect(r.ok).toBe(true);
    expect(r.ok ? r.characters.map((c) => c.id) : null).toEqual([...CHARACTER_IDS]);
  });

  it("refuses an incomplete, padded or unknown manifest", () => {
    expect(parseCharacterManifest(null).ok).toBe(false);
    expect(parseCharacterManifest({ ...manifest(), count: 31 }).ok).toBe(false);
    const m = manifest();
    m.characters.pop();
    expect(parseCharacterManifest(m).ok).toBe(false);
    const dup = manifest();
    dup.characters[0] = { ...dup.characters[1]! };
    expect(parseCharacterManifest(dup).ok).toBe(false);
    const unknown = manifest();
    unknown.characters[0] = { ...unknown.characters[0]!, id: "nobody" as never };
    expect(parseCharacterManifest(unknown).ok).toBe(false);
    const noAlt = manifest();
    noAlt.characters[3] = { ...noAlt.characters[3]!, alt: " " };
    expect(parseCharacterManifest(noAlt).ok).toBe(false);
  });
});
