import {
  TILE_MAX_BYTES,
  type TileCircuit,
  inlineTileJson,
  leaksToken,
  parseTilePath,
  pickTileProvider,
  rewriteTileStyle,
  selfHostedHost,
  styleUpstream,
  tileCacheKey,
  tileCacheTtlMs,
  upstreamAllowedFor,
  upstreamOf,
  withToken,
  type SelfHostedTiles,
  type TilePiece,
  type TileProvider,
  type TileTheme,
  type TileUpstreams,
} from "./map-tiles";

/*
 * The authority map's tile proxy (ACA-890), with its outside world passed in so it is tested without
 * Encore, Esri or a cell tile server: map-tiles-api.ts wires the real ones. One call answers one proxied
 * request (style, tile, sprite or glyph range) for an official the route guard has already admitted:
 *
 *   1. the path must name a well-formed piece, else not_found;
 *   2. one hit on the authority's per-minute counter, else 429 with Retry-After;
 *   3. a style load picks the provider (`pickTileProvider`: Esri, else the cell's own tiles) and answers
 *      that provider's style rewritten to this service's routes; a tile, sprite or glyph request names its
 *      provider in the path and is served only while that provider is still usable;
 *   4. the upstream address comes only from the provider's own style (never from the request) and must be
 *      on that provider's allow-list;
 *   5. a cached copy is served while its upstream lifetime lasts; otherwise one fetch (Esri's token added
 *      here), kept only as long as the upstream's Cache-Control / Expires allow.
 *
 * What goes back carries no key and no `token=`, and no upstream header except the content type. Nothing
 * of the official is sent upstream: no cookie, no address, no Referer of theirs.
 */

export interface TileUpstreamAnswer {
  status: number;
  contentType: string;
  body: Buffer;
  cacheControl: string | null;
  expires: string | null;
  date: string | null;
}

export interface TileProxyDeps {
  /** The Esri key, or null when unset. */
  esriKey: string | null;
  /** The cell's own tile server per theme ("" while it is not stood up). */
  selfHosted: SelfHostedTiles;
  /** One hit on the authority's counter. */
  consume(authorityID: string): Promise<{ allowed: boolean; retryAfter: number }>;
  /** One GET of an allow-listed address; no redirect is followed, no cookie is sent. */
  fetchUpstream(url: string): Promise<TileUpstreamAnswer>;
  cache: TileCache;
  circuit: TileCircuit;
  now(): number;
}

export interface TileProxyAnswer {
  status: number;
  headers: Record<string, string>;
  body: Buffer | string;
}

const json = (status: number, code: string, message: string): TileProxyAnswer => ({
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify({ code, message }),
});

const NOT_FOUND = json(404, "not_found", "not found");
const UNAVAILABLE = json(503, "unavailable", "the map tiles are not available right now");

/** The content types the proxy passes on; anything else is refused. */
const PASSABLE = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/json",
  "application/x-protobuf",
  "application/vnd.mapbox-vector-tile",
  "application/octet-stream",
];

const passableType = (ct: string): string | null => {
  const base = ct.split(";")[0]!.trim().toLowerCase();
  return PASSABLE.includes(base) ? base : null;
};

const cacheHeader = (ttlMs: number): string =>
  ttlMs > 0 ? `private, max-age=${Math.floor(ttlMs / 1000)}` : "private, no-store";

interface CachedEntry {
  contentType: string;
  body: Buffer;
  expiresAt: number;
}

interface ResolvedStyle {
  /** The rewritten style with its routes under `PLACEHOLDER_BASE`. */
  text: string;
  upstreams: TileUpstreams;
  expiresAt: number;
}

/**
 * The proxy's in-process cache: pieces keyed by provider, theme and coordinates (`tileCacheKey`), styles by
 * provider and theme; each entry dropped at its upstream lifetime, the least recently used first past
 * `maxEntries` or `maxBytes`. Shared by every authority: a tile is the same picture for all.
 */
export class TileCache {
  private readonly entries = new Map<string, CachedEntry>();
  private readonly styles = new Map<string, ResolvedStyle>();
  private bytes = 0;
  constructor(
    private readonly maxEntries = 4000,
    private readonly maxBytes = 96 * 1024 * 1024,
  ) {}

  get(key: string, now: number): CachedEntry | null {
    const e = this.entries.get(key);
    if (!e) return null;
    if (e.expiresAt <= now) {
      this.drop(key);
      return null;
    }
    this.entries.delete(key);
    this.entries.set(key, e);
    return e;
  }

  set(key: string, entry: CachedEntry): void {
    if (entry.body.length > this.maxBytes) return;
    this.drop(key);
    this.entries.set(key, entry);
    this.bytes += entry.body.length;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.drop(oldest);
    }
  }

  style(key: string, now: number): ResolvedStyle | null {
    const s = this.styles.get(key);
    if (!s) return null;
    if (s.expiresAt <= now) {
      this.styles.delete(key);
      return null;
    }
    return s;
  }

  keepStyle(key: string, s: ResolvedStyle): void {
    this.styles.set(key, s);
  }

  get size(): number {
    return this.entries.size;
  }

  private drop(key: string): void {
    const e = this.entries.get(key);
    if (!e) return;
    this.bytes -= e.body.length;
    this.entries.delete(key);
  }
}

/** Where the cached style's routes start; swapped for the caller's own base on the way out. */
const PLACEHOLDER_BASE = "https://oversight-tiles.invalid/base";

/** Whether `provider` may serve now: Esri needs its key; the cell's tiles need both styles configured. */
function usable(deps: TileProxyDeps, provider: TileProvider, theme: TileTheme): boolean {
  if (provider === "esri") return !!deps.esriKey;
  return !!selfHostedHost(deps.selfHosted[theme]);
}

const selfHostOf = (deps: TileProxyDeps, provider: TileProvider, theme: TileTheme) =>
  provider === "self_hosted" ? selfHostedHost(deps.selfHosted[theme]) : null;

async function fetchAllowed(
  deps: TileProxyDeps,
  provider: TileProvider,
  theme: TileTheme,
  url: string,
): Promise<TileUpstreamAnswer | null> {
  if (!upstreamAllowedFor(provider, url, selfHostOf(deps, provider, theme))) return null;
  const target = provider === "esri" && deps.esriKey ? withToken(url, deps.esriKey) : url;
  let res: TileUpstreamAnswer;
  try {
    res = await deps.fetchUpstream(target);
  } catch {
    if (provider === "esri") deps.circuit.failed(deps.now());
    return null;
  }
  if (res.status !== 200 || res.body.length > TILE_MAX_BYTES) {
    if (provider === "esri" && res.status >= 500) deps.circuit.failed(deps.now());
    return null;
  }
  if (provider === "esri") deps.circuit.succeeded();
  return res;
}

/** The provider's style, its TileJSON sources inlined, rewritten to the placeholder base; kept no longer than allowed. */
async function resolveStyle(
  deps: TileProxyDeps,
  provider: TileProvider,
  theme: TileTheme,
): Promise<ResolvedStyle | null> {
  const now = deps.now();
  const cacheKey = `${provider}/${theme}`;
  const kept = deps.cache.style(cacheKey, now);
  if (kept) return kept;
  const upstream = styleUpstream(provider, theme, deps.selfHosted);
  if (!upstream) return null;
  const res = await fetchAllowed(deps, provider, theme, upstream);
  if (!res) return null;
  let style: Record<string, unknown>;
  try {
    style = JSON.parse(res.body.toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
  let ttl = tileCacheTtlMs(res, now);
  const sources = (style.sources ?? {}) as Record<string, Record<string, unknown>>;
  const inlined: Record<string, Record<string, unknown>> = {};
  for (const [id, source] of Object.entries(sources)) {
    if (source && typeof source === "object" && typeof source.url === "string") {
      const tj = await fetchAllowed(deps, provider, theme, source.url);
      if (!tj) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(tj.body.toString("utf8"));
      } catch {
        return null;
      }
      const next = inlineTileJson(source, parsed, source.url);
      if (!next) return null;
      inlined[id] = next;
      ttl = Math.min(ttl, tileCacheTtlMs(tj, now));
    } else inlined[id] = source;
  }
  const rewritten = rewriteTileStyle(
    { ...style, sources: inlined },
    { base: PLACEHOLDER_BASE, provider, theme, selfHost: selfHostOf(deps, provider, theme) },
  );
  if (!rewritten.ok) return null;
  const text = JSON.stringify(rewritten.style);
  if (leaksToken(text, deps.esriKey)) return null;
  const resolved = { text, upstreams: rewritten.upstreams, expiresAt: now + ttl };
  if (ttl > 0) deps.cache.keepStyle(cacheKey, resolved);
  return resolved;
}

/**
 * Answer one proxied request. `path` is what follows `/oversight/map/tiles`; `base` is where the
 * rewritten style's routes point (`tileBaseFor`); `authorityID` is the admitted official's authority.
 */
export async function serveTiles(
  deps: TileProxyDeps,
  req: { path: string; base: string; authorityID: string },
): Promise<TileProxyAnswer> {
  const piece: TilePiece | null = parseTilePath(req.path);
  if (!piece) return NOT_FOUND;

  const limit = await deps.consume(req.authorityID);
  if (!limit.allowed)
    return {
      status: 429,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        "retry-after": String(Math.max(1, Math.ceil(limit.retryAfter))),
      },
      body: JSON.stringify({
        code: "resource_exhausted",
        message: "too many attempts; try again later",
      }),
    };

  if (piece.kind === "style") {
    const first = pickTileProvider({
      esriKey: !!deps.esriKey,
      esriOpen: deps.circuit.isOpen(deps.now()),
      selfHosted: deps.selfHosted,
    });
    if (!first) return UNAVAILABLE;
    let provider: TileProvider = first;
    let style = await resolveStyle(deps, provider, piece.theme).catch(() => null);
    // Esri failed on this very load: fall to the cell's own tiles when they are there.
    if (!style && provider === "esri" && usable(deps, "self_hosted", piece.theme)) {
      provider = "self_hosted";
      style = await resolveStyle(deps, provider, piece.theme).catch(() => null);
    }
    if (!style) return UNAVAILABLE;
    return {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": cacheHeader(Math.max(0, style.expiresAt - deps.now())),
        "x-tile-provider": provider,
      },
      body: style.text.split(PLACEHOLDER_BASE).join(req.base),
    };
  }

  if (!usable(deps, piece.provider, piece.theme)) return NOT_FOUND;
  const style = await resolveStyle(deps, piece.provider, piece.theme).catch(() => null);
  if (!style) return UNAVAILABLE;
  const upstream = upstreamOf(piece, style.upstreams);
  const selfHost = selfHostOf(deps, piece.provider, piece.theme);
  if (!upstream || !upstreamAllowedFor(piece.provider, upstream, selfHost)) return NOT_FOUND;

  const key = tileCacheKey(piece);
  const now = deps.now();
  const hit = deps.cache.get(key, now);
  if (hit)
    return {
      status: 200,
      headers: {
        "content-type": hit.contentType,
        "cache-control": cacheHeader(hit.expiresAt - now),
      },
      body: hit.body,
    };

  const target =
    piece.provider === "esri" && deps.esriKey ? withToken(upstream, deps.esriKey) : upstream;
  let res: TileUpstreamAnswer;
  try {
    res = await deps.fetchUpstream(target);
  } catch {
    if (piece.provider === "esri") deps.circuit.failed(now);
    return UNAVAILABLE;
  }
  if (res.status === 404) return NOT_FOUND;
  if (res.status !== 200 || res.body.length > TILE_MAX_BYTES) {
    if (piece.provider === "esri" && res.status >= 500) deps.circuit.failed(now);
    return UNAVAILABLE;
  }
  if (piece.provider === "esri") deps.circuit.succeeded();
  const contentType = passableType(res.contentType);
  if (!contentType) return UNAVAILABLE;
  if (deps.esriKey && res.body.includes(deps.esriKey)) return UNAVAILABLE;
  if (contentType === "application/json" && leaksToken(res.body.toString("utf8"), deps.esriKey))
    return UNAVAILABLE;
  const ttl = tileCacheTtlMs(res, now);
  if (ttl > 0) deps.cache.set(key, { contentType, body: res.body, expiresAt: now + ttl });
  return {
    status: 200,
    headers: { "content-type": contentType, "cache-control": cacheHeader(ttl) },
    body: res.body,
  };
}
