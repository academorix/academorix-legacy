import { currentRequest } from "encore.dev";

import { edgeVisitorHeadersTrusted } from "./rate-limit";

/*
 * A coarse country NAME for a public call, from the edge's country header (Cloudflare's
 * `CF-IPCountry`, an ISO 3166 alpha-2 code). Used only to show a person "Request came from United
 * Arab Emirates" when they approve a connection (finding 48). The address itself is never read
 * here, never stored; a missing, unknown ("XX"), Tor ("T1") or malformed header answers null.
 *
 * Trust (same rule as the client-IP helper, `clientIpFrom`): the header counts only on a request
 * Cloudflare itself connected for a visitor (`CF-Connecting-IP` present and not the shared Worker
 * egress address). Without that (local development, tests, a Worker's subrequest) the answer is
 * null, so a header a caller chose cannot put a country on the approval page.
 */

type HeaderBag = Record<string, string | string[] | undefined>;

const NAMES =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["en"], { type: "region", fallback: "none" })
    : null;

/**
 * The headers' ISO 3166 alpha-2 country code, by the same trust rule, or null (ACA-2772: identity's
 * "new country" alert and the coarse place in a security email). Pure; exported for tests.
 */
export function countryCodeFrom(headers: HeaderBag): string | null {
  if (!edgeVisitorHeadersTrusted(headers)) return null;
  const raw = headers["cf-ipcountry"] ?? headers["CF-IPCountry"];
  const code = (Array.isArray(raw) ? raw[0] : raw)?.trim().toUpperCase();
  if (!code || !/^[A-Z]{2}$/.test(code) || code === "XX" || code === "T1") return null;
  return code;
}

/** The English country name for the headers' country code, or null. Pure; exported for tests. */
export function countryNameFrom(headers: HeaderBag): string | null {
  const code = countryCodeFrom(headers);
  if (!code) return null;
  try {
    const name = NAMES?.of(code);
    return name && name !== code ? name.slice(0, 80) : null;
  } catch {
    return null;
  }
}

/** The calling request's country name (see `countryNameFrom`), or null. */
export function edgeCountryName(): string | null {
  const req = currentRequest();
  return countryNameFrom(req && req.type === "api-call" ? req.headers : {});
}

/** The calling request's country code (see `countryCodeFrom`), or null. */
export function edgeCountryCode(): string | null {
  const req = currentRequest();
  return countryCodeFrom(req && req.type === "api-call" ? req.headers : {});
}
