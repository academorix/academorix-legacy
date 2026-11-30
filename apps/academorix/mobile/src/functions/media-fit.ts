/*
 * How a photo fills a full-screen frame (story, immersive feed). A phone screen is about 9:19.5,
 * so "cover" on a square or 4:5 photo would cut away more than half its width — a team photo
 * loses the children at the edges, a score card its words. Only a photo already about as tall as
 * the screen (9:16 or taller, a little tolerance) covers; anything wider is shown whole on a dark
 * backdrop.
 */
export const FULL_SCREEN_COVER_MAX_ASPECT = 0.62;

export function fullScreenFit(width: number, height: number): "cover" | "contain" {
  if (!(width > 0) || !(height > 0)) return "cover";
  return width / height <= FULL_SCREEN_COVER_MAX_ASPECT ? "cover" : "contain";
}
