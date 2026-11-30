/*
 * Satellite imagery on the venue maps (owner item E2, 20 Nov): the academy's console draws Esri's World Imagery base map and the
 * managers trace on it. The Esri key is a PUBLIC ArcGIS Location Platform API key limited to the Basemaps privilege and to the
 * referrers https://*.academorix.com, https://*.academorix.online and http://localhost:*; it is not a secret in the strict sense
 * (it ends up in the browser), but it is still kept out of the code and the bundle: this service hands it to a signed-in manager's
 * browser only when the request comes from one of those hosts.
 *
 * An academy's own custom domain (ACA-1914) is not one of the key's referrers, so there the key never reaches the browser at all:
 * the style, its tiles, sprites and glyphs are fetched server-side (with a Referer on an Academorix host) and the browser gets a
 * style whose every address points at this service's proxy routes on the custom host's same-origin `/api`, with no token. A
 * custom host counts only when tenancy says it is a verified console domain of the caller's ACTIVE academy.
 *
 * Pure: the host rules, the style address, the style rewrite, the upstream allow-list, the request parsing and the cache lifetime,
 * tested alone. The key itself is never logged, audited, cached or put in an error.
 */

/** The Esri Basemap Styles API: the imagery style; the key travels as `token`, which MapLibre appends to the style address. */
export const ESRI_IMAGERY_STYLE = "arcgis/imagery";
const STYLE_BASE = "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles";

/** The words the map must show on the imagery: Esri's attribution requirement, on Academorix hosts and custom domains alike. */
export const ESRI_ATTRIBUTION = "Powered by Esri";

/** The prefix under which an academy's custom host serves the API same-origin (apps/academorix/console/src/worker/custom-host.ts API_PREFIX). */
export const CUSTOM_HOST_API_PREFIX = "/api";

/** This service's proxy routes, below the API origin. */
export const IMAGERY_PROXY_PATH = "/facilities/map/imagery";

/**
 * The header the custom-host Worker (apps/academorix/console/src/worker/custom-host.ts) sets to the host the page was served on, after dropping
 * any value the visitor sent; the Worker drops Origin and Referer, so this is how the API learns the page's host.
 */
export const CUSTOM_HOST_HEADER = "x-academorix-custom-host";

/**
 * Proxied requests (style, tiles, sprites, glyphs together) one academy may make per minute; over it the proxy answers 429. A
 * venue map view loads a few dozen tiles, so this leaves room for several managers panning at once and still caps a runaway loop.
 */
export const IMAGERY_PROXY_MAX_PER_MINUTE = 1200;

/** The longest any proxied answer is kept, even when Esri allows longer. */
export const IMAGERY_CACHE_MAX_MS = 24 * 60 * 60 * 1000;

/** The largest upstream answer the proxy passes on (a tile, a sprite sheet, a glyph range or the style). */
export const IMAGERY_MAX_BYTES = 4 * 1024 * 1024;

/** The hostname of an Origin or Referer value, lower-cased, with its scheme; null for anything that is not an http(s) address. */
function parse(value: string | null | undefined): { scheme: string; host: string } | null {
  if (!value || value.length > 2048) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { scheme: u.protocol, host: u.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

/** Whether the key may go to a page on this Origin / Referer: https on academorix.com or .online (and their subdomains), http on localhost. */
export function imageryAllowedFor(origin: string | null | undefined): boolean {
  const o = parse(origin);
  if (!o) return false;
  if (o.scheme === "http:") return o.host === "localhost";
  return ["academorix.com", "academorix.online"].some(
    (d) => o.host === d || o.host.endsWith(`.${d}`),
  );
}

/** The style address a map loads, key included: only ever built for an allowed caller, and never stored. */
export function imageryStyleUrl(key: string): string {
  return `${STYLE_BASE}/${ESRI_IMAGERY_STYLE}?token=${encodeURIComponent(key)}`;
}

/** The style address with no token: what the server fetches (the token is added at fetch time only). */
export const IMAGERY_STYLE_UPSTREAM = `${STYLE_BASE}/${ESRI_IMAGERY_STYLE}`;

/**
 * A custom host as the Worker passes it: a plain DNS name (lower-cased, no port, no scheme, not an IP literal), never an
 * Academorix host or localhost (those keep the direct key). Null for anything else.
 */
export function customHostOf(value: string | null | undefined): string | null {
  if (!value) return null;
  const host = value.trim().toLowerCase().replace(/\.$/, "");
  if (host.length === 0 || host.length > 253) return null;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(host))
    return null;
  if (host === "localhost" || imageryAllowedFor(`https://${host}`)) return null;
  return host;
}

/** The decision for one request: the direct key (Academorix host), the proxy (the active academy's verified domain), or nothing. */
export type ImageryMode = { kind: "direct" } | { kind: "proxy"; host: string } | { kind: "none" };

/**
 * The host rule. `origin` is the request's Origin (or Referer); `customHost` is the Worker's header; `hostTenant` is what tenancy
 * says that host belongs to (null when it is not a verified console domain); `activeTenant` is the caller's session academy.
 * An Academorix host keeps the direct key exactly as before; a custom host counts only when it is the active academy's own.
 */
export function imageryModeFor(input: {
  origin: string | null | undefined;
  customHost: string | null | undefined;
  hostTenant: string | null;
  activeTenant: string | null;
}): ImageryMode {
  if (imageryAllowedFor(input.origin)) return { kind: "direct" };
  const host = customHostOf(input.customHost);
  if (!host || !input.activeTenant || !input.hostTenant) return { kind: "none" };
  return input.hostTenant === input.activeTenant ? { kind: "proxy", host } : { kind: "none" };
}

/** The proxy base a custom host's page loads from: its own origin, same-origin `/api`, this service's imagery path. */
export const proxyBaseFor = (host: string): string =>
  `https://${host}${CUSTOM_HOST_API_PREFIX}${IMAGERY_PROXY_PATH}`;

/** Whether the server may fetch this address: https on the default port, on arcgis.com or one of its subdomains. */
export function upstreamAllowed(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.port !== "" || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return host === "arcgis.com" || host.endsWith(".arcgis.com");
}

/** The address with any `token` (any case) taken off its query: what the server keeps; the token is added only to the fetch. */
export function withoutToken(url: string): string {
  const q = url.indexOf("?");
  if (q < 0) return url;
  const kept = url
    .slice(q + 1)
    .split("&")
    .filter((p) => p !== "" && p.split("=")[0]!.toLowerCase() !== "token");
  return kept.length ? `${url.slice(0, q)}?${kept.join("&")}` : url.slice(0, q);
}

/** The address with the key as its `token`, for the server's own fetch only. */
export function withToken(url: string, key: string): string {
  const bare = withoutToken(url);
  return `${bare}${bare.includes("?") ? "&" : "?"}token=${encodeURIComponent(key)}`;
}

/** Where each proxied piece really lives (token-free templates); kept on the server only. */
export interface ImageryUpstreams {
  /** Source id → its tile template (`{z}`, `{x}`, `{y}`). */
  tiles: Record<string, string>;
  /** Sprite id → its base address (MapLibre adds `.json`, `.png`, `@2x.json`, `@2x.png`). */
  sprites: Record<string, string>;
  /** The glyph template (`{fontstack}`, `{range}`), when the style has one. */
  glyphs: string | null;
}

export type ImageryStyle = Record<string, unknown>;

/** The id a source, sprite or route segment may carry: letters, digits, `-`, `_`, `.`, at most 64. */
const SAFE_ID = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * A TileJSON source (`url`) made inline: its `tiles` resolved against the TileJSON address (Esri's are relative), `url` dropped.
 * Null when the TileJSON names no tiles. The caller has already checked `tileJsonUrl` against the allow-list.
 */
export function inlineTileJson(
  source: Record<string, unknown>,
  tileJson: unknown,
  tileJsonUrl: string,
): Record<string, unknown> | null {
  const tiles = (tileJson as { tiles?: unknown } | null)?.tiles;
  if (!Array.isArray(tiles) || tiles.length === 0 || typeof tiles[0] !== "string") return null;
  let first: string;
  try {
    first = new URL(tiles[0], withoutToken(tileJsonUrl)).toString();
  } catch {
    return null;
  }
  // `new URL` encodes the braces of `{z}` etc.; put them back so the template still fills.
  first = first.replace(/%7B/gi, "{").replace(/%7D/gi, "}");
  const out: Record<string, unknown> = { ...source, tiles: [first] };
  delete out.url;
  const tj = tileJson as Record<string, unknown>;
  for (const k of ["minzoom", "maxzoom", "bounds", "tileSize"] as const)
    if (out[k] === undefined && tj[k] !== undefined) out[k] = tj[k];
  return out;
}

export type RewriteResult =
  | { ok: true; style: ImageryStyle; upstreams: ImageryUpstreams }
  | { ok: false; reason: string };

/**
 * The style a custom host's page loads: every tile source, sprite and glyph address replaced by this service's proxy routes under
 * `proxyBase`, with no token anywhere. Refused (`ok: false`) when any upstream address is not on arcgis.com, when a source still
 * points at a TileJSON (`url`; the caller inlines those first), or when an id is not a safe route segment. Layers and everything
 * else are kept as they are.
 */
export function rewriteImageryStyle(style: unknown, proxyBase: string): RewriteResult {
  if (!style || typeof style !== "object" || Array.isArray(style))
    return { ok: false, reason: "style is not an object" };
  const input = style as ImageryStyle;
  const out: ImageryStyle = { ...input };
  const upstreams: ImageryUpstreams = { tiles: {}, sprites: {}, glyphs: null };

  const sources = (input.sources ?? {}) as Record<string, Record<string, unknown>>;
  const nextSources: Record<string, Record<string, unknown>> = {};
  for (const [id, source] of Object.entries(sources)) {
    if (!SAFE_ID.test(id)) return { ok: false, reason: "source id" };
    if (!source || typeof source !== "object") return { ok: false, reason: "source" };
    if (typeof source.url === "string") return { ok: false, reason: "tilejson not inlined" };
    const tiles = source.tiles;
    if (tiles === undefined) {
      // a GeoJSON or other inline source: no address to proxy, but never a remote `data` address
      if (typeof source.data === "string") return { ok: false, reason: "remote data source" };
      nextSources[id] = source;
      continue;
    }
    if (!Array.isArray(tiles) || tiles.length === 0 || typeof tiles[0] !== "string")
      return { ok: false, reason: "tiles" };
    for (const t of tiles)
      if (typeof t !== "string" || !upstreamAllowed(t)) return { ok: false, reason: "upstream" };
    upstreams.tiles[id] = withoutToken(tiles[0]);
    nextSources[id] = {
      ...source,
      tiles: [`${proxyBase}/tiles/${id}/{z}/{x}/{y}`],
    };
  }
  out.sources = nextSources;

  const sprite = input.sprite;
  if (typeof sprite === "string") {
    if (!upstreamAllowed(sprite)) return { ok: false, reason: "upstream" };
    upstreams.sprites.default = withoutToken(sprite);
    out.sprite = `${proxyBase}/sprite/default/sprite`;
  } else if (Array.isArray(sprite)) {
    const next: { id: string; url: string }[] = [];
    for (const s of sprite as { id?: unknown; url?: unknown }[]) {
      if (typeof s?.id !== "string" || !SAFE_ID.test(s.id) || typeof s.url !== "string")
        return { ok: false, reason: "sprite" };
      if (!upstreamAllowed(s.url)) return { ok: false, reason: "upstream" };
      upstreams.sprites[s.id] = withoutToken(s.url);
      next.push({ id: s.id, url: `${proxyBase}/sprite/${s.id}/sprite` });
    }
    out.sprite = next;
  } else if (sprite !== undefined) return { ok: false, reason: "sprite" };

  if (typeof input.glyphs === "string") {
    if (!upstreamAllowed(input.glyphs)) return { ok: false, reason: "upstream" };
    upstreams.glyphs = withoutToken(input.glyphs);
    out.glyphs = `${proxyBase}/glyphs/{fontstack}/{range}.pbf`;
  } else if (input.glyphs !== undefined) return { ok: false, reason: "glyphs" };

  return { ok: true, style: out, upstreams };
}

/** True when `text` carries the key or any `token=` (any case): the last check before a custom-domain body goes out. */
export function leaksToken(text: string, key: string): boolean {
  return (key.length > 0 && text.includes(key)) || /token=/i.test(text);
}

/** One proxied request, parsed from the path after `IMAGERY_PROXY_PATH`. */
export type ImageryPiece =
  | { kind: "style" }
  | { kind: "tile"; source: string; z: number; x: number; y: number }
  | { kind: "sprite"; id: string; file: SpriteFile }
  | { kind: "glyphs"; fontstack: string; range: string };

const SPRITE_FILES = ["sprite.json", "sprite.png", "sprite@2x.json", "sprite@2x.png"] as const;
export type SpriteFile = (typeof SPRITE_FILES)[number];

const int = (s: string | undefined): number | null =>
  s !== undefined && /^\d{1,8}$/.test(s) ? Number(s) : null;

/**
 * The piece a proxy path names (the path after `/facilities/map/imagery`, query ignored), or null for anything malformed: a zoom
 * past 24, a tile outside the zoom's grid, an unknown sprite file, a range that is not `<from>-<to>`, a font stack with anything
 * but letters, digits, spaces, commas, `-` and `_`.
 */
export function parseImageryPath(rest: string): ImageryPiece | null {
  const path = rest.split("?")[0]!;
  const parts = path.split("/").filter((p) => p !== "");
  let seg: string[];
  try {
    seg = parts.map((p) => decodeURIComponent(p));
  } catch {
    return null;
  }
  if (seg.length === 1 && seg[0] === "style") return { kind: "style" };
  if (seg[0] === "tiles" && seg.length === 5) {
    const [, source, zs, xs, ys] = seg;
    const z = int(zs);
    const x = int(xs);
    const y = int(ys);
    if (!SAFE_ID.test(source!) || z === null || x === null || y === null || z > 24) return null;
    const n = 2 ** z;
    if (x >= n || y >= n) return null;
    return { kind: "tile", source: source!, z, x, y };
  }
  if (seg[0] === "sprite" && seg.length === 3) {
    const [, id, file] = seg;
    if (!SAFE_ID.test(id!) || !(SPRITE_FILES as readonly string[]).includes(file!)) return null;
    return { kind: "sprite", id: id!, file: file as SpriteFile };
  }
  if (seg[0] === "glyphs" && seg.length === 3) {
    const [, fontstack, file] = seg;
    const m = /^(\d{1,5}-\d{1,5})\.pbf$/.exec(file!);
    if (!m || !/^[A-Za-z0-9 ,_-]{1,200}$/.test(fontstack!)) return null;
    return { kind: "glyphs", fontstack: fontstack!, range: m[1]! };
  }
  return null;
}

/** The token-free upstream address of a piece, or null when the style names no such source, sprite or glyph template. */
export function upstreamFor(
  piece: Exclude<ImageryPiece, { kind: "style" }>,
  up: ImageryUpstreams,
): string | null {
  if (piece.kind === "tile") {
    const t = up.tiles[piece.source];
    if (!t) return null;
    return t
      .replace(/\{z\}/g, String(piece.z))
      .replace(/\{x\}/g, String(piece.x))
      .replace(/\{y\}/g, String(piece.y));
  }
  if (piece.kind === "sprite") {
    const base = up.sprites[piece.id];
    if (!base) return null;
    const q = base.indexOf("?");
    const path = q < 0 ? base : base.slice(0, q);
    const query = q < 0 ? "" : base.slice(q);
    return `${path}${piece.file.slice("sprite".length)}${query}`;
  }
  if (!up.glyphs) return null;
  return up.glyphs
    .replace(/\{fontstack\}/g, encodeURIComponent(piece.fontstack))
    .replace(/\{range\}/g, piece.range);
}

/** The cache key of a piece: its coordinates (source/z/x/y, sprite id + file, font stack + range), never a person or academy. */
export function cacheKeyOf(piece: ImageryPiece): string {
  switch (piece.kind) {
    case "style":
      return "style";
    case "tile":
      return `tile/${piece.source}/${piece.z}/${piece.x}/${piece.y}`;
    case "sprite":
      return `sprite/${piece.id}/${piece.file}`;
    case "glyphs":
      return `glyphs/${piece.fontstack}/${piece.range}`;
  }
}

/**
 * How long an upstream answer may be kept, in ms: no longer than its Cache-Control (`s-maxage`, else `max-age`) or, without
 * either, its Expires (against its Date, else `now`); 0 (do not keep) for `no-store`, `no-cache`, `private`, no lifetime at all,
 * or anything unreadable. Capped at `IMAGERY_CACHE_MAX_MS`.
 */
export function cacheTtlMs(
  headers: { cacheControl?: string | null; expires?: string | null; date?: string | null },
  now: number,
): number {
  const cc = (headers.cacheControl ?? "").toLowerCase();
  const directives = new Map<string, string | true>();
  for (const part of cc.split(",")) {
    const [k, v] = part.trim().split("=");
    if (k) directives.set(k.trim(), v === undefined ? true : v.trim().replace(/^"|"$/g, ""));
  }
  if (directives.has("no-store") || directives.has("no-cache") || directives.has("private"))
    return 0;
  const age = directives.get("s-maxage") ?? directives.get("max-age");
  if (age !== undefined) {
    if (typeof age !== "string" || !/^\d{1,10}$/.test(age)) return 0;
    return Math.min(Number(age) * 1000, IMAGERY_CACHE_MAX_MS);
  }
  if (headers.expires) {
    const exp = Date.parse(headers.expires);
    if (Number.isNaN(exp)) return 0;
    const base = headers.date ? Date.parse(headers.date) : NaN;
    const ttl = exp - (Number.isNaN(base) ? now : base);
    return ttl > 0 ? Math.min(ttl, IMAGERY_CACHE_MAX_MS) : 0;
  }
  return 0;
}
