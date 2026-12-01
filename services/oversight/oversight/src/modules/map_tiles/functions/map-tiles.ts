/*
 * The authority map's tiles (row 21.12b, ACA-890). Built to the CTO decision of 26 Nov:
 *
 *   - Esri base maps, fetched by THIS service through its own tile route, the way ACA-1914 serves an
 *     academy's custom domain: the official's browser loads the style, tiles, sprites and glyphs from the
 *     authority host's same-origin `/api/oversight/map/tiles/...` and never talks to a map provider, so no
 *     provider sees an official's address or viewport; the key never leaves the server;
 *   - self-hosted tiles inside the authority's region (cell) as the fallback: chosen when the Esri key is
 *     unset or Esri keeps failing, and only when a cell tile server is configured;
 *   - the demo's public CARTO tiles are a placeholder only and are never served from here: a public
 *     provider host is refused as a "self-hosted" style (`PUBLIC_TILE_HOSTS`).
 *
 * Pure: the provider choice, the allow-list, the style rewrite, the path rules, the cache lifetime and the
 * circuit that moves the map to the fallback. The proxy is map-tiles-proxy.ts, the wire map-tiles-api.ts.
 */

export type TileProvider = "esri" | "self_hosted";
export const TILE_PROVIDERS: readonly TileProvider[] = ["esri", "self_hosted"];

/** The map has a light and a dark style (the app's two themes). */
export type TileTheme = "light" | "dark";
export const TILE_THEMES: readonly TileTheme[] = ["light", "dark"];

/** Esri's Basemap Styles API (v2) and the two styles the authority map draws. */
const ESRI_STYLE_BASE =
  "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles";
export const ESRI_STYLES: Readonly<Record<TileTheme, string>> = {
  light: `${ESRI_STYLE_BASE}/arcgis/light-gray`,
  dark: `${ESRI_STYLE_BASE}/arcgis/dark-gray`,
};

/** The words each provider asks the map to show. */
export const TILE_ATTRIBUTION: Readonly<Record<TileProvider, string>> = {
  esri: "Powered by Esri",
  self_hosted: "© OpenStreetMap contributors",
};

/** This service's tile routes, below the API origin. */
export const TILE_ROUTE = "/oversight/map/tiles";
/** The prefix under which an authority host serves the API same-origin (apps/oversight/oversight/src/worker/proxy.ts). */
export const AUTHORITY_HOST_API_PREFIX = "/api";

/** Proxied requests (style, tiles, sprites, glyphs together) one authority may make per minute. */
export const TILE_PROXY_MAX_PER_MINUTE = 1200;
/** The longest any proxied answer is kept, even when the provider allows longer. */
export const TILE_CACHE_MAX_MS = 24 * 60 * 60 * 1000;
/** The largest upstream answer the proxy passes on. */
export const TILE_MAX_BYTES = 4 * 1024 * 1024;

/** Public tile hosts that send a viewer's viewport to a provider outside the cell: never a fallback. */
export const PUBLIC_TILE_HOSTS: readonly string[] = [
  "cartocdn.com",
  "carto.com",
  "openstreetmap.org",
  "openfreemap.org",
  "maptiler.com",
  "mapbox.com",
  "stadiamaps.com",
  "googleapis.com",
];

const hostIn = (host: string, domains: readonly string[]): boolean =>
  domains.some((d) => host === d || host.endsWith(`.${d}`));

/** The cell's own tile server, per theme (https style documents); "" while it is not stood up. */
export interface SelfHostedTiles {
  light: string;
  dark: string;
}

/** The host of a self-hosted style address when it may serve the map: https, default port, not public. */
export function selfHostedHost(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.port !== "" || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (hostIn(host, PUBLIC_TILE_HOSTS) || hostIn(host, ["arcgis.com"])) return null;
  return host;
}

/** Whether both themes of the self-hosted tiles are configured and allowed. */
export function selfHostedReady(s: SelfHostedTiles): boolean {
  return !!selfHostedHost(s.light) && !!selfHostedHost(s.dark);
}

/** The style document a provider's theme starts from (token-free), or null when it is not configured. */
export function styleUpstream(
  provider: TileProvider,
  theme: TileTheme,
  self: SelfHostedTiles,
): string | null {
  if (provider === "esri") return ESRI_STYLES[theme];
  return selfHostedHost(self[theme]) ? self[theme] : null;
}

/**
 * Whether the server may fetch `url` for this provider: https on the default port, on arcgis.com (Esri)
 * or exactly the configured self-hosted host of that theme.
 */
export function upstreamAllowedFor(
  provider: TileProvider,
  url: string,
  selfHost: string | null,
): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.port !== "" || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  if (provider === "esri") return hostIn(host, ["arcgis.com"]);
  return selfHost !== null && host === selfHost;
}

/**
 * The provider for the next style load: Esri while its key is set and its circuit is closed; else the
 * cell's own tiles when they are configured; else Esri anyway when only its circuit is open (better a slow
 * map than none); else none (the map keeps no base layer and says tiles are unavailable).
 */
export function pickTileProvider(input: {
  esriKey: boolean;
  esriOpen: boolean;
  selfHosted: SelfHostedTiles;
}): TileProvider | null {
  if (input.esriKey && !input.esriOpen) return "esri";
  if (selfHostedReady(input.selfHosted)) return "self_hosted";
  if (input.esriKey) return "esri";
  return null;
}

/** Consecutive Esri failures that open the circuit, and how long it stays open. */
export const CIRCUIT_FAILURES = 5;
export const CIRCUIT_OPEN_MS = 5 * 60_000;

/**
 * Esri's circuit: `CIRCUIT_FAILURES` failed upstream fetches in a row open it for `CIRCUIT_OPEN_MS`, and
 * the next style load goes to the fallback; one success closes it. In-process, per instance.
 */
export class TileCircuit {
  private failures = 0;
  private openUntil = 0;

  isOpen(now: number): boolean {
    return now < this.openUntil;
  }

  failed(now: number): void {
    this.failures += 1;
    if (this.failures >= CIRCUIT_FAILURES) {
      this.openUntil = now + CIRCUIT_OPEN_MS;
      this.failures = 0;
    }
  }

  succeeded(): void {
    this.failures = 0;
    this.openUntil = 0;
  }
}

/** The address with any `token` (any case) taken off its query: what the server keeps. */
export function withoutToken(url: string): string {
  const q = url.indexOf("?");
  if (q < 0) return url;
  const kept = url
    .slice(q + 1)
    .split("&")
    .filter((p) => p !== "" && p.split("=")[0]!.toLowerCase() !== "token");
  return kept.length ? `${url.slice(0, q)}?${kept.join("&")}` : url.slice(0, q);
}

/** The address with the key as its `token`, for the server's own fetch only (Esri). */
export function withToken(url: string, key: string): string {
  const bare = withoutToken(url);
  return `${bare}${bare.includes("?") ? "&" : "?"}token=${encodeURIComponent(key)}`;
}

/** True when `text` carries the key or any `token=`: the last check before a body goes out. */
export function leaksToken(text: string, key: string | null): boolean {
  return (!!key && key.length > 0 && text.includes(key)) || /token=/i.test(text);
}

/** Where each proxied piece of one provider's theme really lives (token-free); kept on the server only. */
export interface TileUpstreams {
  tiles: Record<string, string>;
  sprites: Record<string, string>;
  glyphs: string | null;
}

/** A source, sprite or route id: letters, digits, `-`, `_`, `.`, at most 64. */
const SAFE_ID = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * A TileJSON source (`url`) made inline: its `tiles` resolved against the TileJSON address, `url` dropped.
 * Null when the TileJSON names no tiles. The caller has already allow-listed `tileJsonUrl`.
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
  first = first.replace(/%7B/gi, "{").replace(/%7D/gi, "}");
  const out: Record<string, unknown> = { ...source, tiles: [first] };
  delete out.url;
  const tj = tileJson as Record<string, unknown>;
  for (const k of ["minzoom", "maxzoom", "bounds", "tileSize"] as const)
    if (out[k] === undefined && tj[k] !== undefined) out[k] = tj[k];
  return out;
}

export type TileRewrite =
  | { ok: true; style: Record<string, unknown>; upstreams: TileUpstreams }
  | { ok: false; reason: string };

/**
 * The style the official's map loads: every tile source, sprite and glyph address replaced by this
 * service's routes under `base` (`<base>/tile/<provider>/<theme>/<source>/{z}/{x}/{y}` and the like),
 * with no token anywhere. Refused when an upstream address is not allowed for the provider, a source still
 * points at a TileJSON (inline it first), a source loads remote GeoJSON, or an id is not route-safe.
 */
export function rewriteTileStyle(
  style: unknown,
  input: { base: string; provider: TileProvider; theme: TileTheme; selfHost: string | null },
): TileRewrite {
  if (!style || typeof style !== "object" || Array.isArray(style))
    return { ok: false, reason: "style is not an object" };
  const allowed = (u: string) => upstreamAllowedFor(input.provider, u, input.selfHost);
  const at = (kind: string) => `${input.base}/${kind}/${input.provider}/${input.theme}`;
  const src = style as Record<string, unknown>;
  const out: Record<string, unknown> = { ...src };
  const upstreams: TileUpstreams = { tiles: {}, sprites: {}, glyphs: null };

  const sources = (src.sources ?? {}) as Record<string, Record<string, unknown>>;
  const next: Record<string, Record<string, unknown>> = {};
  for (const [id, source] of Object.entries(sources)) {
    if (!SAFE_ID.test(id)) return { ok: false, reason: "source id" };
    if (!source || typeof source !== "object") return { ok: false, reason: "source" };
    if (typeof source.url === "string") return { ok: false, reason: "tilejson not inlined" };
    const tiles = source.tiles;
    if (tiles === undefined) {
      if (typeof source.data === "string") return { ok: false, reason: "remote data source" };
      next[id] = source;
      continue;
    }
    if (!Array.isArray(tiles) || tiles.length === 0) return { ok: false, reason: "tiles" };
    for (const t of tiles)
      if (typeof t !== "string" || !allowed(t)) return { ok: false, reason: "upstream" };
    upstreams.tiles[id] = withoutToken(tiles[0] as string);
    next[id] = { ...source, tiles: [`${at("tile")}/${id}/{z}/{x}/{y}`] };
  }
  out.sources = next;

  const sprite = src.sprite;
  if (typeof sprite === "string") {
    if (!allowed(sprite)) return { ok: false, reason: "upstream" };
    upstreams.sprites.default = withoutToken(sprite);
    out.sprite = `${at("sprite")}/default/sprite`;
  } else if (Array.isArray(sprite)) {
    const list: { id: string; url: string }[] = [];
    for (const s of sprite as { id?: unknown; url?: unknown }[]) {
      if (typeof s?.id !== "string" || !SAFE_ID.test(s.id) || typeof s.url !== "string")
        return { ok: false, reason: "sprite" };
      if (!allowed(s.url)) return { ok: false, reason: "upstream" };
      upstreams.sprites[s.id] = withoutToken(s.url);
      list.push({ id: s.id, url: `${at("sprite")}/${s.id}/sprite` });
    }
    out.sprite = list;
  } else if (sprite !== undefined) return { ok: false, reason: "sprite" };

  if (typeof src.glyphs === "string") {
    if (!allowed(src.glyphs)) return { ok: false, reason: "upstream" };
    upstreams.glyphs = withoutToken(src.glyphs);
    out.glyphs = `${at("glyphs")}/{fontstack}/{range}.pbf`;
  } else if (src.glyphs !== undefined) return { ok: false, reason: "glyphs" };

  return { ok: true, style: out, upstreams };
}

const SPRITE_FILES = ["sprite.json", "sprite.png", "sprite@2x.json", "sprite@2x.png"] as const;
export type SpriteFile = (typeof SPRITE_FILES)[number];

/** One proxied request, from the path after `TILE_ROUTE`. */
export type TilePiece =
  | { kind: "style"; theme: TileTheme }
  | {
      kind: "tile";
      provider: TileProvider;
      theme: TileTheme;
      source: string;
      z: number;
      x: number;
      y: number;
    }
  | { kind: "sprite"; provider: TileProvider; theme: TileTheme; id: string; file: SpriteFile }
  | { kind: "glyphs"; provider: TileProvider; theme: TileTheme; fontstack: string; range: string };

const int = (s: string | undefined): number | null =>
  s !== undefined && /^\d{1,8}$/.test(s) ? Number(s) : null;
const isTheme = (s: string | undefined): s is TileTheme =>
  (TILE_THEMES as readonly string[]).includes(s ?? "");
const isProvider = (s: string | undefined): s is TileProvider =>
  (TILE_PROVIDERS as readonly string[]).includes(s ?? "");

/**
 * The piece a path names (after `/oversight/map/tiles`, query ignored), or null for anything malformed:
 *
 *   /style/<theme>
 *   /tile/<provider>/<theme>/<source>/<z>/<x>/<y>       z at most 24, x and y inside the zoom's grid
 *   /sprite/<provider>/<theme>/<id>/<sprite file>
 *   /glyphs/<provider>/<theme>/<font stack>/<from>-<to>.pbf
 */
export function parseTilePath(rest: string): TilePiece | null {
  const parts = rest
    .split("?")[0]!
    .split("/")
    .filter((p) => p !== "");
  let seg: string[];
  try {
    seg = parts.map((p) => decodeURIComponent(p));
  } catch {
    return null;
  }
  const [kind, a, b] = seg;
  if (kind === "style" && seg.length === 2) return isTheme(a) ? { kind: "style", theme: a } : null;
  if (!isProvider(a) || !isTheme(b)) return null;
  if (kind === "tile" && seg.length === 7) {
    const [, , , source, zs, xs, ys] = seg;
    const z = int(zs);
    const x = int(xs);
    const y = int(ys);
    if (!SAFE_ID.test(source!) || z === null || x === null || y === null || z > 24) return null;
    const n = 2 ** z;
    if (x >= n || y >= n) return null;
    return { kind: "tile", provider: a, theme: b, source: source!, z, x, y };
  }
  if (kind === "sprite" && seg.length === 5) {
    const [, , , id, file] = seg;
    if (!SAFE_ID.test(id!) || !(SPRITE_FILES as readonly string[]).includes(file!)) return null;
    return { kind: "sprite", provider: a, theme: b, id: id!, file: file as SpriteFile };
  }
  if (kind === "glyphs" && seg.length === 5) {
    const [, , , fontstack, file] = seg;
    const m = /^(\d{1,5}-\d{1,5})\.pbf$/.exec(file!);
    if (!m || !/^[A-Za-z0-9 ,_-]{1,200}$/.test(fontstack!)) return null;
    return { kind: "glyphs", provider: a, theme: b, fontstack: fontstack!, range: m[1]! };
  }
  return null;
}

/** The token-free upstream address of a piece, or null when the style names no such source, sprite or glyphs. */
export function upstreamOf(
  piece: Exclude<TilePiece, { kind: "style" }>,
  up: TileUpstreams,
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

/** The cache key of a piece: provider, theme and coordinates, never an authority or a person. */
export function tileCacheKey(piece: Exclude<TilePiece, { kind: "style" }>): string {
  const head = `${piece.provider}/${piece.theme}`;
  switch (piece.kind) {
    case "tile":
      return `${head}/tile/${piece.source}/${piece.z}/${piece.x}/${piece.y}`;
    case "sprite":
      return `${head}/sprite/${piece.id}/${piece.file}`;
    case "glyphs":
      return `${head}/glyphs/${piece.fontstack}/${piece.range}`;
  }
}

/**
 * How long an upstream answer may be kept, in ms: no longer than its Cache-Control (`s-maxage`, else
 * `max-age`) or its Expires; 0 for `no-store`, `no-cache`, `private`, no lifetime, or anything
 * unreadable. Capped at `TILE_CACHE_MAX_MS`.
 */
export function tileCacheTtlMs(
  headers: { cacheControl?: string | null; expires?: string | null; date?: string | null },
  now: number,
): number {
  const directives = new Map<string, string | true>();
  for (const part of (headers.cacheControl ?? "").toLowerCase().split(",")) {
    const [k, v] = part.trim().split("=");
    if (k) directives.set(k.trim(), v === undefined ? true : v.trim().replace(/^"|"$/g, ""));
  }
  if (directives.has("no-store") || directives.has("no-cache") || directives.has("private"))
    return 0;
  const age = directives.get("s-maxage") ?? directives.get("max-age");
  if (age !== undefined) {
    if (typeof age !== "string" || !/^\d{1,10}$/.test(age)) return 0;
    return Math.min(Number(age) * 1000, TILE_CACHE_MAX_MS);
  }
  if (headers.expires) {
    const exp = Date.parse(headers.expires);
    if (Number.isNaN(exp)) return 0;
    const base = headers.date ? Date.parse(headers.date) : Number.NaN;
    const ttl = exp - (Number.isNaN(base) ? now : base);
    return ttl > 0 ? Math.min(ttl, TILE_CACHE_MAX_MS) : 0;
  }
  return 0;
}

/**
 * The base the rewritten style points at: the authority host's own origin (read from the page's
 * Referer, https or http localhost) and its same-origin `/api`; the bare same-origin path when the
 * Referer says nothing usable. The style carries no token, so a wrong base only breaks that caller's map.
 */
export function tileBaseFor(referer: string | null | undefined): string {
  const path = `${AUTHORITY_HOST_API_PREFIX}${TILE_ROUTE}`;
  if (!referer || referer.length > 2048) return path;
  try {
    const u = new URL(referer);
    const local = u.protocol === "http:" && u.hostname === "localhost";
    if (u.protocol !== "https:" && !local) return path;
    if (u.username || u.password) return path;
    return `${u.origin}${path}`;
  } catch {
    return path;
  }
}
