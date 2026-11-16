/*
 * The ratio maths of a media stage (kit: `mk-media` r11 / default 4:5 / r169 / r916; ui.md 5g.2
 * "pictures sit on a stage"). Pure, so it is tested without React Native. The stage reserves its box
 * from the ratio alone, so a late or missing picture never moves the layout.
 */
export const MEDIA_RATIOS = ["1:1", "4:5", "16:9", "9:16"] as const;
export type MediaRatio = (typeof MEDIA_RATIOS)[number];

const VALUE: Record<MediaRatio, number> = {
  "1:1": 1,
  "4:5": 4 / 5,
  "16:9": 16 / 9,
  "9:16": 9 / 16,
};

/** width / height, the value React Native's `aspectRatio` takes. */
export function ratioValue(ratio: MediaRatio): number {
  return VALUE[ratio];
}

/** The height a stage of this width reserves. */
export function stageHeight(width: number, ratio: MediaRatio): number {
  if (!(width > 0)) return 0;
  return width / VALUE[ratio];
}

/**
 * The stage ratio closest to a picture's own size (compared on a log scale, so 4:5 and 5:4 are as
 * far from square as each other). An unknown size answers 4:5, the feed's default.
 */
export function nearestRatio(width: number, height: number): MediaRatio {
  if (!(width > 0) || !(height > 0)) return "4:5";
  const target = Math.log(width / height);
  let best: MediaRatio = "4:5";
  let bestGap = Infinity;
  for (const r of MEDIA_RATIOS) {
    const gap = Math.abs(Math.log(VALUE[r]) - target);
    if (gap < bestGap) {
      best = r;
      bestGap = gap;
    }
  }
  return best;
}
