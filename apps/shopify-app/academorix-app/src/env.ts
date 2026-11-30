/*
 * What the Worker is given. Nothing here is a value: the two Shopify names are Worker secrets the
 * owner sets through Infisical and the repo's sync script (packages/academorix/cli/src/core/scripts/secrets/sync-shopify-app.sh),
 * the API address is a public variable in wrangler.jsonc.
 */

/** The static files (assets/app.js, assets/app.css, assets/fonts/*) as Workers serves them. */
export interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  /** The app's client id (Partner dashboard). Public by nature, still set as a secret by the owner. */
  SHOPIFY_API_KEY?: string;
  /** The app's client secret. Signs session tokens and webhooks: never leaves this Worker. */
  SHOPIFY_API_SECRET?: string;
  /** The Academorix API origin of this environment (a public variable). */
  ACADEMORIX_API_URL?: string;
  ASSETS?: AssetFetcher;
}

export interface Config {
  apiKey: string;
  apiSecret: string;
  /** The API's origin, no path and no trailing slash. */
  apiOrigin: string;
}

/** The API address as an origin: https, or http only for a local stand-in. */
export function apiOriginOf(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** The configuration, or null when a name is missing (the Worker then answers 503 and says which). */
export function readConfig(env: Env): Config | null {
  const apiKey = (env.SHOPIFY_API_KEY ?? "").trim();
  const apiSecret = (env.SHOPIFY_API_SECRET ?? "").trim();
  const apiOrigin = apiOriginOf(env.ACADEMORIX_API_URL);
  if (!apiKey || !apiSecret || !apiOrigin) return null;
  return { apiKey, apiSecret, apiOrigin };
}

/** Which names are missing, for the 503 answer (names only, never values). */
export function missingNames(env: Env): string[] {
  const out: string[] = [];
  if (!(env.SHOPIFY_API_KEY ?? "").trim()) out.push("SHOPIFY_API_KEY");
  if (!(env.SHOPIFY_API_SECRET ?? "").trim()) out.push("SHOPIFY_API_SECRET");
  if (!apiOriginOf(env.ACADEMORIX_API_URL)) out.push("ACADEMORIX_API_URL");
  return out;
}
