import {
  type ImageryPiece,
  type ImageryUpstreams,
  IMAGERY_MAX_BYTES,
  IMAGERY_STYLE_UPSTREAM,
  cacheKeyOf,
  cacheTtlMs,
  customHostOf,
  imageryModeFor,
  inlineTileJson,
  leaksToken,
  parseImageryPath,
  proxyBaseFor,
  rewriteImageryStyle,
  upstreamAllowed,
  upstreamFor,
  withToken,
} from "../../venues/functions/map-imagery-core.function";

/*
 * The custom-domain imagery proxy (ACA-1914), with its outside world passed in so it is tested without Encore, Esri or tenancy:
 * `map-imagery.ts` wires the real ones. One call answers one proxied request (style, tile, sprite or glyph range):
 *
 *   1. the path must name a well-formed piece, and the key must be set — else not_found;
 *   2. the custom host must be a verified console domain of the caller's ACTIVE academy — else not_found (no existence leak:
 *      an unverified host and another academy's domain answer the same);
 *   3. one hit on the academy's per-minute counter — over it, 429 with Retry-After;
 *   4. the upstream address comes only from Esri's own style (never from the request) and must be on arcgis.com — else refused;
 *   5. a cached copy is served while its upstream lifetime lasts; otherwise one fetch (token added here, Referer on an Academorix
 *      host), kept only as long as Esri's Cache-Control / Expires allow. Nothing is fetched ahead of a request.
 *
 * What goes back carries no key and no `token=`: the style is rewritten to the proxy routes and checked, other bodies are checked
 * for the key, and no upstream header is passed on except the content type.
 */

export interface UpstreamAnswer {
  status: number;
  contentType: string;
  body: Buffer;
  cacheControl: string | null;
  expires: string | null;
  date: string | null;
}

export interface ImageryProxyDeps {
  /** The Esri key, or null when unset. */
  key: string | null;
  /** The academy a host is a verified console domain of, or null (a lookup failure is null too). */
  hostTenant(host: string): Promise<string | null>;
  /** One hit on the academy's counter. */
  consume(tenantID: string): Promise<{ allowed: boolean; retryAfter: number }>;
  /** One GET of an allow-listed address, with this Referer; no redirect is followed. */
  fetchUpstream(url: string, referer: string): Promise<UpstreamAnswer>;
  /** The Referer the key is restricted to (a page on an Academorix host). */
  referer: string;
  cache: ImageryCache;
  now(): number;
}

export interface ProxyAnswer {
  status: number;
  headers: Record<string, string>;
  body: Buffer | string;
}

/** Where the cached style's proxy addresses start; swapped for the caller's own proxy base on the way out. */
const PLACEHOLDER_BASE = "https://imagery-proxy.invalid/base";

const NOT_FOUND: ProxyAnswer = {
  status: 404,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify({ code: "not_found", message: "not found" }),
};

const BAD_GATEWAY: ProxyAnswer = {
  status: 502,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify({ code: "unavailable", message: "the imagery is not available right now" }),
};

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

/**
 * The proxy's in-process cache: keyed by coordinates (`cacheKeyOf`), each entry dropped at the upstream lifetime, the least
 * recently used dropped first past `maxEntries` or `maxBytes`. Shared by every academy: a tile is the same picture for all.
 */
export class ImageryCache {
  private readonly entries = new Map<string, CachedEntry>();
  private bytes = 0;
  constructor(
    private readonly maxEntries = 4000,
    private readonly maxBytes = 96 * 1024 * 1024,
  ) {}

  get(key: string, now: number): CachedEntry | null {
    const e = this.entries.get(key);
    if (!e) return null;
    if (e.expiresAt <= now) {
      this.delete(key);
      return null;
    }
    // most recently used last
    this.entries.delete(key);
    this.entries.set(key, e);
    return e;
  }

  set(key: string, entry: CachedEntry): void {
    if (entry.body.length > this.maxBytes) return;
    this.delete(key);
    this.entries.set(key, entry);
    this.bytes += entry.body.length;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  private delete(key: string): void {
    const e = this.entries.get(key);
    if (!e) return;
    this.bytes -= e.body.length;
    this.entries.delete(key);
  }
}

/** The style with proxy addresses under the placeholder, plus where each piece really lives; or null when Esri's is unusable. */
interface ResolvedStyle {
  text: string;
  upstreams: ImageryUpstreams;
  expiresAt: number;
}

const styleCache = new WeakMap<ImageryCache, ResolvedStyle>();

async function fetchAllowed(deps: ImageryProxyDeps, url: string): Promise<UpstreamAnswer | null> {
  if (!upstreamAllowed(url) || !deps.key) return null;
  const res = await deps.fetchUpstream(withToken(url, deps.key), deps.referer);
  if (res.status !== 200 || res.body.length > IMAGERY_MAX_BYTES) return null;
  return res;
}

/** Esri's style, its TileJSON sources inlined and rewritten to the placeholder base; kept no longer than Esri allows. */
async function resolveStyle(deps: ImageryProxyDeps): Promise<ResolvedStyle | null> {
  const now = deps.now();
  const kept = styleCache.get(deps.cache);
  if (kept && kept.expiresAt > now) return kept;
  const res = await fetchAllowed(deps, IMAGERY_STYLE_UPSTREAM);
  if (!res) return null;
  let style: Record<string, unknown>;
  try {
    style = JSON.parse(res.body.toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
  let ttl = cacheTtlMs(res, now);
  const sources = (style.sources ?? {}) as Record<string, Record<string, unknown>>;
  const inlined: Record<string, Record<string, unknown>> = {};
  for (const [id, source] of Object.entries(sources)) {
    if (source && typeof source === "object" && typeof source.url === "string") {
      const tj = await fetchAllowed(deps, source.url);
      if (!tj) return null;
      let json: unknown;
      try {
        json = JSON.parse(tj.body.toString("utf8"));
      } catch {
        return null;
      }
      const next = inlineTileJson(source, json, source.url);
      if (!next) return null;
      inlined[id] = next;
      ttl = Math.min(ttl, cacheTtlMs(tj, now));
    } else inlined[id] = source;
  }
  const rewritten = rewriteImageryStyle({ ...style, sources: inlined }, PLACEHOLDER_BASE);
  if (!rewritten.ok) return null;
  const text = JSON.stringify(rewritten.style);
  if (leaksToken(text, deps.key ?? "")) return null;
  const resolved = { text, upstreams: rewritten.upstreams, expiresAt: now + ttl };
  if (ttl > 0) styleCache.set(deps.cache, resolved);
  return resolved;
}

/**
 * Answer one proxied request. `path` is what follows `/facilities/map/imagery`; `customHost` is the Worker's header; `tenantID`
 * is the caller's active academy (the permission check has already run).
 */
export async function serveImagery(
  deps: ImageryProxyDeps,
  req: { path: string; customHost: string | null | undefined; tenantID: string },
): Promise<ProxyAnswer> {
  const piece: ImageryPiece | null = parseImageryPath(req.path);
  if (!piece || !deps.key) return NOT_FOUND;
  const host = customHostOf(req.customHost);
  const hostTenant = host ? await deps.hostTenant(host).catch(() => null) : null;
  const mode = imageryModeFor({
    origin: null,
    customHost: host,
    hostTenant,
    activeTenant: req.tenantID,
  });
  if (mode.kind !== "proxy") return NOT_FOUND;

  const limit = await deps.consume(req.tenantID);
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

  let style: ResolvedStyle | null;
  try {
    style = await resolveStyle(deps);
  } catch {
    return BAD_GATEWAY;
  }
  if (!style) return BAD_GATEWAY;

  if (piece.kind === "style") {
    const body = style.text.split(PLACEHOLDER_BASE).join(proxyBaseFor(mode.host));
    return {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": cacheHeader(Math.max(0, style.expiresAt - deps.now())),
      },
      body,
    };
  }

  const upstream = upstreamFor(piece, style.upstreams);
  if (!upstream) return NOT_FOUND;
  if (!upstreamAllowed(upstream)) return NOT_FOUND;

  const key = cacheKeyOf(piece);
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

  let res: UpstreamAnswer;
  try {
    res = await deps.fetchUpstream(withToken(upstream, deps.key), deps.referer);
  } catch {
    return BAD_GATEWAY;
  }
  if (res.status === 404) return NOT_FOUND;
  if (res.status !== 200 || res.body.length > IMAGERY_MAX_BYTES) return BAD_GATEWAY;
  const contentType = passableType(res.contentType);
  if (!contentType) return BAD_GATEWAY;
  if (res.body.includes(deps.key)) return BAD_GATEWAY;
  if (contentType === "application/json" && leaksToken(res.body.toString("utf8"), deps.key))
    return BAD_GATEWAY;
  const ttl = cacheTtlMs(res, now);
  if (ttl > 0) deps.cache.set(key, { contentType, body: res.body, expiresAt: now + ttl });
  return {
    status: 200,
    headers: { "content-type": contentType, "cache-control": cacheHeader(ttl) },
    body: res.body,
  };
}
