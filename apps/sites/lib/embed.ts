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
 * The widgets are off unless `SITES_WIDGETS=on` (a 404 otherwise, so production does not change).
 * Every embed answer stays unframable (`frame-ancestors 'none'`) unless `SITES_EMBED_FRAMING` opens
 * it: "dev" allows exactly one `http://localhost:<port>` or `http://127.0.0.1:<port>` parent (the
 * local test page). Anything else keeps 'none' until the publishable key and its allowed-origin
 * list exist (backend gap: the allowed origins will come from the API, per key).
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

/**
 * The embed exception, applied by the Worker after the site's own headers (`withResponseHeaders`)
 * on an embed path. Anything but a 200 is returned untouched (a widget that is off, an unknown
 * widget or site is a plain 404 with today's headers). A 200 is never cached or indexed; it is
 * framable only when the page names a parent origin this framing mode allows, and then by that
 * origin alone (no X-Frame-Options, `frame-ancestors <origin>`).
 */
export async function withEmbedHeaders(
  res: Response,
  framingRaw: string | null | undefined,
): Promise<Response> {
  if (res.status !== 200) return res;
  const html = await res.text();
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.delete("Content-Length");
  const origin = renderedParentOrigin(html);
  const policy = isAllowedParent(origin, framingMode(framingRaw))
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
