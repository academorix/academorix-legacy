/*
 * The embeddable widgets on the sites Worker (study 03-embed-widgets, canvas EmbedMap). Pure and
 * import-free: the Worker entry (custom-worker.mjs), the embed route (app/embed) and
 * scripts/site-embed.test.mjs load this one file, so the path rule, the switch, the framing rule
 * and the header exception are the same on both sides of the Worker boundary (lib/preview.ts is
 * the precedent).
 *
 *   /~embed/<widget>?v=1&look=card&theme=auto&id=w1      the widget in the site's default language
 *   /ar/~embed/<widget>?…                                 in a chosen language
 *
 * The widgets are off unless `SITES_WIDGETS=on` (a 404 otherwise). Every embed answer stays
 * unframable (`frame-ancestors 'none'`) unless one of these opens it to the ONE origin of the page
 * that embeds it (never a list, never a wildcard source):
 *   - the publishable key in the frame's address (`key=pk_…`, the loader's `data-key`): the
 *     embedding page's origin is on the key's allowed sites as the API answers them
 *     (`GET /sites/widget-access?host=&key=`, cached per host and key for a minute in the Worker);
 *   - the console's own origin of this environment (the set-up screen's live preview);
 *   - `SITES_EMBED_FRAMING=dev`: exactly one `http://localhost:<port>` or `http://127.0.0.1:<port>`
 *     parent (the local test page).
 * Any miss (no key, an unknown, revoked or other academy's key, a site not on the list, the API
 * unreachable) keeps 'none': the visitor gets the loader's fallback link to the academy's site.
 */

/** The widget's public address: `~embed/` right after the host or a language prefix. */
export const EMBED_PATH = /^\/(?:(?:en|ar|ru)\/)?~embed\//;

/** True for a request the embed route answers (and the only paths the embed exception may touch). */
export const isEmbedPath = (pathname: string): boolean => EMBED_PATH.test(pathname);

/**
 * The display widgets of version 1, as the path names them (the element is `academorix-<name>`).
 * Only public data: the trial widget is the hand-off to the academy's own site, never a form.
 */
export const EMBED_WIDGETS = ["timetable", "programmes", "open-day", "trial", "branches"] as const;
export type EmbedWidget = (typeof EMBED_WIDGETS)[number];

export const isEmbedWidget = (raw: string | null | undefined): raw is EmbedWidget =>
  (EMBED_WIDGETS as readonly string[]).includes(raw ?? "");

export type EmbedLook = "card" | "plain" | "compact";
export type EmbedTheme = "auto" | "light" | "dark";

export interface EmbedOptions {
  look: EmbedLook;
  theme: EmbedTheme;
  /** The loader's id for this frame (echoed in every message), or null: the frame posts nothing. */
  id: string | null;
  /** Drawn inside the loader's pop-up (`in=dialog`): no border, room for the close button. */
  inDialog: boolean;
}

const one = (v: string | string[] | undefined): string =>
  (Array.isArray(v) ? v[0] : v)?.trim().toLowerCase() ?? "";

/** The frame's options from its query; anything unknown falls back to the default, never errors. */
export function embedOptions(query: Record<string, string | string[] | undefined>): EmbedOptions {
  const look = one(query.look);
  const theme = one(query.theme);
  const id = one(query.id);
  return {
    look: look === "plain" || look === "compact" ? look : "card",
    theme: theme === "light" || theme === "dark" ? theme : "auto",
    id: /^[a-z0-9]{1,16}$/.test(id) ? id : null,
    inDialog: one(query.in) === "dialog",
  };
}

/** The widgets switch: on only when the variable says exactly "on". */
export const widgetsOn = (raw: string | null | undefined): boolean =>
  String(raw ?? "")
    .trim()
    .toLowerCase() === "on";

export type EmbedFraming = "dev" | "none";

/** `SITES_EMBED_FRAMING`: "dev" opens the frames to local test pages; anything else keeps 'none'. */
export const framingMode = (raw: string | null | undefined): EmbedFraming =>
  String(raw ?? "")
    .trim()
    .toLowerCase() === "dev"
    ? "dev"
    : "none";

/**
 * True when `origin` may frame a widget under this framing mode. "dev": exactly
 * `http://localhost:<port>` or `http://127.0.0.1:<port>`, as the browser serialises an origin (no
 * path, user, upper case or default port). "none": nothing. Never a wildcard, never a site host.
 */
export function isAllowedParent(
  origin: string | null | undefined,
  framing: EmbedFraming,
): origin is string {
  if (framing !== "dev" || typeof origin !== "string" || !origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.origin !== origin) return false;
  return (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
    url.port !== ""
  );
}

/**
 * The embedding page's origin from the frame request's `Referer` (the loader asks for
 * `referrerpolicy="strict-origin"`, so it is an origin), or null when it may not frame a widget.
 * A forged Referer gains nothing: the browser checks `frame-ancestors` against the real parent.
 */
export function parentOriginFrom(
  referer: string | null | undefined,
  framing: EmbedFraming,
): string | null {
  if (!referer) return null;
  let origin: string;
  try {
    origin = new URL(referer).origin;
  } catch {
    return null;
  }
  return isAllowedParent(origin, framing) ? origin : null;
}

/**
 * The parent origin a frame was rendered for: the `data-parent-origin` attribute of its `<html>`
 * start tag (frame.js reads the same attribute). React escapes `"`, `<` and `>` in attribute values
 * and text, so academy content can't end that tag or forge the attribute.
 */
export function renderedParentOrigin(html: string): string | null {
  const tag = /<html\b[^>]*>/i.exec(html)?.[0];
  return (tag && /\sdata-parent-origin="([^"]*)"/.exec(tag)?.[1]) || null;
}

/** The policy's `frame-ancestors 'none'` opened to `origin`; null when the policy has no such part. */
export function embedFramedPolicy(
  policy: string | null | undefined,
  origin: string,
): string | null {
  const parts = (policy ?? "").split("; ");
  const at = parts.indexOf("frame-ancestors 'none'");
  if (at < 0) return null;
  parts[at] = `frame-ancestors ${origin}`;
  return parts.join("; ");
}

// --- the publishable key -------------------------------------------------------------------------

/** = WIDGET_KEY_PATTERN in @academorix/domain (this file stays import-free). */
export const EMBED_KEY = /^pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}$/;

/** The publishable key in a frame's address (`key=`), or null when there is none or it is malformed. */
export function embedKeyOf(search: string | URLSearchParams | null | undefined): string | null {
  const q = typeof search === "string" ? new URLSearchParams(search) : search;
  const key = q?.get("key") ?? "";
  return EMBED_KEY.test(key) ? key : null;
}

/** A key's allowed sites as the API answers them (`WidgetAccessWire`). */
export interface EmbedAccess {
  sites: string[];
  test: boolean;
}

/** An allowed site: an origin, or a one-level wildcard over https. Never `*` alone. */
const SITE = /^(?:https:\/\/(?:\*\.)?|http:\/\/)[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::\d{1,5})?$/;

/** The API's answer, checked field by field; anything else is a miss. */
export function accessFrom(body: unknown): EmbedAccess | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.sites) || b.sites.length > 10 || typeof b.test !== "boolean") return null;
  const sites = b.sites.filter((x): x is string => typeof x === "string" && SITE.test(x));
  return sites.length === b.sites.length ? { sites, test: b.test } : null;
}

/**
 * True when the embedding page's `origin` is covered by `site` (= widgetOriginMatches in
 * @academorix/domain): the same origin, or for `https://*.example.com` exactly one more label in
 * front, over https on the default port. http is only ever an exact local origin of a test key.
 */
export function siteMatches(site: string, origin: string): boolean {
  if (!site || !origin) return false;
  if (site === origin) return true;
  const m = /^https:\/\/\*\.(.+)$/.exec(site);
  if (!m) return false;
  const o = /^https:\/\/([a-z0-9-]+)\.(.+)$/.exec(origin);
  return !!o && o[2] === m[1] && /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(o[1]!);
}

/** True when this key's answer lets `origin` frame a widget. */
export const accessAllows = (
  access: EmbedAccess | null | undefined,
  origin: string | null | undefined,
): origin is string =>
  !!access && typeof origin === "string" && access.sites.some((s) => siteMatches(s, origin));

/**
 * The embedding page's origin from a frame request's `Referer` (the loader asks for
 * `strict-origin`), whatever it is: an http(s) origin as the browser serialises it, else null.
 * The frame names it on `<html>` so frame.js can talk to it; the Worker decides whether it may
 * frame the widget, and the browser checks `frame-ancestors` against the real parent.
 */
export function refererOrigin(referer: string | null | undefined): string | null {
  if (!referer) return null;
  try {
    const u = new URL(referer);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** The widget word of an embed path (`/ar/~embed/trial` → `trial`), or null. */
export const embedWidgetOf = (pathname: string): string | null =>
  /^\/(?:(?:en|ar|ru)\/)?~embed\/([a-z-]{1,24})$/.exec(pathname)?.[1] ?? null;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Reads a key's allowed sites from the API: `GET <api>/sites/widget-access?host=&key=`. A 404,
 * any other answer, a malformed body, a timeout (2 s) or a network error is null (a miss).
 */
export function apiAccess(
  apiUrl: string | null | undefined,
  fetchImpl: Fetch = fetch,
): (host: string, key: string) => Promise<EmbedAccess | null> {
  const base = String(apiUrl ?? "").replace(/\/+$/, "");
  return async (host, key) => {
    if (!base || !host || !EMBED_KEY.test(key)) return null;
    try {
      const q = new URLSearchParams({ host, key });
      const res = await fetchImpl(`${base}/sites/widget-access?${q.toString()}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(2000),
      });
      return res.status === 200 ? accessFrom(await res.json()) : null;
    } catch {
      return null;
    }
  };
}

/**
 * The Worker's short memory of keys, per site host and key (per isolate): an answer for a minute,
 * a miss for 15 s (a newly added site shows within that), at most 500 entries. A request that
 * fails is not remembered.
 */
export function accessCache(
  read: (host: string, key: string) => Promise<EmbedAccess | null>,
  opts: { ttlMs?: number; missMs?: number; max?: number; now?: () => number } = {},
): (host: string, key: string) => Promise<EmbedAccess | null> {
  const ttl = opts.ttlMs ?? 60_000;
  const miss = opts.missMs ?? 15_000;
  const max = opts.max ?? 500;
  const now = opts.now ?? Date.now;
  const memo = new Map<string, { at: number; value: EmbedAccess | null }>();
  return async (host, key) => {
    const id = `${host}\n${key}`;
    const hit = memo.get(id);
    if (hit && now() - hit.at < (hit.value ? ttl : miss)) return hit.value;
    const value = await read(host, key);
    memo.delete(id);
    if (memo.size >= max) memo.delete(memo.keys().next().value!);
    memo.set(id, { at: now(), value });
    return value;
  };
}

/**
 * Counts one frame render on the embedding site (`POST <api>/sites/widget-seen`): the site host,
 * the key, the widget word and the parent origin. Nothing about the visitor. Never throws.
 */
export async function reportEmbedView(
  apiUrl: string | null | undefined,
  input: { host: string; key: string; widget: string; parent: string },
  fetchImpl: Fetch = fetch,
): Promise<void> {
  const base = String(apiUrl ?? "").replace(/\/+$/, "");
  if (!base) return;
  try {
    await fetchImpl(`${base}/sites/widget-seen`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...input, event: "view" }),
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    // Counting is best effort: the widget shows either way.
  }
}

/** What else, besides the framing mode, may open a frame (custom-worker.mjs fills it per request). */
export interface EmbedFramingRules {
  /** The key's allowed sites as the API answered them, or null (no key, a miss). */
  access?: EmbedAccess | null;
  /** True for this deployment's console origin (lib/preview.ts `isConsoleOrigin`): the set-up preview. */
  console?: (origin: string) => boolean;
}

/** May `origin` frame a widget under these rules (pure; the one decision of the exception). */
export function mayFrame(
  origin: string | null | undefined,
  framingRaw: string | null | undefined,
  rules: EmbedFramingRules = {},
): origin is string {
  if (typeof origin !== "string" || !origin) return false;
  return (
    isAllowedParent(origin, framingMode(framingRaw)) ||
    accessAllows(rules.access, origin) ||
    rules.console?.(origin) === true
  );
}

/**
 * The embed exception, applied by the Worker after the site's own headers (`withResponseHeaders`)
 * on an embed path. Anything but a 200 is returned untouched (a widget that is off, an unknown
 * widget or site is a plain 404 with today's headers). A 200 is never cached or indexed; it is
 * framable only when the page names a parent origin that `mayFrame` allows, and then by that
 * origin alone (no X-Frame-Options, `frame-ancestors <origin>`).
 */
export async function withEmbedHeaders(
  res: Response,
  framingRaw: string | null | undefined,
  rules: EmbedFramingRules = {},
): Promise<Response> {
  if (res.status !== 200) return res;
  const html = await res.text();
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.delete("Content-Length");
  const origin = renderedParentOrigin(html);
  const policy = mayFrame(origin, framingRaw, rules)
    ? embedFramedPolicy(headers.get("Content-Security-Policy"), origin)
    : null;
  if (policy) {
    headers.set("Content-Security-Policy", policy);
    headers.delete("X-Frame-Options");
  }
  return new Response(html, { status: 200, headers });
}

/** The same-origin script every frame loads: height and ready messages, the theme message. */
export const EMBED_FRAME_SCRIPT = "/embed/v1/frame.js";

/** The loader a host page includes, served by the academy's own site host for now. */
export const EMBED_LOADER = "/embed/v1/loader.js";
