/*
 * The installable app: the service worker (`public/sw.js`) and the manifest (`public/manifest.webmanifest`).
 *
 *   production only   the worker is registered by a production build in a secure context, never in the demo
 *                     build and never under the dev server (a worker would keep old files under a developer)
 *   the build's id    the worker is registered as `/sw.js?v=<build id>`: a new build is a new worker with
 *                     its own cache, and the old caches go when it takes over
 *   theme colour      the browser's bar takes the authority's accent once its brand is published (`meta
 *                     theme-color`); until then the page's own dark. The manifest's own `theme_color` is the
 *                     default dark: a manifest per host needs the Worker to answer `/manifest.webmanifest`
 *                     from the host's sign-in context (README, "Installing the app")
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
}

/** Registers the worker when this build and this browser may; answers whether it asked. Never throws. */
export async function registerWorker(env: RegisterEnv): Promise<boolean> {
  if (!env.production || !env.secure) return false;
  const container = env.navigator?.serviceWorker;
  if (!container) return false;
  try {
    await container.register(workerUrl(env.buildId), { scope: "/" });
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
