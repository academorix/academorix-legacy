/** What `chosenLink` reads of a click: the button, the keys held and where it landed. */
export type LinkPress = Pick<
  MouseEvent,
  "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "target"
>;

/**
 * The link a plain press chose inside `within` (a primary click, or Enter on a link, which the
 * browser sends as a click), or null. A press that opens a new tab or window (a modifier key, the
 * middle button) chooses nothing here: the visitor stays on this page with the menu as it was. A
 * header menu closes on a chosen link even when it leads to the page being read, where no route
 * change would close it (ACA-2443).
 */
export function chosenLink(e: LinkPress, within: Node | null | undefined): Element | null {
  if (!within || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const target = e.target as Element | null;
  const link = typeof target?.closest === "function" ? target.closest("a[href]") : null;
  return link && within.contains(link) ? link : null;
}
