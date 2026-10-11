/** `openCreate:<navItemId>` → that list's `/new` route (every list opens its create drawer there). */
export function createPathFor(
  action: string,
  hrefOf: (navItemId: string) => string | undefined,
): string | null {
  if (!action.startsWith("openCreate:")) return null;
  const href = hrefOf(action.slice("openCreate:".length));
  return href ? `${(href.split(/[?#]/)[0] ?? href).replace(/\/$/, "")}/new` : null;
}
