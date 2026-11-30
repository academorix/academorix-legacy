import { loadCatalogue } from "@/functions/catalogues.function";

/**
 * The inspector's screens are lazy chunks, and the service worker keeps a chunk only after it was
 * fetched once. So that the first offline start can open any screen, the host asks for all of them
 * (and the second language's words) while there is signal; a failed fetch is no reason to say
 * anything, the next online start tries again.
 */
export function warmInspector(): Promise<void> {
  return Promise.all([
    import("@/screens/inspector"),
    import("@/screens/inspector-visit"),
    import("@/screens/inspector-note"),
    loadCatalogue("ar"),
  ]).then(
    () => undefined,
    () => undefined,
  );
}
