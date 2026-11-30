import type { CharacterId } from "@academorix/brand/characters";
import { PixelRatio } from "react-native";

import {
  CHARACTER_HEAD_SOURCES,
  CHARACTER_MANIFEST,
  CHARACTER_PACK_FILES,
} from "./character-asset-table.function";
import { characterPack, characterSource } from "./character-pack.function";

/*
 * The ready-made athlete characters' head crops on the phone (AC-3, ACA-1302), from the generated
 * native table of the brand pack (`scripts/characters-gen.mjs`). The table is empty until the
 * design lane's pack is copied in (ACA-1180); then every avatar with a library pick shows the
 * picture and the picker offers the grid, with no other change.
 */
const PACK = characterPack({
  files: CHARACTER_PACK_FILES,
  heads: CHARACTER_HEAD_SOURCES,
  manifest: CHARACTER_MANIFEST,
});

/**
 * Whether the picker can offer the characters: the brand pack-completeness check passed (the
 * manifest names all 32 ids and no file of the pack is missing). False shows the unavailable state.
 */
export const CHARACTER_PICKER_AVAILABLE: boolean = PACK !== null;

/** The picture of a library character for an avatar of `px` points, or null without the pack. */
export function characterImage(id: CharacterId, px: number): number | null {
  return characterSource(id, px, PixelRatio.get(), PACK);
}
