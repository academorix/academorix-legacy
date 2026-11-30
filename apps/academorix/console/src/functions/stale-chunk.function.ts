/**
 * After a deploy, a tab still running the old build asks for hashed chunks that no longer exist,
 * and the lazy route it was opening fails silently (the address changes, the page doesn't). Vite
 * reports that as `vite:preloadError`; reload once to pick up the new build. A second failure
 * within a minute is a real outage, so it is left to the route's error boundary.
 */
const KEY = "academorix.console.staleChunkReload";
const WINDOW_MS = 60_000;

export function shouldReload(lastReloadAt: number | null, now: number): boolean {
  return lastReloadAt === null || now - lastReloadAt > WINDOW_MS;
}

export function reloadOnStaleChunk(): void {
  window.addEventListener("vite:preloadError", (event) => {
    let last: number | null = null;
    try {
      const v = window.sessionStorage.getItem(KEY);
      last = v ? Number(v) : null;
    } catch {
      /* storage blocked: still reload once per page */
    }
    if (!shouldReload(last, Date.now())) return;
    event.preventDefault();
    try {
      window.sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* storage blocked */
    }
    window.location.reload();
  });
}
