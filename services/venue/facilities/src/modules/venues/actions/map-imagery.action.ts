import type { IncomingMessage, ServerResponse } from "node:http";

import { APIError, api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { guard } from "#lib/errors";
import { consume, type RateLimitRule } from "#lib/rate-limit";
import { readAppSecret } from "#lib/secrets";
import {
  CUSTOM_HOST_HEADER,
  ESRI_ATTRIBUTION,
  IMAGERY_MAX_BYTES,
  IMAGERY_PROXY_MAX_PER_MINUTE,
  IMAGERY_PROXY_PATH,
  customHostOf,
  imageryAllowedFor,
  imageryModeFor,
  imageryStyleUrl,
  proxyBaseFor,
} from "../functions/map-imagery-core.function";
import { imageryLimits } from "../../map_imagery/services/map-imagery-limit.service";
import {
  ImageryCache,
  type ImageryProxyDeps,
  type UpstreamAnswer,
  serveImagery,
} from "../../map_imagery/functions/map-imagery-proxy.function";
import { esriApiKey } from "../../../infra/secrets";
import { gate } from "../../facilities/functions/gate.function";

/*
 * Satellite imagery for the venue maps (owner item E2): see `map-imagery-core.ts` for the rules. The Esri API key is the Encore
 * secret `EsriApiKey` (Infisical `/services/backend`, synced by `packages/academorix/cli/src/core/scripts/secrets/sync-to-encore.sh`); its value is read only
 * through `readAppSecret` and is never logged, audited or put in an error.
 *
 *   - On an Academorix host (Origin / Referer https `*.academorix.com` / `.online`, or http localhost) a signed-in person with
 *     `facilities.view` gets the style address with the key, exactly as before.
 *   - On the academy's own custom domain (ACA-1914) the key never leaves the server: `venueImagery` answers the same-origin
 *     address of `GET /facilities/map/imagery/style`, and the style, tiles, sprites and glyphs all come through this service's
 *     proxy routes (`map-imagery-proxy.ts`), with no token. The host is the one the custom-host Worker vouches for
 *     (`X-Academorix-Custom-Host`); it counts only when tenancy maps it to the caller's active academy.
 *   - Anything else (key unset, another host, another academy's domain, no header): `available: false` and the proxies answer
 *     not_found, so the map simply keeps its own base style.
 *
 * The answer is never cached by the client (`gcTime: 0`).
 */

export interface VenueImageryWire {
  available: boolean;
  /** "esri" while it is the only provider. */
  provider: "esri";
  /**
   * The MapLibre style address to load, only when `available`: on an Academorix host Esri's own (key included); on the academy's
   * custom domain this service's same-origin proxy style (no key, no token).
   */
  styleUrl?: string;
  /** The wording the map must show on the imagery (the provider's attribution requirement). */
  attribution?: string;
}

/** The academy a custom host is a verified console domain of, or null (a lookup failure is null too: no imagery, never an error). */
const hostTenantOf = async (host: string): Promise<string | null> =>
  (await tenancy.customHostTenant({ host }).catch(() => ({ tenantId: null }))).tenantId;

export const venueImagery = api(
  { expose: true, auth: true, method: "GET", path: "/facilities/map/imagery", sensitive: true },
  async (req: {
    origin?: Header<"Origin">;
    referer?: Header<"Referer">;
    customHost?: Header<"X-Academorix-Custom-Host">;
  }): Promise<VenueImageryWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      // any grant anywhere that lets the person see facilities (a null scope is "no scope filter")
      requirePermission(a, "facilities.view", null);
      const key = readAppSecret(esriApiKey);
      if (!key) return { available: false, provider: "esri" };
      const origin = req.origin ?? req.referer;
      const host = imageryAllowedFor(origin) ? null : customHostOf(req.customHost);
      const mode = imageryModeFor({
        origin,
        customHost: host,
        hostTenant: host ? await hostTenantOf(host) : null,
        activeTenant: a.tenantID,
      });
      if (mode.kind === "direct")
        return {
          available: true,
          provider: "esri",
          styleUrl: imageryStyleUrl(key),
          attribution: ESRI_ATTRIBUTION,
        };
      if (mode.kind === "proxy")
        return {
          available: true,
          provider: "esri",
          styleUrl: `${proxyBaseFor(mode.host)}/style`,
          attribution: ESRI_ATTRIBUTION,
        };
      return { available: false, provider: "esri" };
    }),
);

/** The per-academy proxy allowance (`IMAGERY_PROXY_MAX_PER_MINUTE`), counted in the shared cache; fails open if it is down. */
const PROXY_RULE: RateLimitRule = {
  bucket: "imagery-academy",
  max: IMAGERY_PROXY_MAX_PER_MINUTE,
  windowMs: 60_000,
};

const proxyCache = new ImageryCache();

/** The Referer Esri checks the key against: this environment's console when it is an Academorix host, else the production one. */
function keyReferer(): string {
  const page = envConfig().consoleUrl;
  return imageryAllowedFor(page) ? `${page.replace(/\/+$/, "")}/` : "https://app.academorix.com/";
}

/** One GET to Esri: allow-listed by the caller, no redirect followed, a timeout and a body cap, no cookie. */
async function fetchUpstream(url: string, referer: string): Promise<UpstreamAnswer> {
  const res = await fetch(url, {
    method: "GET",
    redirect: "manual",
    headers: { referer, "user-agent": "academorix-imagery-proxy/1" },
    signal: AbortSignal.timeout(10_000),
  });
  const length = Number(res.headers.get("content-length") ?? "0");
  if (length > IMAGERY_MAX_BYTES) {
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
  const body = Buffer.from(await res.arrayBuffer());
  return {
    status: res.status,
    contentType: res.headers.get("content-type") ?? "",
    body,
    cacheControl: res.headers.get("cache-control"),
    expires: res.headers.get("expires"),
    date: res.headers.get("date"),
  };
}

const proxyDeps = (key: string | null): ImageryProxyDeps => ({
  key,
  hostTenant: hostTenantOf,
  consume: (tenantID) => consume(imageryLimits, PROXY_RULE, tenantID),
  fetchUpstream,
  referer: keyReferer(),
  cache: proxyCache,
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

/** One raw proxy request: the caller and permission first, then `serveImagery`; errors carry no key and no upstream detail. */
async function proxy(req: IncomingMessage, resp: ServerResponse): Promise<void> {
  let tenantID: string;
  try {
    const a = tenantCaller();
    requirePermission(a, "facilities.view", null);
    tenantID = a.tenantID;
  } catch (e) {
    if (e instanceof APIError) return writeJson(resp, STATUS[e.code] ?? 500, e.code, e.message);
    return writeJson(resp, 500, "internal", "internal error");
  }
  const url = (req.url ?? "").split("?")[0]!;
  const at = url.indexOf(IMAGERY_PROXY_PATH);
  const path = at < 0 ? "" : url.slice(at + IMAGERY_PROXY_PATH.length);
  const raw = req.headers[CUSTOM_HOST_HEADER];
  const customHost = Array.isArray(raw) ? raw[0] : raw;
  try {
    const out = await serveImagery(proxyDeps(readAppSecret(esriApiKey) ?? null), {
      path,
      customHost,
      tenantID,
    });
    resp.statusCode = out.status;
    for (const [k, v] of Object.entries(out.headers)) resp.setHeader(k, v);
    resp.setHeader("x-content-type-options", "nosniff");
    resp.end(out.body);
  } catch (e) {
    warn("facilities: imagery proxy failed", { error: e instanceof Error ? e.name : "unknown" });
    writeJson(resp, 502, "unavailable", "the imagery is not available right now");
  }
}

/** The proxied Esri imagery style for the academy's custom domain: every address rewritten to the routes below, no token. */
export const venueImageryStyle = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/map/imagery/style",
  },
  proxy,
);

/** One imagery tile through the proxy (coordinates only; the upstream address comes from Esri's style, never the request). */
export const venueImageryTile = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/map/imagery/tiles/:source/:z/:x/:y",
  },
  proxy,
);

/** The style's sprite sheet (`sprite.json`, `sprite.png`, `@2x`) through the proxy. */
export const venueImagerySprite = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/map/imagery/sprite/:id/:file",
  },
  proxy,
);

/** One glyph range (`<from>-<to>.pbf`) of a font stack through the proxy. */
export const venueImageryGlyphs = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/map/imagery/glyphs/:fontstack/:range",
  },
  proxy,
);
