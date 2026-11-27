import {
  CHARACTER_IDS,
  characterCropForSize,
  characterFile,
  isCharacterId,
  missingCharacterFiles,
  parseCharacterManifest,
  type CharacterId,
} from "@academorix/brand/characters";

/*
 * The pure half of the ready-made athlete characters on the phone (AC-3 / AC-6 / ACA-1302): the
 * brand pack-completeness check over the generated native table, the crop for a size, and the
 * pick as it is stored. `character-art.ts` feeds it `character-asset-table.ts`.
 */

/** Head crops by file name relative to the pack (`head/omar@256.webp`): Metro asset ids. */
export type CharacterSources = Readonly<Record<string, number>>;

/**
 * The pack the app may draw from, or null. It is used only when the brand checks pass: the
 * manifest is accepted by `parseCharacterManifest` (all 32 ids, once each, with alt text) and
 * `missingCharacterFiles` names nothing for the files on disk. Every head crop must also be in the
 * table, so a half-copied pack never shows some children and not others.
 */
export function characterPack(input: {
  files: readonly string[];
  heads: CharacterSources;
  manifest: unknown;
}): CharacterSources | null {
  if (input.manifest === undefined || !parseCharacterManifest(input.manifest).ok) return null;
  if (missingCharacterFiles(input.files).length > 0) return null;
  const heads = CHARACTER_IDS.flatMap((id) => [
    characterFile(id, "head"),
    characterFile(id, "head256"),
  ]);
  return heads.every((f) => typeof input.heads[f] === "number") ? input.heads : null;
}

/** The picture of a character for an avatar of `px` points on a `scale`x screen, or null. */
export function characterSource(
  id: CharacterId,
  px: number,
  scale: number,
  pack: CharacterSources | null,
): number | null {
  if (!pack) return null;
  return pack[characterFile(id, characterCropForSize(px * Math.max(1, scale)))] ?? null;
}

/** The library character a stored athlete avatar names, or null (initials). */
export function pickedCharacter(stored: unknown): CharacterId | null {
  const id =
    typeof stored === "object" && stored !== null
      ? (stored as { character?: unknown }).character
      : undefined;
  return isCharacterId(id) ? id : null;
}

/** The write for a pick: the character alone, or null to go back to initials. */
export function characterWrite(id: CharacterId | null): { character: CharacterId } | null {
  return id ? { character: id } : null;
}

/**
 * What an athlete's face shows, in order: their photo where the caller may show one, else their
 * library character when the pack can draw it, else their initials on the kit tile (AC-8). A
 * builder config or a first-set face id is never drawn for an athlete.
 */
export type AthletePortrait = "photo" | "character" | "initials";

export function athletePortrait(input: {
  photo: boolean;
  picked: CharacterId | null;
  drawable: boolean;
}): AthletePortrait {
  if (input.photo) return "photo";
  if (input.picked && input.drawable) return "character";
  return "initials";
}
