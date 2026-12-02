import { PLATFORM_DOMAINS } from "../platform/platform-hosts";
import { SITE_LOCALES, type SiteLocale } from "./site";

/*
 * Publishable widget keys (study 03-embed-widgets §8 to §10; canvas EmbedKeys, EmbedSnippet,
 * EmbedUsage, EmbedMap, EmbedFallback). A key lets the academy's widgets open on a site it already
 * runs: it names the academy (never a person) and carries the list of sites ("allowed sites") that
 * may frame the widgets. It is public, safe in page source, and can do nothing but show the
 * academy's public widgets there. The sites Worker opens `frame-ancestors` to the embedding page's
 * own origin only when that origin is on the key's list (one exact origin, never a wildcard
 * source); anything else stays unframable and the visitor gets the link to the academy's site.
 *
 * Pure: the marketing service (services/academorix/marketing/src/modules/site/actions/site-widget-keys.action.ts), the console's widget
 * screens and the tests share these rules. apps/sites/sites/src/functions/embed.function.ts keeps its own import-free copy
 * of `widgetKeyPattern` and `widgetOriginMatches` (the Worker entry loads that file alone).
 */

/** Keys an academy may have working at once (rotated keys running out do not count). */
export const WIDGET_KEY_LIMIT = 5;
/** Allowed sites per key. */
export const WIDGET_KEY_SITE_LIMIT = 10;
/** How long a rotated key keeps working when the person keeps it ("Keep the old key working"). */
export const WIDGET_KEY_GRACE_DAYS = 7;
/** How long a stopped key is listed under "Old keys" before it is deleted. */
export const WIDGET_KEY_KEEP_DAYS = 90;
/** The regional cell in a key (`ae1`): all academy data stays in the UAE. */
export const WIDGET_KEY_REGION = "ae1";
/**
 * The loader version the evergreen `/embed/v1/loader.js` serves (Check my site reports it). 1.2.0 is
 * the first that knows the fifteen languages; its hash is in `apps/sites/sites/public/embed/versions.json`.
 */
export const WIDGET_LOADER_VERSION = "1.2.0";
/** A name a person gives a key ("Main website"). */
export const WIDGET_KEY_NAME_MAX = 60;

export type WidgetKeyKind = "live" | "test";

/** `pk_live_ae1_` / `pk_test_ae1_` + 32 base64url characters (24 random bytes). */
export const WIDGET_KEY_PATTERN = /^pk_(live|test)_([a-z]{2}\d)_([A-Za-z0-9_-]{32})$/;

/** The key's kind, or null when `raw` is not a well-formed publishable key. */
export function widgetKeyKind(raw: string | null | undefined): WidgetKeyKind | null {
  const m = WIDGET_KEY_PATTERN.exec(String(raw ?? ""));
  return m ? (m[1] as WidgetKeyKind) : null;
}

/** The first characters shown in lists ("pk_live_ae1_7Gq2"), followed by "…" on screen. */
export const widgetKeyPrefix = (key: string): string => {
  const m = WIDGET_KEY_PATTERN.exec(key);
  return m ? `pk_${m[1]}_${m[2]}_${m[3]!.slice(0, 4)}` : key.slice(0, 16);
};

export type WidgetSiteProblem =
  /** Nothing typed. */
  | "empty"
  /** Not a web address. */
  | "address"
  /** `http://` on a live key, or anything that is neither http nor https. */
  | "https"
  /** A path, query, fragment or user name: an allowed site is an origin. */
  | "path"
  /** An IP address, a one-label name, `localhost` on a live key, or our own domains. */
  | "host"
  /** `*` alone, `*.com`, a wildcard deeper than one label or with a port. */
  | "wildcard";

/** Hosts that are Academorix itself, never an academy's own site (the one list, ACA-3137 FLAG 9). */
const OWN_DOMAINS = PLATFORM_DOMAINS;

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

const isIpLiteral = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[");

/** A public DNS name: two labels or more, each a valid label, the last one alphabetic. */
function publicHost(host: string): boolean {
  if (host.length > 253 || isIpLiteral(host)) return false;
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return false;
  if (!/^[a-z]{2,63}$/.test(labels.at(-1)!) && !labels.at(-1)!.startsWith("xn--")) return false;
  return !OWN_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * An allowed site as it is stored and compared: the origin the browser would send
 * (`https://www.elitesports.example`, lower case, no default port), or a one-level wildcard
 * (`https://*.elitesports.example`). A bare host gets `https://`. `http://` is refused, except on
 * a test key for `http://localhost:<port>` and `http://127.0.0.1:<port>`.
 */
export function normaliseWidgetSite(
  raw: string,
  kind: WidgetKeyKind,
): { site: string } | { problem: WidgetSiteProblem } {
  let text = String(raw ?? "").trim();
  if (!text) return { problem: "empty" };
  if (text.length > 300) return { problem: "address" };
  // A bare host is https; a bare local address (a test key's) is the http a dev server uses.
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text))
    text = `${/^(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(text) ? "http" : "https"}://${text}`;
  const wild = /^https?:\/\/\*\./i.test(text);
  if (/\*/.test(wild ? text.replace(/^(https?:\/\/)\*\./i, "$1") : text))
    return { problem: "wildcard" };
  let url: URL;
  try {
    url = new URL(wild ? text.replace(/^(https?:\/\/)\*\./i, "$1wildcard-x.") : text);
  } catch {
    return { problem: "address" };
  }
  if (url.username || url.password || url.search || url.hash) return { problem: "path" };
  // A trailing slash is the browser's own serialisation of no path.
  const rest = text.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, "");
  if (rest && rest !== "/") return { problem: "path" };
  const host = url.hostname;
  if (url.protocol === "http:") {
    if (kind === "test" && !wild && LOCAL_HOSTS.has(host)) return { site: url.origin };
    return { problem: "https" };
  }
  if (url.protocol !== "https:") return { problem: "https" };
  if (wild) {
    const base = host.slice("wildcard-x.".length);
    if (url.port || !publicHost(base)) return { problem: "wildcard" };
    return { site: `https://*.${base}` };
  }
  if (kind === "test" && LOCAL_HOSTS.has(host)) return { site: url.origin };
  if (!publicHost(host)) return { problem: "host" };
  return { site: url.origin };
}

/**
 * True when the embedding page's `origin` (as the browser serialises it) is covered by `site`:
 * the same origin, or for `https://*.example.com` exactly one more label in front over https on
 * the default port (`https://blog.example.com`, never `https://example.com` or `https://a.b.example.com`).
 */
export function widgetOriginMatches(site: string, origin: string): boolean {
  if (!site || !origin) return false;
  if (site === origin) return true;
  const m = /^https:\/\/\*\.(.+)$/.exec(site);
  if (!m) return false;
  const o = /^https:\/\/([a-z0-9-]+)\.(.+)$/.exec(origin);
  return !!o && o[2] === m[1] && LABEL.test(o[1]!);
}

/** The host shown for a site (`www.elitesports.example`, `localhost:3000`). */
export const widgetSiteHost = (site: string): string => site.replace(/^https?:\/\//, "");

/** A count below 10 (and above 0) is said as "under 10" so no family stands out: null here. */
export const widgetCount = (n: number): number | null => (n > 0 && n < 10 ? null : n);

// --- wire shapes ---------------------------------------------------------------------------------

/** One allowed site of a key, with when a widget last opened there. */
export interface WidgetKeySiteWire {
  site: string;
  /** When a widget last opened on this site; null = not seen yet ("Waiting"). */
  lastSeenAt: string | null;
}

/** A site that framed one of the key's widgets without being on its list (last 7 days). */
export interface WidgetKeySeenWire {
  host: string;
  /** Times visitors there got the link instead of the widget; null = under 10. */
  times: number | null;
}

/** A working key (Keys tab, allowed sites, code). */
export interface WidgetKeyWire {
  /** `wk_…` */
  id: string;
  name: string;
  kind: WidgetKeyKind;
  /** The whole key: public, shown in full in the code. */
  key: string;
  /** "pk_live_ae1_7Gq2" */
  prefix: string;
  sites: WidgetKeySiteWire[];
  /** working (seen in use) | unused (never used) | test (a test key). */
  status: "working" | "unused" | "test";
  lastUsedAt: string | null;
  createdAt: string;
  createdByName: string;
  /** Who made it (`usr_…`), for their official photo beside the name. */
  createdById: string | null;
  seenElsewhere: WidgetKeySeenWire[];
}

/** A rotated or revoked key, listed for 90 days (EmbedKeys "Old keys"). */
export interface WidgetOldKeyWire {
  id: string;
  name: string;
  prefix: string;
  /** ending: rotated, still working until `endsAt`; stopped: no longer works. */
  status: "ending" | "stopped";
  rotatedAt: string | null;
  revokedAt: string | null;
  /** Who rotated or revoked it. */
  byName: string;
  byId: string | null;
  /** Until when a rotated key keeps working (grace), or when its grace ended. */
  endsAt: string | null;
  /** A host a widget with this key was seen on after it stopped, or null. */
  stillOn: string | null;
  /** The key that replaced it, or null. */
  replacedBy: string | null;
}

export interface WidgetKeysWire {
  keys: WidgetKeyWire[];
  old: WidgetOldKeyWire[];
  /** Shops a WordPress plugin or Shopify app is connected from, on keys that still work. */
  connections: WidgetConnectionWire[];
  limit: number;
  siteLimit: number;
  /** The server's answer: may this person create, rotate and revoke keys. */
  canManage: boolean;
}

// --- connect: the plugin and the app (boards EmbedWordPress, EmbedShopify; apps/academorix/docs/src/internal/integrations/connect-contract.md) ---

export type WidgetConnectPlatform = "wordpress" | "shopify";
export const WIDGET_CONNECT_PLATFORMS: readonly WidgetConnectPlatform[] = ["wordpress", "shopify"];
export const isWidgetConnectPlatform = (v: unknown): v is WidgetConnectPlatform =>
  typeof v === "string" && (WIDGET_CONNECT_PLATFORMS as readonly string[]).includes(v);

/** How long a connect request can be answered (the code, the poll value and the page all end then). */
export const WIDGET_CONNECT_MINUTES = 10;
/** The name of the key a connection makes (the boards' "WordPress site" and "Shop"). */
export const WIDGET_CONNECT_KEY_NAME: Record<WidgetConnectPlatform, string> = {
  wordpress: "WordPress site",
  shopify: "Shop",
};

/** A request code or poll value: 32 random bytes as base64url (43 characters). */
export const WIDGET_CONNECT_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type WidgetConnectProblem = WidgetSiteProblem;

/**
 * The shop address a plugin asks to connect, as an allowed site would be written: a public https
 * origin, never a wildcard (one shop, one address). The same words as an allowed site's problems.
 */
export function normaliseConnectShop(
  raw: string,
): { shop: string } | { problem: WidgetConnectProblem } {
  const r = normaliseWidgetSite(raw, "live");
  if ("problem" in r) return r;
  return r.site.includes("*") ? { problem: "wildcard" } : { shop: r.site };
}

/** A path on the shop to go back to (`/wp-admin/options-general.php?page=academorix`), or null. */
export function connectReturnPath(raw: string | null | undefined): string | null {
  const v = String(raw ?? "");
  return /^\/(?![/\\])[\x21-\x7e]{0,199}$/.test(v) ? v : null;
}

/** What starting a connect answers (`POST /sites/connect/requests`). */
export interface WidgetConnectStartWire {
  /** In the address the admin opens; single use. */
  code: string;
  /** Only the plugin holds it: it reads the answer. */
  poll: string;
  /** Where the admin says yes: the console's approval page. */
  approveUrl: string;
  expiresAt: string;
}

/** What polling answers (`POST /sites/connect/poll`). */
export interface WidgetConnectPollWire {
  state: "pending" | "approved" | "declined" | "expired";
  /** Present when approved. */
  key?: string;
  kind?: WidgetKeyKind;
  shop?: string;
  academyName?: string;
  /** The academy's website address, for `GET /sites/widget-access?host=&key=`. */
  siteHost?: string | null;
  /**
   * Who said yes: present ONLY when the approver chose to show their name to the shop's side
   * (`showApproverName` on approve, default false). Absent otherwise: the plugin then shows no name.
   */
  approvedByName?: string;
  approvedAt?: string;
  /**
   * The connection's left proof (ACA-2625): 43 base64url characters the plugin keeps with the key
   * and sends back on `POST /sites/connect/left`, so the console can believe "the shop left". Present
   * on an approved answer for the request that made or renewed the connection; absent for a request
   * a newer Allow of the same shop replaced. The same value on every poll of one request (it is
   * worked out from the poll value only the plugin holds); the server keeps only its SHA-256.
   * Never logged, never shown, never sent anywhere but `left`.
   */
  leftProof?: string;
}

/** What the plugin sends when the shop leaves (`POST /sites/connect/left`). */
export interface WidgetConnectLeftRequest {
  /** The academy's website host (the poll's `siteHost`). */
  host: string;
  /** The publishable key the connection made. */
  key: string;
  /** The shop's address (the poll's `shop`). */
  shop: string;
  /**
   * The connection's left proof from the approved poll (`leftProof`). Without it, or with a wrong
   * one, the mark is recorded unproven and the console's card shows nothing.
   */
  leftProof?: string;
}

/** What the approval page reads before Allow (`GET /marketing/site/widget-connect`). */
export interface WidgetConnectPreviewWire {
  platform: WidgetConnectPlatform;
  /** The shop's address (an https origin). */
  shop: string;
  /** pending: waiting for a yes; approved: already answered yes; declined; expired. */
  state: "pending" | "approved" | "declined" | "expired";
  /** When the shop asked (the unauthenticated ask): shown with the shop's host before Allow. */
  requestedAt: string;
  expiresAt: string;
  /** The academy the person is signed in to: where the key would be made. */
  academyName: string;
  /** The key's name ("WordPress site"). */
  keyName: string;
  /** True when this shop is already connected on a working key (Allow makes no second key). */
  alreadyConnected: boolean;
  /** "Back to your site": the shop's address and the path the plugin asked for, or null. */
  backTo: string | null;
  /** The server's answer: may this person say yes. */
  canManage: boolean;
  /**
   * Where the request came from, as a coarse country name from the edge's country header
   * ("United Arab Emirates"), or null when the edge did not say. Never an address.
   */
  requestRegion: string | null;
}

/** A shop connected from a plugin or app (Usage and Keys cards). */
export interface WidgetConnectionWire {
  keyId: string;
  keyName: string;
  keyPrefix: string;
  platform: WidgetConnectPlatform;
  shop: string;
  approvedByName: string;
  approvedById: string | null;
  approvedAt: string;
  /**
   * When the shop PROVED it disconnected itself (the admin then removes its address); else null.
   * An unproven `left` call is recorded but never shown: anyone could send one (CTO 28 Nov).
   */
  shopLeftAt: string | null;
  /** The key was rotated and is running out its grace. */
  ending: boolean;
}

/** What "Check my site" found on one page. */
export interface WidgetCheckWire {
  /** The page as checked (no query or fragment). */
  url: string;
  /**
   * found: the code with one of this academy's keys, and the page's site on that key's list;
   * not_listed: the code with one of this academy's keys, the site not on its list;
   * not_found: no Academorix code with this academy's key;
   * unreachable: the page could not be opened from our server.
   */
  outcome: "found" | "not_listed" | "not_found" | "unreachable";
  /** The loader version on the page ("1.1.0", or the pinned one), when found. */
  version: string | null;
  /** The kind of the academy's key on the page, when found. */
  kind: WidgetKeyKind | null;
  /** The key on the page (its id), when it is one of this academy's. */
  keyId: string | null;
  /** The page's site as an allowed site would be written (to add it). */
  site: string | null;
  checkedAt: string;
}

/** A count on the Usage tab: a number, or null for "under 10". */
export type WidgetUsageCount = number | null;

export interface WidgetUsageWire {
  days: 7 | 30;
  from: string;
  to: string;
  views: WidgetUsageCount;
  viewsBefore: WidgetUsageCount;
  requests: WidgetUsageCount;
  requestsBefore: WidgetUsageCount;
  confirmed: WidgetUsageCount;
  /** Timetable filters used in the period and in the one before (EmbedUsage "Branch filter used"). */
  filtered: WidgetUsageCount;
  filteredBefore: WidgetUsageCount;
  /** "Pressed Book a place" in the period and in the one before (EmbedUsage second KPI row). */
  booked: WidgetUsageCount;
  bookedBefore: WidgetUsageCount;
  /** Sites where a widget opened in the period, and how many sites the working keys allow. */
  sitesShowing: number;
  sitesAllowed: number;
  bySite: {
    host: string;
    widgets: string[];
    views: WidgetUsageCount;
    requests: WidgetUsageCount;
    lastSeenAt: string | null;
    /** False: not on any key's list; visitors got the link (`linkShown` times). */
    listed: boolean;
    linkShown: WidgetUsageCount;
  }[];
  byWidget: {
    widget: string;
    views: WidgetUsageCount;
    started: WidgetUsageCount;
    sent: WidgetUsageCount;
    filtered: WidgetUsageCount;
    /** "pressed Book a place" in the frame (the hand-off to the academy's booking page). */
    booked: WidgetUsageCount;
  }[];
}

/** What the sites Worker reads for a key on a site host (`GET /sites/widget-access`). */
export interface WidgetAccessWire {
  /** The allowed sites, exact origins and one-level wildcards. */
  sites: string[];
  test: boolean;
}

/** What a widget frame counts (`POST /sites/widget-seen`; forms count their own steps). */
export type WidgetEvent = "view" | "filter" | "book" | "started" | "sent" | "confirmed";
export const WIDGET_EVENTS: readonly WidgetEvent[] = [
  "view",
  "filter",
  "book",
  "started",
  "sent",
  "confirmed",
];

// --- saved widgets (canvas EmbedSetup step 6 "Save widget", the Widgets tab's rows) -----------------

/** Every widget a saved widget may be (the boards' list; the frames render each by its id). */
export type SavedWidgetKind =
  | "trial"
  | "timetable"
  | "open-day"
  | "branches"
  | "programmes"
  | "register"
  | "enquiry"
  | "results";
export const SAVED_WIDGET_KINDS: readonly SavedWidgetKind[] = [
  "trial",
  "timetable",
  "open-day",
  "branches",
  "programmes",
  "register",
  "enquiry",
  "results",
];

/** Saved widgets per academy, and the name's length. */
export const SAVED_WIDGET_LIMIT = 50;
export const SAVED_WIDGET_NAME_MAX = 60;

/** What the set-up steps chose (the snippet is rebuilt from it). */
export interface SavedWidgetSettings {
  look: "card" | "plain" | "compact";
  mode: "inline" | "button";
  theme: "auto" | "light" | "dark";
  /** The language the widget speaks: the visitor's (auto) or one of the fifteen. */
  lang: "auto" | SiteLocale;
  /** The key the code carries (`wk_…`), or null for the first working live key. */
  keyId: string | null;
  /** Narrowed to one branch (`scp_…`), or null for every branch. */
  branch: string | null;
}

export interface SavedWidgetWire {
  id: string;
  name: string;
  widget: SavedWidgetKind;
  settings: SavedWidgetSettings;
  updatedAt: string;
  /** Who saved it last (name read now; null when unknown). */
  updatedBy: string | null;
}

export interface SavedWidgetsWire {
  widgets: SavedWidgetWire[];
  limit: number;
  canManage: boolean;
}

const pickOf = <T extends string>(v: unknown, allowed: readonly T[], dflt: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : dflt;

/** A saved widget's settings, checked field by field; anything unknown falls back (pure). */
export function savedWidgetSettings(raw: unknown): SavedWidgetSettings {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    look: pickOf(r.look, ["card", "plain", "compact"] as const, "card"),
    mode: pickOf(r.mode, ["inline", "button"] as const, "inline"),
    theme: pickOf(r.theme, ["auto", "light", "dark"] as const, "auto"),
    lang: pickOf(r.lang, ["auto", ...SITE_LOCALES] as const, "auto"),
    keyId: typeof r.keyId === "string" && /^wk_[A-Za-z0-9_-]{12}$/.test(r.keyId) ? r.keyId : null,
    branch:
      typeof r.branch === "string" && /^scp_[A-Za-z0-9]{6,40}$/.test(r.branch) ? r.branch : null,
  };
}

export const isSavedWidgetKind = (v: unknown): v is SavedWidgetKind =>
  typeof v === "string" && (SAVED_WIDGET_KINDS as readonly string[]).includes(v);
