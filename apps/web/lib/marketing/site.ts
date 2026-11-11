/** Site-wide constants for the marketing app. */

/** Public origin used for canonical URLs, the sitemap and JSON-LD. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://academorix.com").replace(
  /\/$/,
  "",
);

/**
 * The academy console (a separate app) when its URL is known: `NEXT_PUBLIC_CONSOLE_URL`, or the
 * console's dev server (`http://localhost:3200`) under `next dev`. `undefined` in a build that
 * was not given the variable — links into the console then fall back (see `resolveHref`).
 */
export const CONSOLE_ORIGIN: string | undefined =
  process.env.NEXT_PUBLIC_CONSOLE_URL?.replace(/\/$/, "") ||
  (process.env.NODE_ENV === "development" ? "http://localhost:3200" : undefined);

/**
 * Whether this build knows the console's address. A production build without
 * `NEXT_PUBLIC_CONSOLE_URL` (no production console yet) hides Sign in and "Open dashboard" and
 * sends every console link to the demo request instead of a dead or local address.
 */
export const CONSOLE_AVAILABLE = CONSOLE_ORIGIN !== undefined;

/** The academy console. Sign in lives there; the demo request while it isn't available. */
export const CONSOLE_URL = CONSOLE_ORIGIN ?? "/demo";

/**
 * Only the production origin is indexable: staging and PR previews (any other
 * `NEXT_PUBLIC_SITE_URL`) answer `noindex` in robots.txt and in every page's meta robots.
 */
export const INDEXABLE = /^https:\/\/(www\.)?academorix\.com$/.test(SITE_URL);

export const SITE_NAME = "Academorix";

/**
 * The registered company behind the brand, as the footer's legal notice and the legal pages
 * state it. Used for the Organization JSON-LD (SEO audit L13); change it only with those.
 */
export const LEGAL_ENTITY = {
  legalName: "Figentra Technologies FZ-LLC",
  addressLocality: "Ras Al Khaimah",
  addressCountry: "AE",
} as const;

/**
 * Academorix's social profiles as the owner named them (2026-11-11: the handle `academorix` on
 * every platform). **Not confirmed yet**: nobody has checked that each page exists and is ours,
 * and `sameAs` vouches for whatever it lists. Delete a line for a profile that does not exist.
 */
export const SOCIAL_PROFILE_CANDIDATES: readonly string[] = [
  "https://www.linkedin.com/company/academorix",
  "https://www.instagram.com/academorix",
  "https://x.com/academorix",
  "https://www.youtube.com/@academorix",
  "https://www.facebook.com/academorix",
  "https://www.tiktok.com/@academorix",
];

/**
 * The switch: `false` until the owner has opened every URL above and confirmed it is our
 * profile. Set it to `true` (after trimming the list) to publish them in the Organization
 * JSON-LD `sameAs`.
 */
export const SOCIAL_PROFILES_CONFIRMED: boolean = false;

/** The profiles the site vouches for today: none until confirmed. Sanity's `social` joins it. */
export const SOCIAL_PROFILES: readonly string[] = SOCIAL_PROFILES_CONFIRMED
  ? SOCIAL_PROFILE_CANDIDATES
  : [];

/** An https store listing URL from the build environment, else `undefined`. */
function storeUrl(value: string | undefined): string | undefined {
  return value && /^https:\/\/\S+$/.test(value) ? value : undefined;
}

/**
 * The mobile app's store listings (`NEXT_PUBLIC_APP_STORE_URL`, `NEXT_PUBLIC_PLAY_STORE_URL`).
 * Until a listing is set, its store button opens `/download`, where people join the beta.
 */
export const STORE_URLS = {
  appStore: storeUrl(process.env.NEXT_PUBLIC_APP_STORE_URL),
  googlePlay: storeUrl(process.env.NEXT_PUBLIC_PLAY_STORE_URL),
} as const;
/**
 * Public beta links while a listing waits for review (#30): a TestFlight public link
 * (`NEXT_PUBLIC_TESTFLIGHT_URL`) and Google Play testing (`NEXT_PUBLIC_PLAY_TESTING_URL`).
 * A store button uses its listing first, then this, then `/download`'s beta form.
 */
export const TESTING_URLS = {
  appStore: storeUrl(process.env.NEXT_PUBLIC_TESTFLIGHT_URL),
  googlePlay: storeUrl(process.env.NEXT_PUBLIC_PLAY_TESTING_URL),
} as const;

/** Where each store button (and `/app`) sends people today: the listing, else the public beta. */
export const APP_LINKS = {
  appStore: STORE_URLS.appStore ?? TESTING_URLS.appStore,
  googlePlay: STORE_URLS.googlePlay ?? TESTING_URLS.googlePlay,
} as const;
export const DOWNLOAD_HREF = "/download";
export const DEMO_HREF = "/demo";

/** Public status page (Better Stack), on its own subdomain. `/resources/status` redirects here. */
export const STATUS_URL = "https://status.academorix.com";
export const SIGN_IN_HREF = CONSOLE_URL;

/**
 * Content links into the console are written `console:/<path>` (in Sanity and the snapshot), so
 * no environment's origin is ever stored in content. `START_TRIAL_HREF` is the self-serve
 * sign-up that starts the free trial (a paid plan's card adds `?plan=<id>`, a preference the
 * console keeps for after the trial); `CONSOLE_HOME_HREF` is the console itself ("Open dashboard").
 */
export const START_TRIAL_HREF = "console:/sign-up";
export const SIGN_IN_CONTENT_HREF = "console:/sign-in";
export const CONSOLE_HOME_HREF = "console:/";

/**
 * Where a `console:` path goes when the console's URL is unknown (a build without the
 * variable): sign-up becomes the demo request (for the same plan, when one is named).
 */
const CONSOLE_FALLBACK: Record<string, (query: string) => string> = {
  "/sign-up": (query) => `/demo${query}`,
};

/**
 * The browser href for a content href. `console:/sign-up?plan=pro` becomes
 * `${NEXT_PUBLIC_CONSOLE_URL}/sign-up?plan=pro`, or `/demo?plan=pro` when the console URL is
 * unknown. Every other href is returned as it is.
 */
export function resolveHref(href: string): string {
  if (!href.startsWith("console:")) return href;
  const path = href.slice("console:".length) || "/";
  if (CONSOLE_ORIGIN) return `${CONSOLE_ORIGIN}${path === "/" ? "" : path}`;
  const [pathname = "/", query = ""] = path.split(/(?=\?)/);
  const fallback = CONSOLE_FALLBACK[pathname];
  return fallback ? fallback(query) : `/demo${query}`;
}

/** Absolute URL for a site path. */
export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
