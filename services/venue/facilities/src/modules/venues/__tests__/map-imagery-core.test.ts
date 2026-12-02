import { describe, expect, it } from "vitest";

import {
  ESRI_IMAGERY_STYLE,
  IMAGERY_CACHE_MAX_MS,
  cacheKeyOf,
  cacheTtlMs,
  customHostOf,
  imageryAllowedFor,
  imageryModeFor,
  imageryStyleUrl,
  inlineTileJson,
  leaksToken,
  parseImageryPath,
  proxyBaseFor,
  rewriteImageryStyle,
  upstreamAllowed,
  upstreamFor,
  withToken,
  withoutToken,
} from "../functions/map-imagery-core.function";

describe("imageryAllowedFor", () => {
  it("allows https on academorix.com and .online and their subdomains, and http on localhost", () => {
    for (const o of [
      "https://academorix.com",
      "https://app.academorix.com",
      "https://oryx.academorix.com/venue",
      "https://staging.academorix.online",
      "http://localhost:3200",
      "http://localhost",
    ])
      expect(imageryAllowedFor(o), o).toBe(true);
  });

  it("refuses every other host, a look-alike, a wrong scheme and anything that is not an address", () => {
    for (const o of [
      "https://evil.example",
      "https://academorix.com.evil.example",
      "https://notacademorix.com",
      "https://academorix.co",
      "http://app.academorix.com",
      "https://localhost:3200",
      "http://127.0.0.1:3200",
      "ftp://app.academorix.com",
      "not a url",
      "",
      null,
      undefined,
      `https://app.academorix.com/${"a".repeat(2100)}`,
    ])
      expect(imageryAllowedFor(o as never), String(o).slice(0, 40)).toBe(false);
  });
});

describe("imageryStyleUrl", () => {
  it("is the Esri imagery style with the key as the token, encoded", () => {
    const url = imageryStyleUrl("AAPK123+/=");
    expect(url).toBe(
      `https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/${ESRI_IMAGERY_STYLE}?token=AAPK123%2B%2F%3D`,
    );
  });
});

describe("customHostOf", () => {
  it("takes a plain DNS name, lower-cased, without a trailing dot", () => {
    expect(customHostOf("Club.Example.COM.")).toBe("club.example.com");
    expect(customHostOf("console.oryx-fc.ae")).toBe("console.oryx-fc.ae");
  });

  it("refuses Academorix hosts, localhost, IPs, ports, schemes, paths and junk", () => {
    for (const h of [
      "app.academorix.com",
      "academorix.online",
      "localhost",
      "127.0.0.1",
      "club.example.com:8443",
      "https://club.example.com",
      "club.example.com/x",
      "club_example.com",
      "-club.example.com",
      "",
      null,
      undefined,
      `${"a".repeat(250)}.com`,
    ])
      expect(customHostOf(h as never), String(h).slice(0, 40)).toBeNull();
  });
});

describe("imageryModeFor (the host rule)", () => {
  const base = { hostTenant: null, activeTenant: "ten_a" } as const;

  it("keeps the direct key on an Academorix host, whatever the custom-host header says", () => {
    expect(
      imageryModeFor({
        ...base,
        origin: "https://oryx.academorix.com",
        customHost: "club.example.com",
      }),
    ).toEqual({ kind: "direct" });
  });

  it("proxies only the active academy's own verified domain", () => {
    expect(
      imageryModeFor({
        origin: undefined,
        customHost: "club.example.com",
        hostTenant: "ten_a",
        activeTenant: "ten_a",
      }),
    ).toEqual({ kind: "proxy", host: "club.example.com" });
  });

  it("refuses an unverified host, another academy's domain, no session academy and no header", () => {
    expect(imageryModeFor({ ...base, origin: undefined, customHost: "club.example.com" })).toEqual({
      kind: "none",
    });
    expect(
      imageryModeFor({
        origin: undefined,
        customHost: "club.example.com",
        hostTenant: "ten_b",
        activeTenant: "ten_a",
      }),
    ).toEqual({ kind: "none" });
    expect(
      imageryModeFor({
        origin: undefined,
        customHost: "club.example.com",
        hostTenant: "ten_a",
        activeTenant: null,
      }),
    ).toEqual({ kind: "none" });
    expect(
      imageryModeFor({ ...base, origin: "https://evil.example", customHost: undefined }),
    ).toEqual({ kind: "none" });
  });
});

describe("upstreamAllowed", () => {
  it("allows https on arcgis.com and its subdomains only", () => {
    expect(upstreamAllowed("https://ibasemaps-api.arcgis.com/x/{z}/{y}/{x}")).toBe(true);
    expect(upstreamAllowed("https://arcgis.com/x")).toBe(true);
    for (const u of [
      "http://ibasemaps-api.arcgis.com/x",
      "https://arcgis.com.evil.example/x",
      "https://evilarcgis.com/x",
      "https://tiles.example.com/x",
      "https://ibasemaps-api.arcgis.com:8443/x",
      "https://user:pw@ibasemaps-api.arcgis.com/x",
      "https://169.254.169.254/latest",
      "not a url",
    ])
      expect(upstreamAllowed(u), u).toBe(false);
  });
});

describe("withoutToken / withToken", () => {
  it("drops any token (any case) and keeps the rest of the query", () => {
    expect(withoutToken("https://a.arcgis.com/t?f=pbf&token=K&x=1")).toBe(
      "https://a.arcgis.com/t?f=pbf&x=1",
    );
    expect(withoutToken("https://a.arcgis.com/t?TOKEN=K")).toBe("https://a.arcgis.com/t");
    expect(withoutToken("https://a.arcgis.com/t")).toBe("https://a.arcgis.com/t");
  });

  it("puts the key back as the only token for the server's own fetch", () => {
    expect(withToken("https://a.arcgis.com/t?token=old&f=pbf", "K+1")).toBe(
      "https://a.arcgis.com/t?f=pbf&token=K%2B1",
    );
    expect(withToken("https://a.arcgis.com/t", "K")).toBe("https://a.arcgis.com/t?token=K");
  });
});

const BASE = proxyBaseFor("club.example.com");

const esriStyle = () => ({
  version: 8,
  sprite:
    "https://cdn.arcgis.com/sharing/rest/content/items/abc/resources/sprites/sprite?token=SECRET",
  glyphs:
    "https://basemaps-api.arcgis.com/arcgis/rest/services/World_Basemap_v2/VectorTileServer/resources/fonts/{fontstack}/{range}.pbf?token=SECRET",
  sources: {
    esri: {
      type: "raster",
      tiles: [
        "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=SECRET",
      ],
      tileSize: 256,
      attribution: "Esri, Maxar",
    },
    labels: {
      type: "vector",
      tiles: [
        "https://basemaps-api.arcgis.com/arcgis/rest/services/Labels/VectorTileServer/tile/{z}/{y}/{x}.pbf?token=SECRET",
      ],
    },
    pins: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
  },
  layers: [{ id: "imagery", type: "raster", source: "esri" }],
});

describe("rewriteImageryStyle", () => {
  it("rewrites every tile source, the sprite and the glyphs to the proxy routes, with no token left", () => {
    const r = rewriteImageryStyle(esriStyle(), BASE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = r.style as ReturnType<typeof esriStyle>;
    expect(BASE).toBe("https://club.example.com/api/facilities/map/imagery");
    expect(s.sources.esri.tiles).toEqual([`${BASE}/tiles/esri/{z}/{x}/{y}`]);
    expect(s.sources.labels.tiles).toEqual([`${BASE}/tiles/labels/{z}/{x}/{y}`]);
    expect(s.sources.esri.attribution).toBe("Esri, Maxar");
    expect(s.sources.pins).toEqual(esriStyle().sources.pins);
    expect(s.sprite).toBe(`${BASE}/sprite/default/sprite`);
    expect(s.glyphs).toBe(`${BASE}/glyphs/{fontstack}/{range}.pbf`);
    expect(s.layers).toEqual(esriStyle().layers);
    const text = JSON.stringify(s);
    expect(leaksToken(text, "SECRET")).toBe(false);
    expect(text).not.toContain("arcgis.com");
    // the server keeps where each piece really lives, token-free
    expect(r.upstreams.tiles.esri).toBe(
      "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    );
    expect(r.upstreams.sprites.default).toBe(
      "https://cdn.arcgis.com/sharing/rest/content/items/abc/resources/sprites/sprite",
    );
    expect(r.upstreams.glyphs).not.toContain("token");
  });

  it("rewrites a sprite array by id", () => {
    const r = rewriteImageryStyle(
      {
        ...esriStyle(),
        sprite: [{ id: "base", url: "https://cdn.arcgis.com/s/sprite?token=SECRET" }],
      },
      BASE,
    );
    expect(r.ok && r.style.sprite).toEqual([{ id: "base", url: `${BASE}/sprite/base/sprite` }]);
    expect(r.ok && r.upstreams.sprites.base).toBe("https://cdn.arcgis.com/s/sprite");
  });

  it("refuses a non-arcgis upstream anywhere: tiles, sprite or glyphs", () => {
    const tiles = esriStyle();
    tiles.sources.esri.tiles = ["https://tiles.example.com/{z}/{x}/{y}"];
    expect(rewriteImageryStyle(tiles, BASE)).toEqual({ ok: false, reason: "upstream" });
    expect(
      rewriteImageryStyle({ ...esriStyle(), sprite: "https://evil.example/sprite" }, BASE).ok,
    ).toBe(false);
    expect(
      rewriteImageryStyle(
        { ...esriStyle(), glyphs: "http://basemaps-api.arcgis.com/{fontstack}/{range}.pbf" },
        BASE,
      ).ok,
    ).toBe(false);
  });

  it("refuses a TileJSON source not inlined, a remote GeoJSON address, an unsafe source id and a non-object", () => {
    expect(
      rewriteImageryStyle(
        { ...esriStyle(), sources: { v: { type: "vector", url: "https://a.arcgis.com/tj" } } },
        BASE,
      ).ok,
    ).toBe(false);
    expect(
      rewriteImageryStyle(
        {
          ...esriStyle(),
          sources: { g: { type: "geojson", data: "https://a.arcgis.com/g.json" } },
        },
        BASE,
      ).ok,
    ).toBe(false);
    expect(
      rewriteImageryStyle(
        {
          ...esriStyle(),
          sources: { "../x": { type: "raster", tiles: ["https://a.arcgis.com/{z}"] } },
        },
        BASE,
      ).ok,
    ).toBe(false);
    expect(rewriteImageryStyle(null, BASE).ok).toBe(false);
    expect(rewriteImageryStyle([], BASE).ok).toBe(false);
  });
});

describe("inlineTileJson", () => {
  it("resolves Esri's relative tile address against the TileJSON and drops `url`", () => {
    const out = inlineTileJson(
      {
        type: "vector",
        url: "https://basemaps-api.arcgis.com/arcgis/rest/services/L/VectorTileServer?token=SECRET",
      },
      { tiles: ["tile/{z}/{y}/{x}.pbf"], maxzoom: 15 },
      "https://basemaps-api.arcgis.com/arcgis/rest/services/L/VectorTileServer/?token=SECRET",
    );
    expect(out).toEqual({
      type: "vector",
      tiles: [
        "https://basemaps-api.arcgis.com/arcgis/rest/services/L/VectorTileServer/tile/{z}/{y}/{x}.pbf",
      ],
      maxzoom: 15,
    });
  });

  it("is null when the TileJSON names no tiles", () => {
    expect(
      inlineTileJson({ type: "vector", url: "x" }, { tiles: [] }, "https://a.arcgis.com/tj"),
    ).toBeNull();
    expect(
      inlineTileJson({ type: "vector", url: "x" }, null, "https://a.arcgis.com/tj"),
    ).toBeNull();
  });
});

describe("parseImageryPath / upstreamFor / cacheKeyOf", () => {
  const r = rewriteImageryStyle(esriStyle(), BASE);
  const up = r.ok ? r.upstreams : { tiles: {}, sprites: {}, glyphs: null };

  it("parses the four pieces", () => {
    expect(parseImageryPath("/style")).toEqual({ kind: "style" });
    expect(parseImageryPath("/tiles/esri/3/2/5")).toEqual({
      kind: "tile",
      source: "esri",
      z: 3,
      x: 2,
      y: 5,
    });
    expect(parseImageryPath("/sprite/default/sprite@2x.png")).toEqual({
      kind: "sprite",
      id: "default",
      file: "sprite@2x.png",
    });
    expect(parseImageryPath("/glyphs/Arial%20Regular,Noto%20Sans/0-255.pbf?x=1")).toEqual({
      kind: "glyphs",
      fontstack: "Arial Regular,Noto Sans",
      range: "0-255",
    });
  });

  it("refuses a tile outside the grid, a deep zoom, an unknown file, a bad range and a traversal", () => {
    for (const p of [
      "/tiles/esri/3/8/0",
      "/tiles/esri/25/0/0",
      "/tiles/esri/-1/0/0",
      "/tiles/esri/a/0/0",
      "/tiles/esri/1/0",
      "/sprite/default/other.json",
      "/glyphs/Arial/0-255.json",
      "/glyphs/..%2F..%2Fetc/0-255.pbf",
      "/tiles/..%2Fx/1/0/0",
      "/nothing",
      "",
      "/style/extra",
    ])
      expect(parseImageryPath(p), p).toBeNull();
  });

  it("fills the upstream template from the style only (the request names coordinates, never an address)", () => {
    expect(upstreamFor({ kind: "tile", source: "esri", z: 3, x: 2, y: 5 }, up)).toBe(
      "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/3/5/2",
    );
    expect(upstreamFor({ kind: "tile", source: "nope", z: 0, x: 0, y: 0 }, up)).toBeNull();
    expect(upstreamFor({ kind: "sprite", id: "default", file: "sprite@2x.json" }, up)).toBe(
      "https://cdn.arcgis.com/sharing/rest/content/items/abc/resources/sprites/sprite@2x.json",
    );
    expect(upstreamFor({ kind: "glyphs", fontstack: "Arial Regular", range: "256-511" }, up)).toBe(
      "https://basemaps-api.arcgis.com/arcgis/rest/services/World_Basemap_v2/VectorTileServer/resources/fonts/Arial%20Regular/256-511.pbf",
    );
  });

  it("keys the cache by coordinates", () => {
    expect(cacheKeyOf({ kind: "tile", source: "esri", z: 3, x: 2, y: 5 })).toBe("tile/esri/3/2/5");
    expect(cacheKeyOf({ kind: "sprite", id: "default", file: "sprite.png" })).toBe(
      "sprite/default/sprite.png",
    );
  });
});

describe("cacheTtlMs", () => {
  const now = Date.parse("2026-11-27T12:00:00Z");

  it("follows s-maxage, then max-age", () => {
    expect(cacheTtlMs({ cacheControl: "public, max-age=600" }, now)).toBe(600_000);
    expect(cacheTtlMs({ cacheControl: "max-age=600, s-maxage=60" }, now)).toBe(60_000);
  });

  it("falls back to Expires, against Date when given", () => {
    expect(cacheTtlMs({ expires: "Fri, 27 Nov 2026 12:05:00 GMT" }, now)).toBe(300_000);
    expect(
      cacheTtlMs(
        { expires: "Fri, 27 Nov 2026 12:05:00 GMT", date: "Fri, 27 Nov 2026 12:04:00 GMT" },
        now,
      ),
    ).toBe(60_000);
  });

  it("keeps nothing for no-store, no-cache, private, a past or unreadable lifetime, or none", () => {
    for (const h of [
      { cacheControl: "no-store" },
      { cacheControl: "no-cache, max-age=600" },
      { cacheControl: "private, max-age=600" },
      { cacheControl: "max-age=abc" },
      { expires: "Thu, 26 Nov 2026 12:00:00 GMT" },
      { expires: "0" },
      {},
    ])
      expect(cacheTtlMs(h, now), JSON.stringify(h)).toBe(0);
  });

  it("never keeps longer than the cap", () => {
    expect(cacheTtlMs({ cacheControl: "max-age=31536000" }, now)).toBe(IMAGERY_CACHE_MAX_MS);
  });
});

describe("leaksToken", () => {
  it("catches the key and any token= in any case", () => {
    expect(leaksToken('{"a":"x?token=1"}', "K")).toBe(true);
    expect(leaksToken('{"a":"x?TOKEN=1"}', "K")).toBe(true);
    expect(leaksToken('{"a":"AAPK-key"}', "AAPK-key")).toBe(true);
    expect(leaksToken('{"a":"tiles"}', "AAPK-key")).toBe(false);
  });
});
