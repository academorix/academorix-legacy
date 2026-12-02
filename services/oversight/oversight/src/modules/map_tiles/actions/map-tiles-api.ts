import type { IncomingMessage, ServerResponse } from "node:http";

import { APIError, api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { envConfig, type EnvName } from "../../../../../../platform/service-kit/env-config";
import { guard } from "../../../../../../platform/service-kit/errors";
import { consume, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { readAppSecret } from "../../../../../../platform/service-kit/secrets";
import {
  AUTHORITY_HOST_API_PREFIX,
  TILE_ATTRIBUTION,
  TILE_MAX_BYTES,
  TILE_PROXY_MAX_PER_MINUTE,
  TILE_ROUTE,
  TileCircuit,
  pickTileProvider,
  tileBaseFor,
  type SelfHostedTiles,
  type TileProvider,
} from "../functions/map-tiles";
import { tileLimits } from "../services/map-tiles-limit";
import {
  TileCache,
  serveTiles,
  type TileProxyDeps,
  type TileUpstreamAnswer,
} from "../functions/map-tiles-proxy";
import { officialFor } from "../../oversight/functions/route-guards";
import { esriApiKey } from "../../../infra/secrets";

/*
 * The authority map's tiles on the wire (row 21.12b, ACA-890; CTO decision of 26 Nov): Esri through this
 * service's own tile route, the cell's self-hosted tiles as the fallback, never a public provider. See
 * map-tiles.ts for the rules and map-tiles-proxy.ts for one request.
 *
 * The Esri key is the Encore secret `EsriApiKey` (the same ArcGIS Location Platform key the venue maps use,
 * set by a human through Infisical); it is read only through `readAppSecret` and never logged, audited, put
 * in an error or sent to a browser. The official's browser loads everything from its authority host's
 * same-origin `/api/oversight/map/tiles/...` (apps/oversight/oversight/src/worker/proxy.ts forwards `/oversight/*`).
 */

/**
 * The cell's own tile server per environment (https style documents, one per theme). "" while the cell's
 * tile server is not stood up: the fallback is then off and only Esri serves. Never a public host
 * (`selfHostedHost` refuses one).
 */
const SELF_HOSTED_TILES: Readonly<Record<EnvName, SelfHostedTiles>> = {
  local: { light: "", dark: "" },
  test: { light: "", dark: "" },
  staging: { light: "", dark: "" },
  production: { light: "", dark: "" },
};

const selfHosted = (): SelfHostedTiles => SELF_HOSTED_TILES[envConfig().name];

export interface OversightMapTilesResponse {
  /** False when neither Esri nor the cell's tiles can serve: the map draws no base layer. */
  available: boolean;
  /** Who the next style load will use; the style load itself may still fall back (its `X-Tile-Provider`). */
  provider: TileProvider | null;
  /** The same-origin style address per theme (under the authority host's `/api`), only when `available`. */
  styles: { light: string; dark: string } | null;
  /** The words the map must show for `provider`. */
  attribution: string | null;
}

/** Esri's circuit and the shared tile cache, per instance. */
const circuit = new TileCircuit();
const tileCache = new TileCache();

/** Whether the authority map has tiles, and where its two styles load from. */
export const getOversightMapTiles = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/map/tiles",
    tags: ["authority"],
  },
  async (): Promise<OversightMapTilesResponse> =>
    guard(async () => {
      officialFor("getOversightMapTiles");
      const provider = pickTileProvider({
        esriKey: !!readAppSecret(esriApiKey),
        esriOpen: circuit.isOpen(Date.now()),
        selfHosted: selfHosted(),
      });
      if (!provider) return { available: false, provider: null, styles: null, attribution: null };
      const base = `${AUTHORITY_HOST_API_PREFIX}${TILE_ROUTE}/style`;
      return {
        available: true,
        provider,
        styles: { light: `${base}/light`, dark: `${base}/dark` },
        attribution: TILE_ATTRIBUTION[provider],
      };
    }),
);

/** The per-authority allowance (`TILE_PROXY_MAX_PER_MINUTE`), counted in the shared cache. */
const TILE_RULE: RateLimitRule = {
  bucket: "oversight-tiles",
  max: TILE_PROXY_MAX_PER_MINUTE,
  windowMs: 60_000,
};

/** The Referer Esri checks the key against: a page on an Academorix host, never the official's own. */
function esriReferer(): string {
  const page = envConfig().consoleUrl.replace(/\/+$/, "");
  return /^https:\/\/([a-z0-9-]+\.)*academorix\.(com|online)$/.test(page) ||
    /^http:\/\/localhost(:\d+)?$/.test(page)
    ? `${page}/`
    : "https://app.academorix.com/";
}

/** One GET upstream: allow-listed by the caller, no redirect followed, a timeout and a body cap, no cookie. */
async function fetchUpstream(url: string): Promise<TileUpstreamAnswer> {
  const res = await fetch(url, {
    method: "GET",
    redirect: "manual",
    headers: { referer: esriReferer(), "user-agent": "academorix-oversight-tiles/1" },
    signal: AbortSignal.timeout(10_000),
  });
  const length = Number(res.headers.get("content-length") ?? "0");
  if (length > TILE_MAX_BYTES) {
    await res.body?.cancel();
    return {
      status: 413,
      contentType: "",
      body: Buffer.alloc(0),
      cacheControl: null,
      expires: null,
      date: null,
    };
  }
  return {
    status: res.status,
    contentType: res.headers.get("content-type") ?? "",
    body: Buffer.from(await res.arrayBuffer()),
    cacheControl: res.headers.get("cache-control"),
    expires: res.headers.get("expires"),
    date: res.headers.get("date"),
  };
}

const deps = (): TileProxyDeps => ({
  esriKey: readAppSecret(esriApiKey) ?? null,
  selfHosted: selfHosted(),
  consume: (authorityID) => consume(tileLimits, TILE_RULE, authorityID),
  fetchUpstream,
  cache: tileCache,
  circuit,
  now: () => Date.now(),
});

const STATUS: Record<string, number> = {
  unauthenticated: 401,
  permission_denied: 403,
  not_found: 404,
  invalid_argument: 400,
  failed_precondition: 412,
  unavailable: 503,
};

function writeJson(resp: ServerResponse, status: number, code: string, message: string): void {
  resp.statusCode = status;
  resp.setHeader("content-type", "application/json");
  resp.setHeader("cache-control", "no-store");
  resp.end(JSON.stringify({ code, message }));
}

/** One raw tile request: the route guard first (`admit`), then `serveTiles`; errors carry no key or upstream detail. */
async function proxy(
  req: IncomingMessage,
  resp: ServerResponse,
  admit: () => { authority: { authorityID: string } },
): Promise<void> {
  let authorityID: string;
  try {
    authorityID = admit().authority.authorityID;
  } catch (e) {
    if (e instanceof APIError) return writeJson(resp, STATUS[e.code] ?? 500, e.code, e.message);
    return writeJson(resp, 500, "internal", "internal error");
  }
  const url = (req.url ?? "").split("?")[0]!;
  const at = url.indexOf(TILE_ROUTE);
  const path = at < 0 ? "" : url.slice(at + TILE_ROUTE.length);
  const raw = req.headers.referer;
  try {
    const out = await serveTiles(deps(), {
      path,
      base: tileBaseFor(Array.isArray(raw) ? raw[0] : raw),
      authorityID,
    });
    resp.statusCode = out.status;
    for (const [k, v] of Object.entries(out.headers)) resp.setHeader(k, v);
    resp.setHeader("x-content-type-options", "nosniff");
    resp.end(out.body);
  } catch (e) {
    warn("oversight: tile proxy failed", {
      authority: authorityID,
      error: e instanceof Error ? e.name : "unknown",
    });
    writeJson(resp, 503, "unavailable", "the map tiles are not available right now");
  }
}

/** The map's style for a theme, every address rewritten to the routes below; no token. */
export const getOversightMapTileStyle = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/map/tiles/style/:theme",
    tags: ["authority"],
  },
  (req, resp) => proxy(req, resp, () => officialFor("getOversightMapTileStyle")),
);

/** One tile (coordinates only; the upstream address comes from the provider's style, never the request). */
export const getOversightMapTile = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/map/tiles/tile/:provider/:theme/:source/:z/:x/:y",
    tags: ["authority"],
  },
  (req, resp) => proxy(req, resp, () => officialFor("getOversightMapTile")),
);

/** The style's sprite sheet (`sprite.json`, `sprite.png`, `@2x`). */
export const getOversightMapTileSprite = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/map/tiles/sprite/:provider/:theme/:id/:file",
    tags: ["authority"],
  },
  (req, resp) => proxy(req, resp, () => officialFor("getOversightMapTileSprite")),
);

/** One glyph range (`<from>-<to>.pbf`) of a font stack. */
export const getOversightMapTileGlyphs = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/map/tiles/glyphs/:provider/:theme/:fontstack/:range",
    tags: ["authority"],
  },
  (req, resp) => proxy(req, resp, () => officialFor("getOversightMapTileGlyphs")),
);
