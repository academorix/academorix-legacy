import type { AvatarRole } from "@academorix/domain";
import { shippedCastOf, type PersonKind } from "@academorix/ui/web";

import { characterArt } from "./character-art";
import { pickedCharacter } from "./character-pack";

/*
 * What the console hands `PersonAvatar` (`@academorix/ui/web`) for a person (CTO, 27 Nov: a person
 * never gets an initials tile; ui.md "J PersonAvatar"): which rules they follow (`personKindOf`)
 * and the character they picked, if any (`pickedFace`). Without a pick PersonAvatar draws their
 * default cast character from their public id, so nothing here guesses one.
 */

/** Which person-picture rules a role follows: a guardian never has a photo, staff may. */
export function personKindOf(role: AvatarRole | undefined): PersonKind {
  return role === "athlete" ? "athlete" : role === "guardian" ? "guardian" : "staff";
}

/**
 * A stored avatar's library pick as PersonAvatar's props: the brand pack's crop when the pack is
 * copied in (`pictureUrl`), else the cast head when the cast ships that character (`castId`).
 * Nothing picked, or a pick neither has: no props, so the default cast character shows.
 */
export function pickedFace(avatar: unknown, px: number): { castId?: string; pictureUrl?: string } {
  const character =
    typeof avatar === "object" &&
    avatar !== null &&
    "character" in avatar &&
    typeof avatar.character === "string"
      ? avatar.character
      : null;
  const id = character ? pickedCharacter({ character }) : null;
  if (!id) return {};
  const art = characterArt(id, px);
  if (art) return { pictureUrl: art.src };
  const cast = shippedCastOf(id);
  return cast ? { castId: cast } : {};
}
