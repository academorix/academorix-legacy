/*
 * What a route's error is, for the error boundaries (`components/route-error.tsx`). No imports:
 * the node test runs this file as it is.
 */

/**
 * A lazy chunk that could not be fetched: after a deploy a tab still running the old build asks
 * for hashed files that are gone (Vite's `vite:preloadError`, the browsers' own words for a failed
 * dynamic import). The cure is to load the new version, not to try the same call again.
 */
export function isChunkLoadError(error: unknown): boolean {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : String(error ?? "");
  const name = error instanceof Error ? error.name : "";
  return (
    name === "ChunkLoadError" ||
    /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading chunk [\w-]+ failed/i.test(
      message,
    )
  );
}

/** The server's id of a failed call (`ApiError.requestId`), when the error carries one. */
export function requestIdOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const id = (error as { requestId?: unknown }).requestId;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}
