import { describe, expect, it } from "vitest";

import {
  CIRCUIT_FAILURES,
  ESRI_STYLES,
  TileCircuit,
  parseTilePath,
  pickTileProvider,
  rewriteTileStyle,
  selfHostedHost,
  tileBaseFor,
  tileCacheTtlMs,
  upstreamAllowedFor,
} from "../functions/map-tiles";
import {
  TileCache,
  serveTiles,
  type TileProxyDeps,
  type TileUpstreamAnswer,
} from "../functions/map-tiles-proxy";

/* The authority map's tiles (ACA-890, CTO decision of 26 Nov): Esri through our route, the cell's tiles as fallback. */

const NONE = { light: "", dark: "" };
const CELL = {
  light: "https://tiles.cell-doha.example.test/styles/light.json",
  dark: "https://tiles.cell-doha.example.test/styles/dark.json",
};

describe("provider choice", () => {
  it("serves Esri first, the cell's tiles when Esri is off or failing, and nothing public", () => {
    expect(pickTileProvider({ esriKey: true, esriOpen: false, selfHosted: CELL })).toBe("esri");
    expect(pickTileProvider({ esriKey: true, esriOpen: true, selfHosted: CELL })).toBe(
      "self_hosted",
    );
    expect(pickTileProvider({ esriKey: false, esriOpen: false, selfHosted: CELL })).toBe(
      "self_hosted",
    );
    expect(pickTileProvider({ esriKey: true, esriOpen: true, selfHosted: NONE })).toBe("esri");
    expect(pickTileProvider({ esriKey: false, esriOpen: false, selfHosted: NONE })).toBeNull();
  });

  it("never takes a public provider or Esri as the self-hosted fallback", () => {
    expect(
      selfHostedHost("https://basemaps.cartocdn.com/gl/positron-gl-style/style.json"),
    ).toBeNull();
    expect(selfHostedHost("https://tile.openstreetmap.org/style.json")).toBeNull();
    expect(selfHostedHost("https://basemapstyles-api.arcgis.com/x")).toBeNull();
    expect(selfHostedHost("http://tiles.cell-doha.example.test/s.json")).toBeNull();
    expect(selfHostedHost(CELL.light)).toBe("tiles.cell-doha.example.test");
    expect(
      pickTileProvider({
        esriKey: false,
        esriOpen: false,
        selfHosted: { light: "https://basemaps.cartocdn.com/a.json", dark: CELL.dark },
      }),
    ).toBeNull();
  });

  it("opens Esri's circuit after repeated failures and closes it on a success", () => {
    const c = new TileCircuit();
    for (let i = 0; i < CIRCUIT_FAILURES - 1; i++) c.failed(1000);
    expect(c.isOpen(1000)).toBe(false);
    c.failed(1000);
    expect(c.isOpen(1001)).toBe(true);
    c.succeeded();
    expect(c.isOpen(1002)).toBe(false);
  });
});

describe("allow-list and paths", () => {
  it("lets Esri fetch arcgis.com only and the cell only its own host", () => {
    expect(upstreamAllowedFor("esri", "https://tiles.arcgis.com/a/{z}/{x}/{y}", null)).toBe(true);
    expect(upstreamAllowedFor("esri", "https://evil.test/a", null)).toBe(false);
    expect(upstreamAllowedFor("esri", "https://tiles.arcgis.com:8443/a", null)).toBe(false);
    const host = "tiles.cell-doha.example.test";
    expect(upstreamAllowedFor("self_hosted", `https://${host}/t/1/2/3.pbf`, host)).toBe(true);
    expect(upstreamAllowedFor("self_hosted", "https://other.test/t", host)).toBe(false);
  });

  it("parses each piece and refuses anything malformed", () => {
    expect(parseTilePath("/style/dark")).toEqual({ kind: "style", theme: "dark" });
    expect(parseTilePath("/tile/esri/light/base/3/4/5")).toEqual({
      kind: "tile",
      provider: "esri",
      theme: "light",
      source: "base",
      z: 3,
      x: 4,
      y: 5,
    });
    expect(parseTilePath("/tile/esri/light/base/3/8/5")).toBeNull();
    expect(parseTilePath("/tile/carto/light/base/3/4/5")).toBeNull();
    expect(parseTilePath("/style/sepia")).toBeNull();
    expect(parseTilePath("/sprite/self_hosted/dark/default/sprite@2x.png")?.kind).toBe("sprite");
    expect(parseTilePath("/sprite/esri/dark/default/evil.svg")).toBeNull();
    expect(parseTilePath("/glyphs/esri/light/Arial%20Regular/0-255.pbf")?.kind).toBe("glyphs");
  });

  it("points the style at the authority host's same-origin /api", () => {
    expect(tileBaseFor("https://oversight.authority.example.test/map")).toBe(
      "https://oversight.authority.example.test/api/oversight/map/tiles",
    );
    expect(tileBaseFor("javascript:alert(1)")).toBe("/api/oversight/map/tiles");
    expect(tileBaseFor(undefined)).toBe("/api/oversight/map/tiles");
  });

  it("keeps an answer no longer than the upstream allows", () => {
    expect(tileCacheTtlMs({ cacheControl: "max-age=60" }, 0)).toBe(60_000);
    expect(tileCacheTtlMs({ cacheControl: "no-store" }, 0)).toBe(0);
    expect(tileCacheTtlMs({ cacheControl: "max-age=999999999" }, 0)).toBe(24 * 60 * 60 * 1000);
  });

  it("rewrites every address to our routes and refuses a foreign upstream", () => {
    const style = {
      version: 8,
      sources: { base: { type: "vector", tiles: ["https://tiles.arcgis.com/v/{z}/{y}/{x}.pbf"] } },
      sprite: "https://cdn.arcgis.com/sprites/sprite",
      glyphs: "https://cdn.arcgis.com/fonts/{fontstack}/{range}.pbf",
      layers: [],
    };
    const out = rewriteTileStyle(style, {
      base: "https://h.test/api/oversight/map/tiles",
      provider: "esri",
      theme: "light",
      selfHost: null,
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const text = JSON.stringify(out.style);
    expect(text).not.toContain("arcgis.com");
    expect(text).toContain(
      "https://h.test/api/oversight/map/tiles/tile/esri/light/base/{z}/{x}/{y}",
    );
    expect(
      rewriteTileStyle(
        { ...style, sprite: "https://basemaps.cartocdn.com/sprite" },
        { base: "/b", provider: "esri", theme: "light", selfHost: null },
      ),
    ).toEqual({ ok: false, reason: "upstream" });
  });
});

describe("tile proxy", () => {
  const KEY = "esri-test-key";
  const esriStyle = JSON.stringify({
    version: 8,
    sources: { base: { type: "vector", tiles: ["https://tiles.arcgis.com/v/{z}/{y}/{x}.pbf"] } },
    layers: [],
  });
  const cellStyle = JSON.stringify({
    version: 8,
    sources: {
      base: { type: "vector", tiles: ["https://tiles.cell-doha.example.test/t/{z}/{x}/{y}.pbf"] },
    },
    layers: [],
  });
  const answer = (
    status: number,
    body: string,
    contentType = "application/json",
  ): TileUpstreamAnswer => ({
    status,
    contentType,
    body: Buffer.from(body),
    cacheControl: "max-age=300",
    expires: null,
    date: null,
  });

  function world(over: Partial<TileProxyDeps> & { esriDown?: boolean } = {}) {
    const fetched: string[] = [];
    const deps: TileProxyDeps = {
      esriKey: KEY,
      selfHosted: CELL,
      consume: async () => ({ allowed: true, retryAfter: 0 }),
      fetchUpstream: async (url) => {
        fetched.push(url);
        if (url.includes("arcgis.com")) {
          if (over.esriDown) return answer(503, "");
          return url.includes("basemapstyles")
            ? answer(200, esriStyle)
            : answer(200, "pbf", "application/x-protobuf");
        }
        if (url.includes("cell-doha"))
          return url.endsWith(".json")
            ? answer(200, cellStyle)
            : answer(200, "pbf", "application/x-protobuf");
        throw new Error(`unexpected fetch ${url}`);
      },
      cache: new TileCache(),
      circuit: new TileCircuit(),
      now: () => 1_000_000,
      ...over,
    };
    return { deps, fetched };
  }

  const req = (path: string) => ({
    path,
    base: "https://h.test/api/oversight/map/tiles",
    authorityID: "aut_1",
  });

  it("serves Esri's style rewritten, with no key in what goes back", async () => {
    const { deps, fetched } = world();
    const out = await serveTiles(deps, req("/style/light"));
    expect(out.status).toBe(200);
    expect(out.headers["x-tile-provider"]).toBe("esri");
    expect(String(out.body)).not.toContain(KEY);
    expect(String(out.body)).not.toContain("token=");
    expect(fetched[0]).toContain(`${ESRI_STYLES.light}?token=`);
  });

  it("falls to the cell's own tiles when Esri fails on the load", async () => {
    const { deps } = world({ esriDown: true });
    const out = await serveTiles(deps, req("/style/dark"));
    expect(out.status).toBe(200);
    expect(out.headers["x-tile-provider"]).toBe("self_hosted");
    expect(String(out.body)).toContain("/tile/self_hosted/dark/base/{z}/{x}/{y}");
  });

  it("answers unavailable with neither provider, and never fetches a public host", async () => {
    const { deps, fetched } = world({ esriKey: null, selfHosted: NONE });
    const out = await serveTiles(deps, req("/style/light"));
    expect(out.status).toBe(503);
    expect(fetched).toEqual([]);
  });

  it("serves a tile from the provider's own style and caches it", async () => {
    const { deps, fetched } = world();
    const first = await serveTiles(deps, req("/tile/esri/light/base/2/1/3"));
    expect(first.status).toBe(200);
    expect(first.headers["content-type"]).toBe("application/x-protobuf");
    expect(fetched.at(-1)).toContain("https://tiles.arcgis.com/v/2/3/1.pbf?token=");
    const count = fetched.length;
    await serveTiles(deps, req("/tile/esri/light/base/2/1/3"));
    expect(fetched.length).toBe(count);
  });

  it("refuses a tile of a provider that is not usable, and a source the style does not name", async () => {
    const { deps } = world({ selfHosted: NONE });
    expect((await serveTiles(deps, req("/tile/self_hosted/light/base/1/1/1"))).status).toBe(404);
    expect((await serveTiles(deps, req("/tile/esri/light/other/1/1/1"))).status).toBe(404);
  });

  it("answers 429 with Retry-After over the authority's allowance", async () => {
    const { deps } = world({ consume: async () => ({ allowed: false, retryAfter: 12.2 }) });
    const out = await serveTiles(deps, req("/style/light"));
    expect(out.status).toBe(429);
    expect(out.headers["retry-after"]).toBe("13");
  });
});
