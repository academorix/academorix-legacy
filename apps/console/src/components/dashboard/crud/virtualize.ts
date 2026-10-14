/** Threshold above which the desktop grid virtualises rows (renders only visible rows to the DOM). */
export const VIRTUALIZE_ABOVE = 50;

/** Fixed row heights for virtualised grids (pixels). */
export const ROW_HEIGHT = {
  comfortable: 48,
  compact: 36,
} as const;

/**
 * Returns true when a DataGrid should virtualise (render only visible rows to the DOM).
 * Virtualisation kicks in above 50 rows to keep the DOM small on large pages.
 */
export function shouldVirtualize(rowCount: number): boolean {
  return rowCount > VIRTUALIZE_ABOVE;
}
