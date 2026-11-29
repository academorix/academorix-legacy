/*
 * @academorix/chunk-reload (ACA-2866): after a deploy, a tab that was open before it asks for hashed chunk
 * files the new build no longer has. The cure is to load the new build once, never to loop.
 *
 * The design, in one place:
 *   - The flag `CHUNK_RELOAD_FLAG` lives in `sessionStorage`, so it belongs to the tab's session and
 *     survives the reload it guards. It is written BEFORE the reload and read back, and it is never
 *     cleared: the first failure of a session reloads; every later one is left to the app's error page.
 *   - A browser that cannot keep the flag (storage blocked, throws, or silently drops the write) does
 *     not reload: a reload that cannot be remembered could repeat for ever.
 *   - Offline does not reload (the new page could not load either).
 *   - Within one page load only the first failure reloads; the others see the reload under way.
 *
 * Nothing here touches `window` at import, so a server render may import it.
 */

/** Where the once-per-session flag lives (`sessionStorage`). */
export const CHUNK_RELOAD_FLAG = "chunk-reload.done";

/** What the guard did with one failure. */
export type ChunkReloadOutcome =
  /** A reload is under way (started now, or by an earlier failure of this page). */
  | "reloading"
  /** This session already reloaded once: the failure goes to the app's error page. */
  | "already-reloaded"
  /** The browser would not keep the flag, so no reload (it could not remember it had). */
  | "storage-unavailable"
  /** The browser is offline: a reload would only show its own error page. */
  | "offline";

/** The two calls of `sessionStorage` the guard uses. */
export interface FlagStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The page the guard acts on; a test passes its own. */
export interface ChunkReloadHost {
  /** The tab's session storage. May throw (a blocked or unavailable store). */
  storage(): FlagStorage;
  /** False only when the browser knows it is offline. */
  online(): boolean;
  reload(): void;
}

/** The real page. Every member reads `window` when called, never at import. */
export const browserHost: ChunkReloadHost = {
  storage: () => window.sessionStorage,
  online: () => window.navigator.onLine,
  reload: () => window.location.reload(),
};

/**
 * One guard for one page load. Call the returned function when a chunk failed to load; it reloads at
 * most once for the session (see the file header).
 */
export function createChunkReload(host: ChunkReloadHost): () => ChunkReloadOutcome {
  let underway = false;
  return () => {
    if (underway) return "reloading";
    try {
      const store = host.storage();
      if (store.getItem(CHUNK_RELOAD_FLAG) !== null) return "already-reloaded";
      if (!host.online()) return "offline";
      store.setItem(CHUNK_RELOAD_FLAG, "1");
      // A browser that drops the write without an error would reload for ever: read it back.
      if (store.getItem(CHUNK_RELOAD_FLAG) !== "1") return "storage-unavailable";
    } catch {
      return "storage-unavailable";
    }
    underway = true;
    host.reload();
    return "reloading";
  };
}

/** The guard of the real page, shared by everything on it. */
export const reloadOnceForChunk: () => ChunkReloadOutcome = createChunkReload(browserHost);

function readProp(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return Reflect.get(value, key);
}

/*
 * The browsers' and bundlers' words for a chunk that did not arrive: webpack ("Loading chunk 12 failed",
 * "Loading CSS chunk"), Turbopack ("Failed to load chunk /_next/static/…"), and a failed dynamic import
 * (Chrome, Firefox, Safari), plus Vite's CSS preload.
 */
const CHUNK_FAILURE =
  /Loading chunk [\w-]+ failed|Loading CSS chunk [\w-]+ failed|Failed to load chunk|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

/** True for a chunk or dynamic-import failure: an error, an error event's message, or a rejection reason. */
export function isChunkLoadFailure(value: unknown): boolean {
  if (typeof value === "string") return CHUNK_FAILURE.test(value);
  if (readProp(value, "name") === "ChunkLoadError") return true;
  const message = readProp(value, "message");
  return typeof message === "string" && CHUNK_FAILURE.test(message);
}

/**
 * True for the target of a resource `error` event that is a `<script>` of the app's own static files: the
 * page itself named a chunk that is gone (an old page restored from the browser's cache).
 */
export function isStaticScriptFailure(target: unknown, staticPath: string): boolean {
  const tag = readProp(target, "tagName");
  const src = readProp(target, "src");
  return (
    typeof tag === "string" &&
    tag.toUpperCase() === "SCRIPT" &&
    typeof src === "string" &&
    src.includes(staticPath)
  );
}

/**
 * Vite: `vite:preloadError` fires when a lazy route's chunk (or its CSS) cannot be fetched. A reload that
 * is under way cancels the event (Vite would otherwise throw into the route's error page for a moment);
 * any other outcome leaves it alone, so the route's error page shows as it always did.
 * Returns the function that removes the listener.
 */
export function guardVitePreloadErrors(
  target: EventTarget,
  reload: () => ChunkReloadOutcome,
): () => void {
  const onPreloadError = (event: Event) => {
    if (reload() === "reloading") event.preventDefault();
  };
  target.addEventListener("vite:preloadError", onPreloadError);
  return () => target.removeEventListener("vite:preloadError", onPreloadError);
}

/** The path every Next static file is served from; a `<script>` under it is one of the app's own chunks. */
const NEXT_STATIC_PATH = "/_next/static/";

/**
 * Next: a chunk failure reaches the page as an uncaught error (`error` event, message or `error`), as an
 * unhandled rejection (a failed `import()` or the router's chunk load), or as a failed `<script>` of
 * `/_next/static/` (a resource `error` event, which does not bubble, so it is listened for in the capture
 * phase). A caught render error never reaches the window: an `error.tsx` calls `useChunkReloadOnError`.
 * Returns the function that removes the listeners.
 */
export function guardNextChunkFailures(
  target: EventTarget,
  reload: () => ChunkReloadOutcome,
): () => void {
  const onError = (event: Event) => {
    if (
      isStaticScriptFailure(event.target, NEXT_STATIC_PATH) ||
      isChunkLoadFailure(readProp(event, "error")) ||
      isChunkLoadFailure(readProp(event, "message"))
    ) {
      reload();
    }
  };
  const onRejection = (event: Event) => {
    if (isChunkLoadFailure(readProp(event, "reason")) && reload() === "reloading") {
      event.preventDefault();
    }
  };
  target.addEventListener("error", onError, { capture: true });
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError, { capture: true });
    target.removeEventListener("unhandledrejection", onRejection);
  };
}

/** The Vite apps' one call, from `main.tsx`, before anything is rendered or lazily imported. */
export function installViteChunkReload(): () => void {
  return guardVitePreloadErrors(window, reloadOnceForChunk);
}

/** What a page-wrapping error boundary does with what it holds (see `ChunkReloadBoundary` in `./react`). */
export type BoundaryView =
  /** Nothing caught: the page. */
  | "children"
  /** A chunk failure whose reload is pending or under way: draw nothing. */
  | "wait"
  /** Not a chunk failure, or one the guard will not retry: throw it again for the next boundary. */
  | "rethrow";

/**
 * `caught` is the error the boundary caught, boxed so a thrown `null` still counts as caught, or null
 * while it holds none. `outcome` is the guard's answer for it, null until it has been asked.
 */
export function boundaryView(
  caught: { error: unknown } | null,
  outcome: ChunkReloadOutcome | null,
): BoundaryView {
  if (caught === null) return "children";
  if (!isChunkLoadFailure(caught.error)) return "rethrow";
  return outcome === null || outcome === "reloading" ? "wait" : "rethrow";
}
