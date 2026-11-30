/**
 * CTO ruling (a), 28 Nov: the athlete's pick from the 32 brand library characters (ACA-1302) is
 * drawn by the phone's `PersonAvatar` from the brand pack's picture (`pictureUrl`), and the default
 * cast head replaces every initials fallback: no pick, the picker's "default" preview (null), a pack
 * that is not in the app, a picture that fails. Pure: the rule, then a read of the sources that
 * wire it.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CHARACTER_IDS, characterFile, characterFiles } from "@academorix/brand/characters";
import { CAST_IDS, defaultCastId, shippedCastOf } from "@academorix/ui/person";
import { describe, expect, it } from "vitest";

import { characterPack, characterSource } from "../character-pack.function";
import { personPicture } from "../person-picture.function";

const app = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (p: string) => readFileSync(join(app, p), "utf8");

/** A whole brand pack: every file on disk, every head crop with a Metro asset id. */
function wholePack() {
  const heads: Record<string, number> = {};
  let n = 1;
  for (const id of CHARACTER_IDS) {
    heads[characterFile(id, "head")] = n++;
    heads[characterFile(id, "head256")] = n++;
  }
  const manifest = {
    count: 32,
    characters: CHARACTER_IDS.map((id) => ({
      id,
      sport: "football",
      ageBand: "8-11",
      alt: "A smiling child in a plain navy training kit",
    })),
  };
  return characterPack({ files: characterFiles(), heads, manifest });
}

const athlete = "ath_000123";
const defaultHead = { kind: "cast", id: defaultCastId(athlete) };

describe("a person's picture on the phone", () => {
  it("a library pick draws the brand pack's picture", () => {
    const pack = wholePack();
    expect(pack).not.toBeNull();
    const crop = characterSource("omar", 40, 3, pack);
    expect(typeof crop).toBe("number");
    expect(
      personPicture({ kind: "athlete", publicId: athlete, character: "omar", pictureUrl: crop }),
    ).toEqual({ kind: "picture", source: crop });
  });

  it("no pick, the picker's default preview and a missing pack fall back to the default cast head", () => {
    expect(personPicture({ kind: "athlete", publicId: athlete })).toEqual(defaultHead);
    expect(
      personPicture({ kind: "athlete", publicId: athlete, character: null, pictureUrl: null }),
    ).toEqual(defaultHead);
    // The pack is not in the app: no picture for the pick, and "omar" is not a cast head.
    const crop = characterSource("omar", 40, 3, null);
    expect(crop).toBeNull();
    expect(
      personPicture({ kind: "athlete", publicId: athlete, character: "omar", pictureUrl: crop }),
    ).toEqual(defaultHead);
  });

  it("a picture that fails to load falls back to a cast head", () => {
    expect(
      personPicture({
        kind: "athlete",
        publicId: athlete,
        character: "omar",
        pictureUrl: 7,
        failed: [7],
      }),
    ).toEqual(defaultHead);
    // A pick the cast also ships keeps its own head.
    expect(personPicture({ kind: "athlete", publicId: athlete, character: "zayd" })).toEqual({
      kind: "cast",
      id: "char-zayd",
    });
  });

  it("a photo wins where one may show; a guardian never has one; a failed photo falls through", () => {
    expect(
      personPicture({ kind: "athlete", publicId: athlete, photoUrl: "p.jpg", pictureUrl: 7 }),
    ).toEqual({ kind: "photo", source: "p.jpg" });
    expect(personPicture({ kind: "guardian", publicId: "usr_9", photoUrl: "p.jpg" })).toEqual({
      kind: "cast",
      id: defaultCastId("usr_9"),
    });
    expect(
      personPicture({
        kind: "athlete",
        publicId: athlete,
        photoUrl: "p.jpg",
        pictureUrl: 7,
        failed: ["p.jpg"],
      }),
    ).toEqual({ kind: "picture", source: 7 });
  });

  it("is always a picture, never letters, for every library pick with and without the pack", () => {
    const pack = wholePack();
    for (const id of [...CHARACTER_IDS, null]) {
      for (const p of [pack, null]) {
        const pictureUrl = id ? characterSource(id, 64, 2, p) : null;
        const head = shippedCastOf(id) ?? defaultCastId(athlete);
        expect(CAST_IDS).toContain(head);
        expect(
          personPicture({ kind: "athlete", publicId: athlete, character: id, pictureUrl }),
        ).toEqual(
          // With the pack, the pick's picture; without it (or with no pick), a cast head.
          pictureUrl === null
            ? { kind: "cast", id: head }
            : { kind: "picture", source: pictureUrl },
        );
        // The pack draws every one of the 32 picks.
        expect(p === null || id === null || pictureUrl !== null).toBe(true);
      }
    }
  });
});

describe("the faces are wired to the brand pack's picture", () => {
  it("the kit's face hands PersonAvatar the pack's crop of the pick as pictureUrl", () => {
    const avatar = read("src/components/ui/avatar.tsx");
    expect(avatar).toMatch(/pictureUrl=\{libraryPicture\(role, picked, s\.px\)\}/);
    expect(avatar).toMatch(/characterImage\(picked, px\)/);
    expect(read("src/components/ui/person-avatar.tsx")).toMatch(/personPicture\(/);
  });

  it("the picker draws each option through PersonAvatar, never the role tile", () => {
    const options = read("src/components/onboarding/character-options.tsx");
    expect(options).toMatch(/<PersonAvatar\b/);
    expect(options).toMatch(
      /pictureUrl=\{isCharacterId\(key\) \? characterImage\(key, size\) : null\}/,
    );
    expect(options).not.toMatch(/RoleAvatar/);
    expect(read("src/components/ui/role-avatar.tsx")).not.toMatch(/characterImage|character\?:/);
  });
});
