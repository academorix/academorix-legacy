import {
  CHECK_EVERY_MS,
  createVersionWatcher,
  type VersionHost,
} from "./app-version-model.function";

/*
 * "A new version is ready" on the real page (ACA-2936). The rules are in `app-version-model.function.ts`;
 * this file is the page: the file `/version.json` the build wrote (`src/build/build-id.plugin.ts`), the
 * timers and the tab's own events, and the one key kept in `localStorage` (when the prompt last showed).
 *
 * Only the web console in a production build asks. The desktop app's build ships with its own files (its
 * updater is the shell's, ui.md "App updates"), and in development there is no deploy to notice.
 */

/** Where the prompt's last showing is kept (`localStorage`: a per-person convenience, never required). */
const PROMPTED_KEY = "console.update.promptedAt";

/** The file the build wrote, read fresh from the network (the service worker never caches it). */
const VERSION_URL = "/version.json";

/** A read that takes longer than this is no answer. */
const READ_TIMEOUT_MS = 10_000;

const pageHost: VersionHost = {
  async readServed() {
    const res = await fetch(VERSION_URL, {
      cache: "no-store",
      credentials: "omit",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`version.json ${res.status}`);
    return res.text();
  },
  now: () => Date.now(),
  visible: () => document.visibilityState === "visible",
  online: () => window.navigator.onLine,
};

/** Does this build look for a newer one? The web console's production build only. */
export function updateWatchEnabled(): boolean {
  return import.meta.env.PROD && !__DESKTOP__;
}

/**
 * Asks every ten minutes while the tab is in front, and when the tab comes back or the network returns.
 * `onNew` is called after every ask that finds a newer build live (the first one, and each later ask: the
 * prompt's own once-a-day rule decides whether it shows). Returns the function that stops the watching.
 */
export function startVersionWatch(onNew: () => void): () => void {
  const watcher = createVersionWatcher(pageHost, __BUILD_ID__);
  const ask = () => {
    void watcher.check().then((outcome) => {
      if (outcome === "new") onNew();
    });
  };
  const timer = window.setInterval(ask, CHECK_EVERY_MS);
  const onVisibility = () => {
    if (document.visibilityState === "visible") ask();
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", ask);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", ask);
  };
}

/** When the prompt last showed (ms since the epoch), or null: never, or the browser keeps nothing. */
export function readPromptedAt(): number | null {
  try {
    const raw = window.localStorage.getItem(PROMPTED_KEY);
    if (raw === null) return null;
    const at = Number(raw);
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

/** Remember that the prompt showed now. A browser that will not keep it shows the prompt again next time. */
export function writePromptedAt(now: number): void {
  try {
    window.localStorage.setItem(PROMPTED_KEY, String(now));
  } catch {
    // Storage blocked or full: the prompt may come back sooner than a day; nothing else depends on it.
  }
}

/** Load the new build. The address stays, so the person lands where they were. */
export function reloadForUpdate(): void {
  window.location.reload();
}
