/*
 * The StoryScene host's rules as plain functions: which scene a slide shows, and when the loop plays.
 */
export type SceneKey = string | null | undefined;

/** The scene for a slide's key, or null: an unknown or empty key is "the picture only", never an error. */
export function pickScene<T>(registry: Readonly<Record<string, T>>, key: SceneKey): T | null {
  if (!key) return null;
  return Object.prototype.hasOwnProperty.call(registry, key) ? (registry[key] as T) : null;
}

/** The loop's period never drops below 3 s (a faster loop is a flicker); reduced motion has no loop. */
export function loopPeriod(
  loopMs: number | null | undefined,
  reducedMotion: boolean,
): number | null {
  if (reducedMotion || !loopMs || loopMs <= 0) return null;
  return Math.max(3000, loopMs);
}

/** Whether the scene plays now: on screen, the page visible, motion allowed. Otherwise its final still frame. */
export function scenePlaying(s: {
  inView: boolean;
  pageVisible: boolean;
  reducedMotion: boolean;
}): boolean {
  return s.inView && s.pageVisible && !s.reducedMotion;
}
