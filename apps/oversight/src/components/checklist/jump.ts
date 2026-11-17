/**
 * Brings an item of the checklist into view and gives it the focus ring's place: waits a few frames for the page to be
 * there (the close sheet is closing, the visit page is opening) and then scrolls. Never throws; an item that is not
 * on the page is left alone.
 */
export function jumpToItem(itemKey: string, frames = 40): void {
  const look = (left: number) => {
    const el = document.getElementById(`item-${itemKey}`);
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "auto" });
      el.querySelector<HTMLElement>("button, input, textarea, [tabindex]")?.focus({
        preventScroll: true,
      });
      return;
    }
    if (left > 0) requestAnimationFrame(() => look(left - 1));
  };
  requestAnimationFrame(() => look(frames));
}
