/*
 * The installable app: the service worker (`public/sw.js`) and the manifest (`public/manifest.webmanifest`).
 *
 *   production only   the worker is registered by a production build in a secure context, never in the demo
 *                     build and never under the dev server (a worker would keep old files under a developer)
 *   the build's id    the worker is registered as `/sw.js?v=<build id>`: a new build is a new worker with
 *                     its own cache, and the old caches go when it takes over
 *   theme colour      the browser's bar takes the authority's accent once its brand is published (`meta
 *                     theme-color`); until then the page's own dark. The manifest file's own `theme_color` is
 *                     the default dark; on an authority's own host the Worker answers
 *                     `/manifest.webmanifest` with the host's name and published accent (`src/worker/manifest.ts`)
 *   a new build       a worker that is installed and waiting while an older one controls the page is
 *                     announced once (`onUpdateReady`, `lib/update-ready.ts`); the person's Reload asks it to
 *                     take over (`applyUpdate`), and nothing else reloads the page
 *
 * No React; the node test runs this file as it is (`pwa.test.ts`).
 */

/**
 * The brand's Night, the page's own dark ground (the `--night` token, which a `<meta>` or a manifest cannot
 * read as a variable): the one place the code names it. The manifest's `theme_color` and `background_color`
 * and `index.html`'s `<meta name="theme-color">` are static files and carry the same value; `pwa.test.ts`
 * fails when any of the three drifts from this constant.
 */
export const NIGHT_THEME_COLOUR = "#090b08";

/** The colour a hex string is, or `null`: nothing else reaches the page's `<meta>`. */
export function themeColourOf(colour: string | null | undefined): string | null {
  return typeof colour === "string" && /^#[0-9a-f]{6}$/i.test(colour) ? colour.toLowerCase() : null;
}

/** The address a worker is registered at for a build. */
export function workerUrl(buildId: string): string {
  return `/sw.js?v=${encodeURIComponent(buildId || "dev")}`;
}

export interface RegisterEnv {
  /** A production build (not the demo, not the dev server). */
  production: boolean;
  buildId: string;
  navigator?: Pick<Navigator, "serviceWorker"> | { serviceWorker?: undefined };
  /** `window.isSecureContext`. */
  secure: boolean;
  /**
   * Called once when a new build's worker is installed and waiting while an older one controls the page;
   * `apply` asks it to take over and reloads the page. The caller decides when it may be offered
   * (`reloadAllowed`).
   */
  onUpdateReady?: (apply: () => void) => void;
}

/** The part of a registration the update watch reads. */
export interface WatchedRegistration {
  waiting: ServiceWorker | null;
  installing: ServiceWorker | null;
  addEventListener(type: "updatefound", listener: () => void): void;
}
/** The part of the service worker container the update watch reads. */
export interface WatchedContainer {
  controller: ServiceWorker | null;
  addEventListener(
    type: "controllerchange",
    listener: () => void,
    options?: { once: boolean },
  ): void;
}

/**
 * Whether the "new version is ready" notice may be offered on this page. Never inside the inspector's app
 * (`/inspector`, a visit may be under way and its outbox is working: the person has not left it yet); the
 * notice comes once they are on any other page. What is unsent lives in the device vault and survives a reload
 * either way. Pure.
 */
export const updateOfferedOn = (pathname: string): boolean => !/^\/inspector(\/|$)/.test(pathname);

/**
 * Calls `ready` once a new worker is waiting while another controls the page (the first install of a
 * page's worker is not an update). Already waiting at registration counts. Returns nothing to undo: the
 * registration lives as long as the page.
 */
export function watchForUpdate(
  registration: WatchedRegistration,
  container: WatchedContainer,
  ready: () => void,
): void {
  if (registration.waiting && container.controller) {
    ready();
    return;
  }
  registration.addEventListener("updatefound", () => {
    const next = registration.installing;
    if (!next) return;
    next.addEventListener("statechange", () => {
      if (next.state === "installed" && container.controller) ready();
    });
  });
}

/** Asks the waiting worker to take over and reloads once it has. The page is never reloaded by anything else. */
export function applyUpdate(
  registration: Pick<WatchedRegistration, "waiting">,
  container: WatchedContainer,
  reload: () => void,
): void {
  container.addEventListener("controllerchange", reload, { once: true });
  registration.waiting?.postMessage({ type: "SKIP_WAITING" });
}

/** Registers the worker when this build and this browser may; answers whether it asked. Never throws. */
export async function registerWorker(env: RegisterEnv): Promise<boolean> {
  if (!env.production || !env.secure) return false;
  const container = env.navigator?.serviceWorker;
  if (!container) return false;
  try {
    const registration = await container.register(workerUrl(env.buildId), { scope: "/" });
    const onReady = env.onUpdateReady;
    if (registration && onReady)
      watchForUpdate(registration, container, () =>
        onReady(() => applyUpdate(registration, container, () => window.location.reload())),
      );
    return true;
  } catch {
    // The app works without the worker: only the first offline start is lost.
    return false;
  }
}

/** Sets the browser bar's colour to the authority's accent (or back to the page's own dark). */
export function applyThemeColour(
  doc: Pick<Document, "querySelector">,
  colour: string | null | undefined,
  fallback = NIGHT_THEME_COLOUR,
): void {
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", themeColourOf(colour) ?? fallback);
}
