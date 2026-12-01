/**
 * The DevTools warning (ACA-2865, `@academorix/console-notice`): production builds only, once per
 * page load, in the page's language (`<html lang>`, set before first paint). It comes in its own
 * small chunk, so the first load carries none of it, and it never blocks or throws.
 */
export function startConsoleNotice(production: boolean): void {
  if (!production) return;
  void import("@academorix/console-notice")
    .then(({ printConsoleNotice }) =>
      printConsoleNotice({ production, locale: document.documentElement.lang }),
    )
    .catch(() => undefined);
}
