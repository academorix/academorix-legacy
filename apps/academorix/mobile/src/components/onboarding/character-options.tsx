import { CHARACTER_IDS, isCharacterId } from "@academorix/brand/characters";
import { useMemo } from "react";

import type {
  CharacterOption,
  RenderCharacter,
} from "@/src/components/onboarding/character-picker";
import { PersonAvatar } from "@/src/components/ui/person-avatar";
import { characterImage } from "@/src/functions/character-art.function";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * What the character picker is fed on the phone (ACA-1302): the 32 ready-made characters as
 * options, named by number (a character is never named after a person), and a draw function that
 * renders one through `PersonAvatar` (CTO ruling (a), 28 Nov): the brand pack's head crop as its
 * `pictureUrl`, and the child's default cast character while the pack is not in the app. Never
 * initials.
 */

/** The library, in the cast's order: "Character 1" … "Character 32". */
export function useCharacterOptions(): CharacterOption[] {
  const { t } = useI18n();
  return useMemo(
    () =>
      CHARACTER_IDS.map((key, i) => ({ key, label: t("avatar.characters.option", { n: i + 1 }) })),
    [t],
  );
}

/** Draws one character for the child it is picked for (decorative: the tile or poster carries the label). */
export function characterRenderer(): RenderCharacter {
  return (key, size, person) => (
    <PersonAvatar
      kind="athlete"
      name={`${person.firstName} ${person.lastName}`.trim()}
      publicId={person.id}
      character={key}
      pictureUrl={isCharacterId(key) ? characterImage(key, size) : null}
      size={size}
      decorative
    />
  );
}
