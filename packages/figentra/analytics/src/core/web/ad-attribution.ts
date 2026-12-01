/*
 * Sign-up ad attribution across the landing and the console (row 20.16). The visitor answers
 * "Advertising" on the landing (academorix.com); the self-serve sign-up runs on the console
 * (console.academorix.com). Two first-party cookies on the shared parent domain carry what the
 * console needs, and only after that yes:
 *
 *   amx_ad=1       the visitor's Advertising yes (cleared on no / withdraw)
 *   amx_gclid=…    the Google Ads click id from the landing URL (cleared with it)
 *
 *   SameSite=Lax · Path=/ · Max-Age 90 days (Google Ads' longest click window) · Secure on
 *   https · Domain from the app's cookie-domain env NAME (".academorix.com"; unset → host-only)
 *
 * The ad platforms' own cookies (`_fbp`, `_fbc` from the Meta Pixel; `_ga`, `_gcl_aw` from
 * gtag) are set on the parent domain by those tags and read here as they are. Nothing is read
 * without `amx_ad=1`; malformed values are dropped, never forwarded. All pure: the apps pass
 * `document.cookie` / `location.search` and write what comes back.
 */

export const AD_CONSENT_COOKIE = "amx_ad";
export const AD_CLICK_COOKIE = "amx_gclid";
/** 90 days — Google Ads' longest click-through conversion window. */
export const AD_COOKIE_MAX_AGE = 7_776_000;

/** What the sign-up forwards for the server-side conversion (shape of `SignupAttribution`). */
export interface AdAttribution {
  advertising: true;
  /** Meta browser id `_fbp`. */
  fbp?: string;
  /** Meta click id `_fbc`. */
  fbc?: string;
  /** GA4 client id from `_ga` (`<random>.<seconds>`). */
  gaClientId?: string;
  /** Google Ads click id. */
  gclid?: string;
}

// The same shapes the server accepts (services/platform/identity/tenancy/src/modules/tenancy/functions/signup-conversion.function.ts).
const FBP = /^fb\.\d\.\d{10,13}\.\d{1,20}$/;
const FBC = /^fb\.\d\.\d{10,13}\.[A-Za-z0-9_-]{1,500}$/;
const GA_CLIENT_ID = /^\d{1,20}\.\d{1,20}$/;
const GCLID = /^[A-Za-z0-9_-]{10,200}$/;

const valid = (re: RegExp, v: string | null | undefined): string | undefined =>
  v && re.test(v) ? v : undefined;

/** `document.cookie` → name/value pairs (first wins; undecodable values are skipped). */
export function parseCookies(header: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || out.has(name)) continue;
    try {
      out.set(name, decodeURIComponent(part.slice(i + 1).trim()));
    } catch {
      /* a malformed value is ignored */
    }
  }
  return out;
}

/** `_ga` = `GA1.<depth>.<random>.<seconds>` → the GA4 client id `<random>.<seconds>`. */
export function gaClientIdFromCookie(ga: string | undefined): string | undefined {
  if (!ga) return undefined;
  const parts = ga.split(".");
  if (parts.length < 4) return undefined;
  return valid(GA_CLIENT_ID, parts.slice(-2).join("."));
}

/** `_gcl_aw` = `GCL.<seconds>.<gclid>` → the click id. */
export function gclidFromGclCookie(gcl: string | undefined): string | undefined {
  if (!gcl) return undefined;
  const parts = gcl.split(".");
  if (parts.length < 3 || parts[0] !== "GCL") return undefined;
  return valid(GCLID, parts.slice(2).join("."));
}

/** The `gclid` of a landing URL's query string, when well-formed. */
export function gclidFromSearch(search: string): string | undefined {
  try {
    return valid(GCLID, new URLSearchParams(search).get("gclid"));
  } catch {
    return undefined;
  }
}

/**
 * The attribution to send with `createAcademy`, or null without the visitor's Advertising yes
 * (`amx_ad=1`). Only well-formed ad-platform cookies are included.
 */
export function readAdAttribution(cookieHeader: string): AdAttribution | null {
  const c = parseCookies(cookieHeader);
  if (c.get(AD_CONSENT_COOKIE) !== "1") return null;
  const fbp = valid(FBP, c.get("_fbp"));
  const fbc = valid(FBC, c.get("_fbc"));
  const gaClientId = gaClientIdFromCookie(c.get("_ga"));
  const gclid = valid(GCLID, c.get(AD_CLICK_COOKIE)) ?? gclidFromGclCookie(c.get("_gcl_aw"));
  return {
    advertising: true,
    ...(fbp ? { fbp } : {}),
    ...(fbc ? { fbc } : {}),
    ...(gaClientId ? { gaClientId } : {}),
    ...(gclid ? { gclid } : {}),
  };
}

export interface AdCookieOptions {
  /** The visitor's Advertising answer: true sets the cookies, false clears them. */
  advertising: boolean;
  /** A Google Ads click id captured from the landing URL (kept only with `advertising`). */
  gclid?: string | null;
  /** `.academorix.com` in production; empty/undefined → host-only cookies. */
  domain?: string | null;
  /** `https:` adds `Secure`. */
  protocol: string;
}

/** The `document.cookie` assignments that record (or clear) the answer. Pure — unit-testable. */
export function adCookies({ advertising, gclid, domain, protocol }: AdCookieOptions): string[] {
  const attrs = (maxAge: number) => {
    const parts = ["Path=/", `Max-Age=${maxAge}`, "SameSite=Lax"];
    const d = domain?.trim();
    // Only a plain host name (".academorix.com") — never anything that could inject attributes.
    if (d && /^\.?[a-z0-9.-]+$/i.test(d)) parts.push(`Domain=${d}`);
    if (protocol === "https:") parts.push("Secure");
    return parts.join("; ");
  };
  if (!advertising)
    return [`${AD_CONSENT_COOKIE}=; ${attrs(0)}`, `${AD_CLICK_COOKIE}=; ${attrs(0)}`];
  const click = valid(GCLID, gclid);
  return [
    `${AD_CONSENT_COOKIE}=1; ${attrs(AD_COOKIE_MAX_AGE)}`,
    ...(click ? [`${AD_CLICK_COOKIE}=${click}; ${attrs(AD_COOKIE_MAX_AGE)}`] : []),
  ];
}
