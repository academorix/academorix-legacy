import type { CharacterId } from "@academorix/brand/characters";

import {
  characterAltText,
  characterArt as artFrom,
  characterEntries,
  characterPack,
  type CharacterArt,
} from "./character-pack";

/**
 * The ready-made athlete characters' head crops (AC-3), read from the brand package's pack
 * (`packages/academorix/brand/assets/characters`, keyed by `@academorix/brand/characters`).
 * The globs match nothing until the design lane's pack is copied in; then every avatar with a
 * library pick shows the picture, with no other change. The pack is used only when its manifest
 * passes `parseCharacterManifest` and every head crop is there, so a half-copied pack never
 * shows some children and not others: until then a pick shows the initials tile.
 */
const PACK = "../../../../../packages/academorix/brand/assets/characters/";

const HEADS = import.meta.glob<string>(
  "../../../../../packages/academorix/brand/assets/characters/head/*.webp",
  { eager: true, query: "?url", import: "default" },
);
const MANIFESTS = import.meta.glob<unknown>(
  "../../../../../packages/academorix/brand/assets/characters/manifest.json",
  { eager: true, import: "default" },
);

const MANIFEST = MANIFESTS[`${PACK}manifest.json`];
const PACK_URLS = characterPack(HEADS, MANIFEST);
const ENTRIES = PACK_URLS ? characterEntries(MANIFEST) : null;

/** The picture of a library character for an avatar of `px` CSS pixels, or null without the pack. */
export function characterArt(id: CharacterId, px: number): CharacterArt | null {
  return artFrom(id, px, PACK_URLS);
}

/** The character picture's alt text from the manifest for `locale` (AC-9), or null without the pack. */
export function characterAlt(id: CharacterId, locale: string): string | null {
  return characterAltText(id, locale, ENTRIES);
}

/** Whether the whole, checked pack is there, so the picker grid can offer every character (AC-6). */
export const characterPackReady = PACK_URLS !== null;
