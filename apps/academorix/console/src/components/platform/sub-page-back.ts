/*
 * Where the sub-page back arrow goes (apps/academorix/docs/src/internal/standards/ui.md, "Sub-pages: the back header"). React
 * Router keeps the entry's position in `history.state.idx`: 0 on the entry the tab arrived on,
 * one more for every console navigation after it. So `idx > 0` means the previous entry is a
 * console page, and history back stays inside the console; anything else (a new tab, a link
 * from email or another site) goes to the fallback instead. Kept free of React for the tests.
 */
export function hasInAppPrevious(state: unknown): boolean {
  if (typeof state !== "object" || state === null) return false;
  const idx = (state as { idx?: unknown }).idx;
  return typeof idx === "number" && Number.isInteger(idx) && idx > 0;
}
