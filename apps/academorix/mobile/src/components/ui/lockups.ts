/*
 * The artwork of the four product lockups, light and dark (ASSETS.md "Product lockups": compact,
 * one file per product and ground). The files are NOT in the repo yet: the build lane drops the
 * eight SVGs into `apps/academorix/mobile/src/assets/brand/lockups/` and replaces each TODO below with
 * `require("@/assets/brand/lockups/<file>")`. Until then `ProductLockup` draws the Academorix
 * wordmark alone (LOGO.md permits it on night and on paper) and the lockup's words stay in its
 * accessible name.
 *
 * Files to supply (names follow the design pack):
 *   lockup-pay-compact-light.svg       lockup-pay-compact-dark.svg
 *   lockup-studio-compact-light.svg    lockup-studio-compact-dark.svg
 *   lockup-shop-compact-light.svg      lockup-shop-compact-dark.svg
 *   lockup-showcase-compact-light.svg  lockup-showcase-compact-dark.svg
 */
import type { ImageSource } from "expo-image";

export type LockupProduct = "pay" | "studio" | "shop" | "showcase";

export interface LockupArt {
  /** For a light ground (paper). */
  light: ImageSource | number | null;
  /** For a dark ground (night). */
  dark: ImageSource | number | null;
  /** The artwork's width divided by its height. TODO: set with the files. */
  ratio: number;
}

/** The lockup's name as a person hears it. Brand names, not translated (like the wordmark's). */
export const LOCKUP_NAME: Record<LockupProduct, string> = {
  pay: "Pay by Academorix",
  studio: "Studio by Academorix",
  shop: "Shop by Academorix",
  showcase: "Showcase by Academorix",
};

// TODO(build lane): fill every light / dark value and every ratio from the supplied files.
export const LOCKUPS: Record<LockupProduct, LockupArt> = {
  pay: { light: null, dark: null, ratio: 1 },
  studio: { light: null, dark: null, ratio: 1 },
  shop: { light: null, dark: null, ratio: 1 },
  showcase: { light: null, dark: null, ratio: 1 },
};
