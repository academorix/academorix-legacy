import {
  CHARACTER_IDS,
  characterCropForSize,
  characterFile,
  missingCharacterFiles,
  parseCharacterManifest,
  type CharacterCrop,
  type CharacterId,
} from "@academorix/brand/characters";

/**
 * The pure half of the library characters' pictures (AC-3): checks a copied pack and picks a crop.
 * `character-art.ts` feeds it the files Vite finds in the brand package.
 */
export type CharacterUrls = Partial<Record<string, string>>;

/** The head crops by file name relative to the pack (`head/omar@256.webp`), or null when unusable. */
export function characterPack(
  heads: Record<string, string>,
  manifest: unknown,
): CharacterUrls | null {
  if (manifest === undefined || !parseCharacterManifest(manifest).ok) return null;
  const byFile: CharacterUrls = {};
  for (const [path, url] of Object.entries(heads)) {
    const at = path.lastIndexOf("/head/");
    if (at >= 0) byFile[path.slice(at + 1)] = url;
  }
  const headFiles = new Set(
    CHARACTER_IDS.flatMap((id) => [characterFile(id, "head"), characterFile(id, "head256")]),
  );
  const missing = missingCharacterFiles(Object.keys(byFile)).filter((f) => headFiles.has(f));
  return missing.length === 0 ? byFile : null;
}

export interface CharacterArt {
  /** The crop for the avatar's size. */
  src: string;
  /** The larger crop, for a high-density screen. */
  src2x: string;
}

/** The picture of a library character for an avatar of `px` CSS pixels, or null without the pack. */
export function characterArt(
  id: CharacterId,
  px: number,
  urls: CharacterUrls | null,
): CharacterArt | null {
  if (!urls) return null;
  const crop: CharacterCrop = characterCropForSize(px);
  const src = urls[characterFile(id, crop)];
  const src2x = urls[characterFile(id, characterCropForSize(px * 2))];
  return src && src2x ? { src, src2x } : null;
}

/** The library character a stored athlete avatar names, or null (the default cast character). */
export function pickedCharacter(stored: { character?: string } | null): CharacterId | null {
  const id = stored?.character;
  return id !== undefined && (CHARACTER_IDS as readonly string[]).includes(id)
    ? (id as CharacterId)
    : null;
}

/** The write for a pick (AC-6): the character alone, or null to go back to the default. */
export function characterWrite(id: CharacterId | null): { character: CharacterId } | null {
  return id ? { character: id } : null;
}
