/*
 * The brand's 12 degree forward lean as a transform pair (tokens.css `--lean: -12deg`), mirrored in
 * right-to-left layouts so a slanted stripe or word still leans toward the reading end. Used by
 * `Sticker` and `StripeRow` (ui.md: slanted bars, mirrored in RTL).
 */
import { I18nManager } from "react-native";

export const LEAN = "12deg";

/** `skewX` for the shape: -12deg left to right, +12deg right to left. */
export function leanSkew(): string {
  return I18nManager.isRTL ? LEAN : `-${LEAN}`;
}

/** `skewX` for text inside a leaning shape, so the letters stand upright. */
export function counterLeanSkew(): string {
  return I18nManager.isRTL ? `-${LEAN}` : LEAN;
}
