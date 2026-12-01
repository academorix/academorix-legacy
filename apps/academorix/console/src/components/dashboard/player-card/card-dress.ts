import type { PlayerCardExtras, SpecialCardView } from "@academorix/api";
import {
  hideCardNumbers,
  latestSpecials,
  specialBadge,
  withSpecial,
  type CardPortrait,
  type PlayerCardView,
} from "@academorix/domain";

/*
 * What the card may show, decided once for every surface of the card (the athlete's panel, the
 * flip back, the family preview, the share image). Pure, so the rules read in one place:
 *
 * - Numbers: the server's `numbersHidden` is the answer (the academy's age rule applied to this
 *   athlete). While the answer is still loading, or failed, the card FAILS CLOSED: tier only.
 * - A special card dresses the card (`withSpecial`); it never changes the tier.
 * - The portrait comes only from the consent-checked `CardPortrait` and is the drawn character
 *   only; a photo is never drawn, and the athlete's profile photo is never a fallback.
 */

/** The slice of `PlayerCardExtras` the card reads; `undefined` while loading or on error. */
export type CardExtrasView =
  | Pick<PlayerCardExtras, "numbersHidden" | "specials" | "photoConsent">
  | undefined;

/** The special card shown by default: the newest of each kind, newest first, the first one. */
export function defaultSpecial(specials: readonly SpecialCardView[]): SpecialCardView | null {
  return latestSpecials(specials)[0] ?? null;
}

/** The card as the viewer may see it: special badge on, numbers off unless the server said show. */
export function dressCard<C extends PlayerCardView>(
  card: C,
  extras: CardExtrasView,
  special: Pick<SpecialCardView, "kind" | "title"> | null = null,
): C {
  const dressed = special ? withSpecial(card, specialBadge(special)) : card;
  return !extras || extras.numbersHidden ? hideCardNumbers(dressed) : dressed;
}

/**
 * The picture to draw for a portrait: the athlete's drawn character (the stylised render) only.
 * A photo or a cut-out is never drawn (owner: one style everywhere, review of R1-85); with no
 * render the card shows the athlete's character from `RoleAvatar` instead.
 */
export function portraitUri(portrait: CardPortrait | undefined): string | null {
  return portrait?.kind === "avatar" ? portrait.uri : null;
}

/** Why no photo is on the card, when the server's portrait is the consent silhouette. */
export function noPhotoReason(
  portrait: CardPortrait | undefined,
): "no_consent" | "no_photo" | null {
  return portrait?.kind === "silhouette" ? portrait.reason : null;
}
