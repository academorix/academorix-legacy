/** Site-wide constants for the marketing app. */
import { COMPANY_FACTS, type CompanyFacts } from "@academorix/domain/company-facts";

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

/** The one indexable origin: the production apex. `www` is not an indexable host. */
const INDEXABLE_ORIGIN = "https://academorix.com";

/**
 * Whether an origin may be indexed: only the apex `https://academorix.com` (ACA-2487). `www`
 * redirects to the apex (`next.config.mjs`), so a build whose `NEXT_PUBLIC_SITE_URL` names
 * `www.academorix.com` answers `noindex` like staging does, and the apex stays the only host
 * that search engines and AI crawlers are told to index. A trailing slash is ignored.
 */
export function isIndexableOrigin(origin: string): boolean {
  return origin.replace(/\/$/, "") === INDEXABLE_ORIGIN;
}

/**
 * Only the production apex origin is indexable: `www`, staging and PR previews (any other
 * `NEXT_PUBLIC_SITE_URL`) answer `noindex` in robots.txt and in every page's meta robots.
 */
export const INDEXABLE = isIndexableOrigin(SITE_URL);

export const SITE_NAME = "Academorix";

/**
 * The registered company behind the brand: its legal name, the city of its seat (only while the
 * registered address is known) and its country (ISO code).
 */
export interface LegalEntity {
  legalName: string;
  addressLocality?: string;
  addressCountry: string;
}

/**
 * The registered company behind the brand, read from the one company-facts source
 * (`@academorix/domain` `COMPANY_FACTS`, ACA-2113). The name is never read from Sanity
 * (`legalEntityOf`, ACA-2173); the country is the fallback of `siteSettings.legalEntity`. The footer's legal notice and the
 * pages state the same name ("Academorix is a brand of Figentra Technologies FZ-LLC"). In the
 * Organization JSON-LD (SEO audit L13) Academorix is the node, this is its `legalName` and seat,
 * and the company is also named as its `parentOrganization`. Until the new licence is issued the
 * facts hold no registered address, so no city is stated.
 */
export const LEGAL_ENTITY: LegalEntity = {
  legalName: COMPANY_FACTS.legalName,
  ...(COMPANY_FACTS.address ? { addressLocality: COMPANY_FACTS.address.addressLocality } : {}),
  addressCountry: COMPANY_FACTS.countryCode,
};

/**
 * The "Registered in" row of the company facts (About, Company): the registered city while the
 * address is known, else no row at all, never a placeholder.
 */
export const REGISTERED_IN: readonly { label: string; value: string }[] = COMPANY_FACTS.address
  ? [
      {
        label: "Registered in",
        value: `${COMPANY_FACTS.address.addressLocality}, United Arab Emirates`,
      },
    ]
  : [];

/**
 * The legal entity to publish. THE NAME COMES FROM THE COMPANY FACTS ONLY (ACA-2173): whatever
 * `siteSettings.legalEntity.legalName` holds in Sanity, even a stale or hand-typed name, is
 * ignored, so a dataset that was not re-imported can never put a former name into the JSON-LD,
 * the parent organization or anything else built from this entity. The country is read from
 * `siteSettings.legalEntity` when it holds text, else the code value (an older dataset has no such
 * object, GROQ answers `null`). A city appears only while the company facts hold a registered
 * address (ACA-2113): until then a city in Sanity (such as the former seat) is ignored, so no
 * city stands next to the name.
 */
export function legalEntityOf(
  fromSettings: Partial<Record<keyof LegalEntity, string | null>> | null | undefined,
  facts: Pick<CompanyFacts, "address" | "legalName"> = COMPANY_FACTS,
): LegalEntity {
  const locality = facts.address
    ? fromSettings?.addressLocality?.trim() || facts.address.addressLocality
    : undefined;
  return {
    legalName: facts.legalName,
    ...(locality ? { addressLocality: locality } : {}),
    addressCountry: (fromSettings?.addressCountry?.trim() || LEGAL_ENTITY.addressCountry) as string,
  };
}

/**
 * Academorix's own social profiles, confirmed by the owner (2026-11-12): the Organization
 * JSON-LD publishes exactly these as `sameAs`. Add a line only for a page the owner has
 * confirmed is ours; profiles set in Sanity (`siteSettings.social`) join the list.
 */
export const SOCIAL_PROFILES: readonly string[] = [
  "https://www.instagram.com/academorix",
  "https://www.tiktok.com/@academorix",
];

/**
 * The parent company's pages (Figentra Technologies FZ-LLC), sent by the owner on 2026-11-12.
 * Published as the `sameAs` of the `parentOrganization` node only — they describe Figentra, not
 * the Academorix brand, so they never join `SOCIAL_PROFILES`.
 */
export const PARENT_COMPANY_PROFILES: readonly string[] = [
  "https://www.linkedin.com/company/figentra",
  "https://www.facebook.com/figentra",
];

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

/**
 * Where the desktop installers and the updater's feed are hosted: our own download host (the R2
 * bucket `academorix-downloads`). `.github/workflows/desktop-release.yml` uploads there, the
 * desktop app's updater reads `/updates/latest.json` (`apps/academorix/console/src-tauri/tauri.conf.json`),
 * and `/download` reads `/release.json`. The installer addresses never change between versions.
 */
export const DOWNLOADS_URL = "https://downloads.academorix.com";
export const DESKTOP_DOWNLOADS = {
  /** The universal Mac disk image. */
  mac: `${DOWNLOADS_URL}/mac/Academorix.dmg`,
  /** The Windows x64 setup program (it also runs on Arm). */
  windows: `${DOWNLOADS_URL}/windows/Academorix-setup.exe`,
  /** What the newest production release holds: version, files, SHA-256 (`desktop-publish.mjs`). */
  manifest: `${DOWNLOADS_URL}/release.json`,
} as const;

/**
 * The one source of every download link (owner decision 2026-11-11: desktop apps are direct
 * downloads from our own site, the phone apps come from the stores). Each store button (and
 * `/app`) uses the listing, else the public beta. A desktop button uses a fixed installer URL
 * from the build (`NEXT_PUBLIC_DESKTOP_MAC_URL`, `NEXT_PUBLIC_DESKTOP_WINDOWS_URL`), else the
 * stable address on `DOWNLOADS_URL` once a production release is published there
 * (`getDownloadLinks` in `./desktop-release` reads its manifest), else it says "Coming soon" and
 * offers an email. Never a dead link.
 */
export const APP_LINKS = {
  appStore: STORE_URLS.appStore ?? TESTING_URLS.appStore,
  googlePlay: STORE_URLS.googlePlay ?? TESTING_URLS.googlePlay,
  desktop: {
    mac: storeUrl(process.env.NEXT_PUBLIC_DESKTOP_MAC_URL),
    windows: storeUrl(process.env.NEXT_PUBLIC_DESKTOP_WINDOWS_URL),
  },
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
