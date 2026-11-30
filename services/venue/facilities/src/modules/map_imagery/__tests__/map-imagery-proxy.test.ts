import { describe, expect, it } from "vitest";

import { IMAGERY_PROXY_MAX_PER_MINUTE } from "../../venues/functions/map-imagery-core.function";
import {
  ImageryCache,
  type ImageryProxyDeps,
  type UpstreamAnswer,
  serveImagery,
} from "../functions/map-imagery-proxy.function";

/*
 * The custom-domain imagery proxy (ACA-1914) with every outside piece faked: Esri answers from a table, tenancy from a map,
 * the counter from memory. No key or token may reach any body or header that goes back.
 */

const KEY = "AAPK-test-key-000";
const HOST = "club.example.com";
const TENANT = "ten_a";

const STYLE = {
  version: 8,
  sprite: "https://cdn.arcgis.com/items/abc/sprites/sprite?token=" + KEY,
  glyphs: "https://basemaps-api.arcgis.com/fonts/{fontstack}/{range}.pbf?token=" + KEY,
  sources: {
    esri: {
      type: "raster",
      tiles: [
        "https://ibasemaps-api.arcgis.com/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=" + KEY,
      ],
      tileSize: 256,
    },
    labels: {
      type: "vector",
      url: "https://basemaps-api.arcgis.com/Labels/VectorTileServer?token=" + KEY,
    },
  },
  layers: [{ id: "imagery", type: "raster", source: "esri" }],
};

const answer = (
  body: string | Buffer,
  contentType: string,
  cacheControl: string | null = "max-age=600",
): UpstreamAnswer => ({
  status: 200,
  contentType,
  body: Buffer.isBuffer(body) ? body : Buffer.from(body),
  cacheControl,
  expires: null,
  date: null,
});

function harness(
  over: Partial<ImageryProxyDeps> & {
    upstream?: Record<string, UpstreamAnswer>;
    limit?: number;
  } = {},
) {
  const fetched: { url: string; referer: string }[] = [];
  let now = Date.parse("2026-11-27T12:00:00Z");
  let hits = 0;
  const upstream: Record<string, UpstreamAnswer> = {
    "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/arcgis/imagery":
      answer(JSON.stringify(STYLE), "application/json"),
    "https://basemaps-api.arcgis.com/Labels/VectorTileServer": answer(
      JSON.stringify({ tiles: ["tile/{z}/{y}/{x}.pbf"] }),
      "application/json",
    ),
    "https://ibasemaps-api.arcgis.com/World_Imagery/MapServer/tile/3/5/2": answer(
      Buffer.from([0x89, 0x50]),
      "image/jpeg",
    ),
    "https://cdn.arcgis.com/items/abc/sprites/sprite@2x.json": answer(
      '{"marker":{"x":0}}',
      "application/json",
    ),
    "https://basemaps-api.arcgis.com/fonts/Arial%20Regular/0-255.pbf": answer(
      Buffer.from([1, 2, 3]),
      "application/x-protobuf",
    ),
    ...over.upstream,
  };
  const deps: ImageryProxyDeps = {
    key: KEY,
    hostTenant: async (h) => (h === HOST ? TENANT : h === "other.example.com" ? "ten_b" : null),
    consume: async () => {
      hits++;
      return hits > (over.limit ?? IMAGERY_PROXY_MAX_PER_MINUTE)
        ? { allowed: false, retryAfter: 42 }
        : { allowed: true, retryAfter: 0 };
    },
    fetchUpstream: async (url, referer) => {
      fetched.push({ url, referer });
      const bare = url.replace(/[?&]token=[^&]*$/, "");
      return (
        upstream[bare] ?? {
          status: 404,
          contentType: "",
          body: Buffer.alloc(0),
          cacheControl: null,
          expires: null,
          date: null,
        }
      );
    },
    referer: "https://app.academorix.com/",
    cache: new ImageryCache(),
    now: () => now,
    ...over,
  };
  return {
    deps,
    fetched,
    advance: (ms: number) => {
      now += ms;
    },
    serve: (path: string, customHost: string | null = HOST, tenantID = TENANT) =>
      serveImagery(deps, { path, customHost, tenantID }),
  };
}

const text = (b: Buffer | string) => (typeof b === "string" ? b : b.toString("utf8"));

const expectNoToken = (out: { headers: Record<string, string>; body: Buffer | string }) => {
  const all = text(out.body) + JSON.stringify(out.headers);
  expect(all).not.toContain(KEY);
  expect(all).not.toMatch(/token=/i);
};

describe("serveImagery: the style", () => {
  it("answers the rewritten style for the active academy's own domain: proxy addresses on the custom host, no token", async () => {
    const h = harness();
    const out = await h.serve("/style");
    expect(out.status).toBe(200);
    expectNoToken(out);
    const style = JSON.parse(text(out.body)) as {
      sources: Record<string, { tiles: string[] }>;
      sprite: string;
      glyphs: string;
    };
    const base = `https://${HOST}/api/facilities/map/imagery`;
    expect(style.sources.esri!.tiles).toEqual([`${base}/tiles/esri/{z}/{x}/{y}`]);
    expect(style.sources.labels!.tiles).toEqual([`${base}/tiles/labels/{z}/{x}/{y}`]);
    expect(style.sprite).toBe(`${base}/sprite/default/sprite`);
    expect(style.glyphs).toBe(`${base}/glyphs/{fontstack}/{range}.pbf`);
    // every server fetch went to arcgis.com with the key and an Academorix Referer
    for (const f of h.fetched) {
      expect(new URL(f.url).hostname.endsWith(".arcgis.com")).toBe(true);
      expect(f.url).toContain(`token=${KEY}`);
      expect(f.referer).toBe("https://app.academorix.com/");
    }
  });

  it("answers not_found for an unverified host, another academy's domain, an Academorix host, no header and no key", async () => {
    for (const host of [
      "unverified.example.com",
      "other.example.com",
      "app.academorix.com",
      null,
    ]) {
      const h = harness();
      const out = await h.serve("/style", host);
      expect(out.status, String(host)).toBe(404);
      expect(h.fetched).toEqual([]);
    }
    const noKey = harness({ key: null });
    expect((await noKey.serve("/style")).status).toBe(404);
  });

  it("answers not_found when the caller's active academy is not the host's", async () => {
    const h = harness();
    expect((await h.serve("/style", HOST, "ten_b")).status).toBe(404);
  });

  it("refuses (502) a style whose upstream is not on arcgis.com, and never fetches it", async () => {
    const bad = {
      ...STYLE,
      sources: { esri: { type: "raster", tiles: ["https://tiles.example.com/{z}/{x}/{y}"] } },
    };
    const h = harness({
      upstream: {
        "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/arcgis/imagery":
          answer(JSON.stringify(bad), "application/json"),
      },
    });
    expect((await h.serve("/style")).status).toBe(502);
    expect((await h.serve("/tiles/esri/0/0/0")).status).toBe(502);
    expect(h.fetched.some((f) => f.url.includes("example.com"))).toBe(false);
  });

  it("refuses (502) a style that still carries a token anywhere after the rewrite", async () => {
    const leaky = { ...STYLE, metadata: { help: "https://www.arcgis.com/x?token=" + KEY } };
    const h = harness({
      upstream: {
        "https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/arcgis/imagery":
          answer(JSON.stringify(leaky), "application/json"),
      },
    });
    expect((await h.serve("/style")).status).toBe(502);
  });
});

describe("serveImagery: tiles, sprites and glyphs", () => {
  it("serves a tile, a sprite file and a glyph range with no token, only the content type passed on", async () => {
    const h = harness();
    for (const p of [
      "/tiles/esri/3/2/5",
      "/sprite/default/sprite@2x.json",
      "/glyphs/Arial%20Regular/0-255.pbf",
    ]) {
      const out = await h.serve(p);
      expect(out.status, p).toBe(200);
      expectNoToken(out);
      expect(Object.keys(out.headers).sort()).toEqual(["cache-control", "content-type"]);
    }
  });

  it("answers not_found for a source the style does not name and for a malformed path", async () => {
    const h = harness();
    expect((await h.serve("/tiles/nope/0/0/0")).status).toBe(404);
    expect((await h.serve("/tiles/esri/1/5/0")).status).toBe(404);
    expect((await h.serve("/sprite/default/evil.js")).status).toBe(404);
  });

  it("keeps a tile only as long as Esri allows, keyed by its coordinates, and fetches nothing ahead", async () => {
    const h = harness();
    await h.serve("/tiles/esri/3/2/5");
    const after1 = h.fetched.length;
    expect(h.fetched.filter((f) => f.url.includes("/tile/")).length).toBe(1);
    await h.serve("/tiles/esri/3/2/5");
    expect(h.fetched.length).toBe(after1);
    h.advance(601_000);
    await h.serve("/tiles/esri/3/2/5");
    expect(h.fetched.filter((f) => f.url.includes("World_Imagery/MapServer/tile/")).length).toBe(2);
    // never a neighbouring tile it was not asked for
    expect(
      h.fetched.every((f) => !f.url.includes("/tile/3/5/3") && !f.url.includes("/tile/4/")),
    ).toBe(true);
  });

  it("does not keep a tile Esri marks no-store", async () => {
    const h = harness({
      upstream: {
        "https://ibasemaps-api.arcgis.com/World_Imagery/MapServer/tile/3/5/2": answer(
          Buffer.from([1]),
          "image/jpeg",
          "no-store",
        ),
      },
    });
    await h.serve("/tiles/esri/3/2/5");
    await h.serve("/tiles/esri/3/2/5");
    expect(h.fetched.filter((f) => f.url.includes("World_Imagery/MapServer/tile/")).length).toBe(2);
    expect(h.deps.cache.size).toBe(0);
  });

  it("refuses (502) an upstream body that carries the key or an unexpected content type", async () => {
    const keyed = harness({
      upstream: {
        "https://cdn.arcgis.com/items/abc/sprites/sprite@2x.json": answer(
          `{"u":"${KEY}"}`,
          "application/json",
        ),
      },
    });
    expect((await keyed.serve("/sprite/default/sprite@2x.json")).status).toBe(502);
    const html = harness({
      upstream: {
        "https://ibasemaps-api.arcgis.com/World_Imagery/MapServer/tile/3/5/2": answer(
          "<html>",
          "text/html",
        ),
      },
    });
    expect((await html.serve("/tiles/esri/3/2/5")).status).toBe(502);
  });
});

describe("serveImagery: the per-academy limit", () => {
  it("answers 429 with Retry-After once the academy is over the limit, before any fetch", async () => {
    const h = harness({ limit: 2 });
    expect((await h.serve("/tiles/esri/3/2/5")).status).toBe(200);
    expect((await h.serve("/tiles/esri/3/2/5")).status).toBe(200);
    const before = h.fetched.length;
    const out = await h.serve("/tiles/esri/3/2/5");
    expect(out.status).toBe(429);
    expect(out.headers["retry-after"]).toBe("42");
    expect(h.fetched.length).toBe(before);
  });

  it("does not count a request it refuses as not_found", async () => {
    let counted = 0;
    const h = harness({
      consume: async () => {
        counted++;
        return { allowed: true, retryAfter: 0 };
      },
    });
    await h.serve("/style", "unverified.example.com");
    expect(counted).toBe(0);
  });
});

describe("ImageryCache", () => {
  it("drops the least recently used past its size", () => {
    const c = new ImageryCache(2, 1024);
    const e = (n: number) => ({ contentType: "image/png", body: Buffer.alloc(n), expiresAt: 10 });
    c.set("a", e(1));
    c.set("b", e(1));
    c.get("a", 0);
    c.set("c", e(1));
    expect(c.get("b", 0)).toBeNull();
    expect(c.get("a", 0)).not.toBeNull();
    expect(c.get("a", 10)).toBeNull();
  });
});
