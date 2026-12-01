/*
 * The Academorix side of the handshake (apps/academorix/docs/src/internal/integrations/connect-contract.md, addresses 1 to 4).
 * The browser page asks for the code and polls for the answer itself (public calls, no credentials);
 * this Worker reads the answer once more on its own before it stores anything, and tells Academorix
 * when the shop leaves. It never holds a secret of Academorix: the publishable key is public. The one
 * value that is not public, the connection's left proof (it only lets this shop say it left), is kept
 * sealed with the app's client secret (`seal.ts`), never in the clear.
 */

import { SHOP_HOST } from "./jwt.ts";

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The platform's publishable key (@academorix/domain WIDGET_KEY_PATTERN, without the groups). */
export const KEY_PATTERN = /^pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}$/;
/** A request code, poll value or left proof: 32 bytes as base64url. */
export const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** A sealed left proof (`seal.ts`): base64url of a 12-byte nonce, the 43-byte proof and a 16-byte tag. */
export const SEAL_PATTERN = /^[A-Za-z0-9_-]{95}$/;
/** A site host the academy's website answers on. */
export const SITE_HOST_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/**
 * What the metafield holds, and what the theme blocks read. Public values, and the left proof only
 * sealed (`leftSeal`), which nothing but this Worker can open.
 */
export interface StoredConnection {
  v: 1;
  /** The academy website's origin (https), the loader's address. */
  site: string;
  /** The publishable key made for this shop. */
  key: string;
  /** The shop's address the key allows (an https origin). */
  shop: string;
  academyName: string;
  approvedAt: string;
  /** Only when the approver chose to be named. */
  approvedByName?: string;
  /** The connection's left proof, sealed with the app's client secret (`seal.ts`). */
  leftSeal?: string;
}

/** An https origin with a public-looking host, no path, user name, query or fragment; else null. */
export function httpsOrigin(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let text = raw.trim();
  if (!text || text.length > 300) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  // Scheme, one host (and port), at most a closing slash: nothing else.
  if (!/^https:\/\/[^/?#@\s\\]+\/?$/i.test(text)) return null;
  try {
    const url = new URL(text);
    if (!SITE_HOST_PATTERN.test(url.hostname) || /^[\d.]+$/.test(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * May this shop address be stored for the shop the session names? The address the page typed went
 * to Academorix and came back in the approved answer, so it is the page's word, not Shopify's.
 * Only two addresses are the session's own: its `<name>.myshopify.com` origin (from the verified
 * token's `dest`) and its primary domain as the Admin API answered for that same session
 * (`primary`, null when it could not be read). Origins are compared whole, so a look-alike host,
 * a port, a path or another case never matches.
 */
export function shopBelongsToSession(
  shop: string,
  sessionShop: string,
  primary: string | null,
): boolean {
  if (!SHOP_HOST.test(sessionShop)) return false;
  if (shop === `https://${sessionShop}`) return true;
  const own = httpsOrigin(primary);
  return own !== null && shop === own;
}

/** The metafield's JSON, checked field by field; anything off is "not connected". */
export function parseStored(raw: unknown): StoredConnection | null {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const o = value as Record<string, unknown>;
  const site = httpsOrigin(o.site);
  const shop = httpsOrigin(o.shop);
  if (o.v !== 1 || !site || !shop || o.site !== site || o.shop !== shop) return null;
  if (typeof o.key !== "string" || !KEY_PATTERN.test(o.key)) return null;
  const out: StoredConnection = {
    v: 1,
    site,
    key: o.key,
    shop,
    academyName: typeof o.academyName === "string" ? o.academyName.slice(0, 200) : "",
    approvedAt: typeof o.approvedAt === "string" ? o.approvedAt.slice(0, 40) : "",
  };
  if (typeof o.approvedByName === "string" && o.approvedByName)
    out.approvedByName = o.approvedByName.slice(0, 120);
  if (typeof o.leftSeal === "string" && SEAL_PATTERN.test(o.leftSeal)) out.leftSeal = o.leftSeal;
  return out;
}

export type PollAnswer =
  | { state: "pending" | "declined" | "expired" }
  | {
      state: "approved";
      connection: StoredConnection;
      /** The connection's left proof, when Academorix sent one (null from an older API). */
      leftProof: string | null;
    }
  | { state: "invalid"; reason: "no_site" | "shape" };

/** One read of the answer (`POST /sites/connect/poll`). A network failure throws. */
export async function pollAnswer(
  f: Fetch,
  apiOrigin: string,
  code: string,
  poll: string,
): Promise<PollAnswer> {
  const res = await f(`${apiOrigin}/sites/connect/poll`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, poll }),
    credentials: "omit",
  } as RequestInit);
  if (res.status === 429) throw new Error("rate_limited");
  if (!res.ok) throw new Error(`poll_${res.status}`);
  const a = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const state = a?.state;
  if (state === "pending" || state === "declined" || state === "expired") return { state };
  if (state !== "approved" || !a) return { state: "invalid", reason: "shape" };

  const host = typeof a.siteHost === "string" ? a.siteHost.toLowerCase() : "";
  if (!SITE_HOST_PATTERN.test(host)) return { state: "invalid", reason: "no_site" };
  const stored = parseStored({
    v: 1,
    site: `https://${host}`,
    key: a.key,
    shop: a.shop,
    academyName: a.academyName,
    approvedAt: a.approvedAt,
    approvedByName: a.approvedByName,
  });
  if (!stored) return { state: "invalid", reason: "shape" };
  const leftProof =
    typeof a.leftProof === "string" && SECRET_PATTERN.test(a.leftProof) ? a.leftProof : null;
  return { state: "approved", connection: stored, leftProof };
}

/**
 * Tell Academorix the shop left (`POST /sites/connect/left`). It only marks the connection for the
 * console; it never removes an address. With the connection's left proof (opened from its seal) the
 * console believes it and shows it; without one the mark is recorded unproven. Best effort: it never
 * throws, the answer is always ok.
 */
export async function tellLeft(
  f: Fetch,
  apiOrigin: string,
  c: Pick<StoredConnection, "site" | "key" | "shop">,
  leftProof: string | null = null,
): Promise<boolean> {
  try {
    const body: { host: string; key: string; shop: string; leftProof?: string } = {
      host: new URL(c.site).hostname,
      key: c.key,
      shop: c.shop,
    };
    if (leftProof !== null && SECRET_PATTERN.test(leftProof)) body.leftProof = leftProof;
    const res = await f(`${apiOrigin}/sites/connect/left`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
    } as RequestInit);
    return res.ok;
  } catch {
    return false;
  }
}

export type KeyHealth = "ok" | "not_listed" | "stopped" | "unknown";

/** True when `origin` is on the key's list: the same origin, or `https://*.example.com` one label up. */
export function originAllowed(sites: readonly unknown[], origin: string): boolean {
  for (const site of sites) {
    if (typeof site !== "string") continue;
    if (site === origin) return true;
    const wild = /^https:\/\/\*\.([a-z0-9.-]+)$/.exec(site);
    const host = /^https:\/\/([a-z0-9.-]+)$/.exec(origin)?.[1];
    if (wild && host?.endsWith(`.${wild[1]}`) && !host.slice(0, -wild[1]!.length - 1).includes("."))
      return true;
  }
  return false;
}

/** Is the key still working, and is this shop on its list (contract address 3)? */
export async function keyHealth(
  f: Fetch,
  apiOrigin: string,
  c: Pick<StoredConnection, "site" | "key" | "shop">,
): Promise<KeyHealth> {
  try {
    const host = new URL(c.site).hostname;
    const res = await f(
      `${apiOrigin}/sites/widget-access?host=${encodeURIComponent(host)}&key=${encodeURIComponent(c.key)}`,
      { method: "GET", credentials: "omit" } as RequestInit,
    );
    if (res.status === 404) return "stopped";
    if (!res.ok) return "unknown";
    const body = (await res.json().catch(() => null)) as { sites?: unknown } | null;
    if (!body || !Array.isArray(body.sites)) return "unknown";
    return originAllowed(body.sites, c.shop) ? "ok" : "not_listed";
  } catch {
    return "unknown";
  }
}

/** What the page may see of a connection: the key is shown as its prefix and last four only. */
export function publicView(c: StoredConnection) {
  return {
    academyName: c.academyName,
    shop: c.shop,
    siteHost: new URL(c.site).hostname,
    keyHint: `${c.key.slice(0, 12)}…${c.key.slice(-4)}`,
    approvedAt: c.approvedAt,
    ...(c.approvedByName ? { approvedByName: c.approvedByName } : {}),
  };
}
