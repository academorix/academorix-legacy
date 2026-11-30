/**
 * Website pictures served same-origin (content contract §2): the URL builder the components use,
 * what the Worker route asks the API, whose redirect it follows, and the header rules of its
 * answer (public caching only when the API says so; nothing of the visitor or the bucket leaks).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import nextConfig from "../../next.config.mjs";
import {
  MAX_BYTES,
  capBytes,
  downloadMaxBytes,
  downloadResponseHeaders,
} from "../../src/functions/site-download.function.ts";
import {
  AUDIENCE_HEADER,
  IMAGE_MAX_BYTES,
  MISS_HEADERS,
  SITE_IMAGE_AVATAR_WIDTH,
  SITE_IMAGE_CONTENT_WIDTHS,
  SITE_IMAGE_WIDTHS,
  apiRequestHeaders,
  followableLocation,
  imageApiUrl,
  imageResponseHeaders,
  parseImageRequest,
  siteAvatarSrc,
  siteAvatarSrcSet,
  siteImageSrc,
  siteImageSrcSet,
  siteImageWidth,
} from "../../src/functions/site-image.function.ts";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const require = createRequire(import.meta.url);
const KEY = "img_Ab3dEf6hIj9kLm0n";

test("siteImageSrc: a same-origin path at the smallest width that covers the slot", () => {
  // The same lists as SITE_IMAGE_WIDTHS / SITE_IMAGE_CONTENT_WIDTHS / SITE_IMAGE_AVATAR_WIDTH in @academorix/domain.
  assert.deepEqual([...SITE_IMAGE_WIDTHS], [192, 480, 750, 960, 1600]);
  assert.deepEqual([...SITE_IMAGE_CONTENT_WIDTHS], [480, 750, 960, 1600]);
  assert.equal(SITE_IMAGE_AVATAR_WIDTH, 192);
  assert.equal(siteImageSrc(KEY, 320), `/~img/${KEY}?w=480`);
  assert.equal(siteImageSrc(KEY, 480), `/~img/${KEY}?w=480`);
  assert.equal(siteImageSrc(KEY, 720), `/~img/${KEY}?w=750`);
  assert.equal(siteImageSrc(KEY, 800), `/~img/${KEY}?w=960`);
  assert.equal(siteImageSrc(KEY, 2400), `/~img/${KEY}?w=1600`);
  assert.equal(siteImageWidth(Number.NaN), 480);
  assert.equal(
    siteImageSrcSet(KEY),
    `/~img/${KEY}?w=480 480w, /~img/${KEY}?w=750 750w, /~img/${KEY}?w=960 960w, /~img/${KEY}?w=1600 1600w`,
  );
  assert.equal(
    siteImageSrcSet(KEY, 900),
    `/~img/${KEY}?w=480 480w, /~img/${KEY}?w=750 750w, /~img/${KEY}?w=960 960w`,
  );
});

test("an avatar asks for the 192 variant, with the smallest page width for denser screens", () => {
  const stf = "stf_abcdefgh12";
  assert.equal(siteAvatarSrc(stf), `/~img/${stf}?w=192`);
  assert.equal(siteAvatarSrcSet(stf), `/~img/${stf}?w=192 192w, /~img/${stf}?w=480 480w`);
  assert.deepEqual(parseImageRequest(stf, "192"), { key: stf, w: 192 });
});

test("the route asks the API only for a well-formed key and a served width", () => {
  assert.deepEqual(parseImageRequest(KEY, "960"), { key: KEY, w: 960 });
  assert.deepEqual(parseImageRequest("stf_abcdefgh12", "480"), { key: "stf_abcdefgh12", w: 480 });
  for (const [k, w] of [
    [KEY, "800"],
    [KEY, "0960"],
    [KEY, "960px"],
    [KEY, null],
    ["img_short", "960"],
    ["../../etc/passwd", "960"],
    ["img_Ab3dEf6h%2F..", "960"],
    [undefined, "960"],
  ])
    assert.equal(parseImageRequest(k, w), null, `${k} ${w}`);
  assert.equal(
    imageApiUrl("https://api.example/", "elite.sites.academorix.com", KEY, 960),
    `https://api.example/sites/image?host=elite.sites.academorix.com&key=${KEY}&w=960`,
  );
});

test("the API gets the visitor's address only with the Worker's proof; nothing else of the visit", () => {
  assert.deepEqual(apiRequestHeaders(" 203.0.113.9 ", "proof-value"), {
    "X-Forwarded-For": "203.0.113.9",
    "X-Academorix-Edge-Proof": "proof-value",
  });
  assert.deepEqual(apiRequestHeaders("203.0.113.9", undefined), {});
  assert.deepEqual(apiRequestHeaders(null, "proof-value"), {});
  const route = code(read("src", "src", "app", "site-image", "[key]", "route.ts"));
  assert.equal(/cookie|authorization|credentials|referer|x-forwarded-host/i.test(route), false);
  // The proof never follows a redirect: the API call is manual, the bucket call carries nothing.
  assert.match(route, /redirect: "manual"/);
  const bucket = route.slice(route.indexOf("await fetch(target"));
  assert.equal(/headers:/.test(bucket.slice(0, bucket.indexOf("});"))), false);
  // "manual", not "error" (workerd refuses "error"): a 3xx from the bucket is not `ok`, so it is a miss.
  assert.match(bucket, /redirect: "manual"/);
  assert.match(bucket, /!bytes\.ok/);
});

test("only an https redirect (or the local API's own origin) is followed", () => {
  const api = "https://api.academorix.com";
  assert.ok(followableLocation("https://bucket.example/a/v/960?sig=1", api));
  for (const bad of [
    null,
    "",
    "/relative",
    "http://bucket.example/a",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://user:pass@bucket.example/a",
  ])
    assert.equal(followableLocation(bad, api), null, String(bad));
  // Local development: the dev API serves its own fixtures over http.
  assert.ok(followableLocation("http://127.0.0.1:3161/~photos/a.webp", "http://127.0.0.1:3161"));
  assert.equal(followableLocation("http://10.0.0.1/a", "http://127.0.0.1:3161"), null);
  // ... and its object store on another loopback port (Encore's bucket emulator), never anywhere else.
  assert.ok(followableLocation("http://127.0.0.1:9800/bucket/a.webp", "http://127.0.0.1:3161"));
  assert.ok(followableLocation("http://localhost:9800/bucket/a.webp", "http://127.0.0.1:3161"));
  assert.equal(followableLocation("http://10.0.0.1:9800/a", "http://127.0.0.1:3161"), null);
  assert.equal(followableLocation("http://127.0.0.1:9800/a", "http://api.example:3161"), null);
  assert.equal(followableLocation("http://127.0.0.1:9800/a", "https://api.academorix.com"), null);
});

test("the answer: public CDN caching only when the API says so; type and length only", () => {
  const pub = imageResponseHeaders("public", "image/webp", "48213");
  assert.equal(pub.get("cache-control"), "public, max-age=300");
  assert.equal(pub.get("content-type"), "image/webp");
  assert.equal(pub.get("content-length"), "48213");
  assert.equal(pub.get("x-content-type-options"), "nosniff");
  assert.equal(pub.get("set-cookie"), null);
  assert.equal(pub.get("etag"), null);
  for (const audience of [null, "", "private", "PUBLIC "])
    assert.equal(
      imageResponseHeaders(audience, "image/webp", null).get("cache-control"),
      "no-store",
      String(audience),
    );
  // Not a picture, or absurdly large: not served.
  assert.equal(imageResponseHeaders("public", "text/html", "10"), null);
  assert.equal(imageResponseHeaders("public", "image/svg+xml", "10"), null);
  assert.equal(imageResponseHeaders("public", null, "10"), null);
  assert.equal(imageResponseHeaders("public", "image/webp", String(11 * 1024 * 1024)), null);
  assert.equal(
    imageResponseHeaders("public", "image/jpeg; charset=binary", "x").get("content-length"),
    null,
  );
  assert.equal(AUDIENCE_HEADER, "x-site-image-audience");
  assert.equal(MISS_HEADERS["Cache-Control"], "no-store");
});

test("the rewrite sends /~img/<key> to the picture route, after every other rule", async () => {
  const { pathToRegexp, match, compile } = require("next/dist/compiled/path-to-regexp");
  const { beforeFiles } = await nextConfig.rewrites();
  const opts = { strict: true, sensitive: false, delimiter: "/" };
  const rewritten = (path) => {
    for (const rule of beforeFiles) {
      if (!pathToRegexp(rule.source, [], opts).test(path)) continue;
      const { params } = match(rule.source, { ...opts, decode: (x) => x })(path);
      path = compile(rule.destination, { validate: false })(params);
    }
    return path;
  };
  assert.equal(rewritten(`/~img/${KEY}`), `/site-image/${KEY}`);
  // The route's folder visited directly is an ordinary (missing) page; pages are unchanged.
  assert.equal(rewritten(`/site-image/${KEY}`), `/_/site-image/${KEY}`);
  assert.equal(rewritten("/about"), "/_/about");
  assert.equal(rewritten("/about/~img/x"), "/_/about/~img/x");
  // A download section's PDF takes the same way, by the rule after it (wave 3f).
  assert.equal(rewritten("/~dl/dl_camp2026timetable"), "/site-download/dl_camp2026timetable");
  assert.equal(beforeFiles.at(-2).destination, "/site-image/:key");
  assert.equal(beforeFiles.at(-1).destination, "/site-download/:key");
});

test("a download is capped by its declared length and while it streams, never buffered whole", async () => {
  // The cap is the editor's 20 MB limit; the configured maximum can only lower it.
  assert.equal(MAX_BYTES, 20 * 1024 * 1024);
  assert.equal(downloadMaxBytes(undefined), MAX_BYTES);
  assert.equal(downloadMaxBytes("1000"), 1000);
  assert.equal(downloadMaxBytes("999999999999"), MAX_BYTES);
  assert.equal(downloadMaxBytes("not a number"), MAX_BYTES);
  // A declared length over the cap is refused before any byte is read.
  assert.equal(downloadResponseHeaders(null, "application/pdf", "100", "a.pdf", 50), null);
  assert.ok(downloadResponseHeaders(null, "application/pdf", "100", "a.pdf", 500));
  // No length (a chunked answer): counted as it streams; the chunk that crosses the cap stops it.
  const chunks = (n) =>
    new ReadableStream({
      start(c) {
        for (let i = 0; i < n; i++) c.enqueue(new Uint8Array(10));
        c.close();
      },
    });
  const drain = async (stream) => {
    let total = 0;
    try {
      for await (const chunk of stream) total += chunk.byteLength;
      return { total, error: null };
    } catch (e) {
      return { total, error: e.message };
    }
  };
  assert.deepEqual(await drain(capBytes(chunks(3), 30)), { total: 30, error: null });
  assert.deepEqual(await drain(capBytes(chunks(4), 30)), {
    total: 30,
    error: "download_too_large",
  });
  // The route uses both and leaves the visitor's request out of it.
  const route = code(read("src", "src", "app", "site-download", "[key]", "route.ts"));
  assert.match(route, /downloadMaxBytes\(process\.env\.SITES_DOWNLOAD_MAX_BYTES\)/);
  assert.match(route, /new Response\(capBytes\(bytes\.body, max\)/);
});

test("a picture is capped at 10 MB by its declared length and while it streams, never buffered whole", async () => {
  assert.equal(IMAGE_MAX_BYTES, 10 * 1024 * 1024);
  // A declared length over the cap is refused before any byte is read; one at the cap is served.
  assert.equal(imageResponseHeaders("public", "image/webp", String(IMAGE_MAX_BYTES + 1)), null);
  assert.ok(imageResponseHeaders("public", "image/webp", String(IMAGE_MAX_BYTES)));
  // No length (chunked) or a false small one: counted as it streams; the chunk that crosses stops it.
  const chunks = (n) =>
    new ReadableStream({
      start(c) {
        for (let i = 0; i < n; i++) c.enqueue(new Uint8Array(10));
        c.close();
      },
    });
  const drain = async (stream) => {
    let total = 0;
    try {
      for await (const chunk of stream) total += chunk.byteLength;
      return { total, error: null };
    } catch (e) {
      return { total, error: e.message };
    }
  };
  assert.equal(imageResponseHeaders("public", "image/webp", null).get("content-length"), null);
  assert.deepEqual(await drain(capBytes(chunks(3), 30)), { total: 30, error: null });
  assert.deepEqual(await drain(capBytes(chunks(4), 30)), {
    total: 30,
    error: "download_too_large",
  });
  // The route wraps the bucket's stream in the cap at the image limit, and passes no raw body.
  const route = code(read("src", "src", "app", "site-image", "[key]", "route.ts"));
  assert.match(route, /new Response\(capBytes\(bytes\.body, IMAGE_MAX_BYTES\)/);
  assert.equal(/new Response\(bytes\.body/.test(route), false);
});
