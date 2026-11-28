import { CHARACTER_IDS, isCharacterId } from "@academorix/brand/characters";
import { useMemo } from "react";
import { View } from "react-native";

import type { CharacterOption, RenderCharacter } from "@/components/onboarding/character-picker";
import { RoleAvatar } from "@/components/ui/role-avatar";
import { useI18n } from "@/lib/i18n";

/*
 * What the character picker is fed on the phone (ACA-1302): the 32 ready-made characters as
 * options, named by number (a character is never named after a person), and a draw function that
 * renders one through `RoleAvatar` (the brand pack's head crop on the kit tile; the initials tile
 * while the pack is not in the app).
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

/** Draws one character for `name` (decorative: the tile or poster carries the label). */
export function characterRenderer(name: string, sportKey?: string | null): RenderCharacter {
  return (key, size) => (
    <View style={{ width: size, height: size }}>
      <RoleAvatar
        role="athlete"
        name={name}
        sportKey={sportKey ?? null}
        character={isCharacterId(key) ? key : null}
        season={null}
        badge={null}
        size={size}
        className="size-full"
        decorative
      />
    </View>
  );
}
