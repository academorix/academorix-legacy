/**
 * How strong the one data colour is for a legend bin (0 the lightest) out of `levels` bins. The
 * map's fills and the legend's swatches both use it, so a swatch always matches its cells.
 */
export const heatStrength = (level: number, levels: number) =>
  0.16 + (0.72 * level) / Math.max(1, levels - 1);
