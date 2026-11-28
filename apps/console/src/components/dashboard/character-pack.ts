import {
  CHARACTER_IDS,
  characterAlt as altFor,
  characterCropForSize,
  characterFile,
  missingCharacterFiles,
  parseCharacterManifest,
  type CharacterCrop,
  type CharacterId,
  type CharacterManifestEntry,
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

/** The checked manifest's entries by character id, or null when the manifest is absent or bad. */
export type CharacterEntries = ReadonlyMap<CharacterId, CharacterManifestEntry>;

export function characterEntries(manifest: unknown): CharacterEntries | null {
  if (manifest === undefined) return null;
  const parsed = parseCharacterManifest(manifest);
  return parsed.ok ? new Map(parsed.characters.map((c) => [c.id, c])) : null;
}

/**
 * The picture's alt text (AC-9): the manifest's words for `locale`, never a child's name and never
 * made up here. Null without a checked manifest, so a caller falls back to its own generic label.
 */
export function characterAltText(
  id: CharacterId,
  locale: string,
  entries: CharacterEntries | null,
): string | null {
  const entry = entries?.get(id);
  return entry ? altFor(entry, locale) : null;
}

/** The library character a stored athlete avatar names, or null (initials). */
export function pickedCharacter(stored: { character?: string } | null): CharacterId | null {
  const id = stored?.character;
  return id !== undefined && (CHARACTER_IDS as readonly string[]).includes(id)
    ? (id as CharacterId)
    : null;
}

/** The write for a pick (AC-6): the character alone, or null to go back to initials. */
export function characterWrite(id: CharacterId | null): { character: CharacterId } | null {
  return id ? { character: id } : null;
}
