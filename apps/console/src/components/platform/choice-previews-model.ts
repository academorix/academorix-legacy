/*
 * Geometry for the illustrated choice cards' mini previews (row 20.34, owner answer §20
 * "Illustrated choices"). Pure numbers so the previews stay consistent and are testable
 * without a DOM: every preview is drawn in a 120 × 72 viewBox.
 */

export const PREVIEW_W = 120;
export const PREVIEW_H = 72;

/** Height of the mini top bar; content starts below it. */
export const PREVIEW_TOP = 12;

export type PreviewDensity = "comfortable" | "compact" | "dense";
export type PreviewSidebar = "auto" | "expanded" | "collapsed";

const ROW_GAP: Record<PreviewDensity, number> = { comfortable: 14, compact: 10, dense: 7 };
const ROW_HEIGHT: Record<PreviewDensity, number> = { comfortable: 6, compact: 5, dense: 4 };

/**
 * The list rows drawn in a density preview: tighter density fits more rows in the same frame,
 * which is exactly the difference the person is choosing between.
 */
export function densityPreviewRows(density: PreviewDensity): { y: number; h: number }[] {
  const gap = ROW_GAP[density];
  const h = ROW_HEIGHT[density];
  const rows: { y: number; h: number }[] = [];
  for (let y = PREVIEW_TOP + 6; y + h <= PREVIEW_H - 4; y += gap) rows.push({ y, h });
  return rows;
}

/**
 * Sidebar width in a sidebar preview. `auto` is drawn expanded with a dashed edge (it follows the
 * window width), so it needs the same width as `expanded`; `collapsed` is the icon rail.
 */
export function sidebarPreviewWidth(mode: PreviewSidebar): number {
  return mode === "collapsed" ? 12 : 34;
}

export type PreviewNavigation = "grouped" | "two-level" | "workspace";

/**
 * The columns of a navigation preview, in viewBox units: Grouped is one rail, Two-level a narrow strip
 * and a panel, Workspace a wider rail (it carries cards). The page starts after `strip + panel`.
 */
export function navigationPreviewColumns(style: PreviewNavigation): {
  strip: number;
  panel: number;
} {
  if (style === "two-level") return { strip: 12, panel: 28 };
  return { strip: 0, panel: style === "workspace" ? 40 : 36 };
}
