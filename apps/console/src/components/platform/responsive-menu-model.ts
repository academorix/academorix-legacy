/** Pure part of the sheet menus (testable without React). */
/** Splits items into the safe group and the danger group (separator between when both exist). */
export function groupMenuItems<T extends { tone?: "danger" | string | undefined }>(
  items: readonly T[],
): { safe: T[]; danger: T[] } {
  return {
    safe: items.filter((i) => i.tone !== "danger"),
    danger: items.filter((i) => i.tone === "danger"),
  };
}
