/*
 * The settings banner model (UI-STANDARD-NOTICE B1 to B9): pure, so `node:test` can read it.
 */

/** Heights in px: 168 on a computer, 120 on a phone (B3, B9). One size, nothing else. */
export const BANNER_HEIGHT = { desktop: 168, phone: 120 } as const;

/** The longest clip that may carry a play button, in seconds (B6). */
export const MAX_CLIP_SECONDS = 30;

export type BannerDensity = "comfortable" | "compact" | "dense";

export interface BannerClip {
  src: string;
  /** Seconds. */
  durationSeconds: number;
  /** A captions track URL; a clip with none is never offered. */
  captions?: string;
}

/** "Pictures in settings" (`appearance.settingsPictures`): on by default, off when row height is Dense (B8). */
export function picturesShown(setting: "on" | "off" | undefined, density: BannerDensity): boolean {
  if (density === "dense") return false;
  return setting !== "off";
}

/** A play button only for a clip of at most 30 s with captions, and never under Less motion (B6). */
export function canPlayClip(clip: BannerClip | undefined, reducedMotion: boolean): boolean {
  if (!clip || reducedMotion) return false;
  return clip.durationSeconds > 0 && clip.durationSeconds <= MAX_CLIP_SECONDS && !!clip.captions;
}

/** What the banner draws: the picture, only its foot row, or nothing. */
export function bannerParts(input: {
  hasComposition: boolean;
  hasFoot: boolean;
  pictures: boolean;
}): { picture: boolean; foot: boolean } {
  return {
    picture: input.hasComposition && input.pictures,
    foot: input.hasFoot && (input.hasComposition || input.hasFoot),
  };
}

export const bannerHeight = (phone: boolean): number =>
  phone ? BANNER_HEIGHT.phone : BANNER_HEIGHT.desktop;
