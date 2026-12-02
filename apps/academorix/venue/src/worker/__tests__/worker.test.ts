import assert from "node:assert/strict";
import { test } from "node:test";

import {
  IMMUTABLE_CACHE,
  PAGE_PATH,
  REVALIDATE_CACHE,
  cacheControlFor,
  namesFile,
  ownsPathname,
  planFor,
} from "../../functions/worker-route.function.ts";
import worker from "../index.ts";

/*
 * Venue's Worker (ADR 0079 decision 2): what it serves from its assets, with a stand-in for the assets binding. The
 * build sits under `/venue/` (Vite `base`), the console Worker forwards `/venue` and `/venue/*` and nothing else.
 */

/** A stand-in for the assets binding: the files of a build, served exactly as asked (`html_handling: none`). */
function assets(files: Record<string, string>) {
  const asked: string[] = [];
  return {
    asked,
    binding: {
      async fetch(req: Request): Promise<Response> {
        const path = new URL(req.url).pathname;
        asked.push(path);
        const body = files[path];
        return body === undefined
          ? new Response("", { status: 404 })
          : new Response(body, { status: 200, headers: { "Content-Type": "text/plain" } });
      },
    },
  };
}

const BUILD = {
  [PAGE_PATH]: "<html>venue</html>",
  "/venue/assets/index-abc123.js": "console.log(1)",
  "/venue/favicon.svg": "<svg/>",
};

const call = (a: ReturnType<typeof assets>, path: string, method = "GET") =>
  worker.fetch(new Request(`https://x.academorix.com${path}`, { method }), { ASSETS: a.binding });

test("ownsPathname: /venue and /venue/…, never a look-alike", () => {
  for (const p of ["/venue", "/venue/", "/venue/wall", "/venue/abc/edit"])
    assert.equal(ownsPathname(p), true, p);
  for (const p of ["/", "/venues", "/venue-bench", "/venue.js", "/academy/venue", "/Venue"])
    assert.equal(ownsPathname(p), false, p);
});

test("namesFile: an extension on the last segment is a file", () => {
  assert.equal(namesFile("/venue/assets/index-abc.js"), true);
  assert.equal(namesFile("/venue/favicon.ico"), true);
  assert.equal(namesFile("/venue/wall"), false);
  assert.equal(namesFile("/venue/v.1/edit"), false);
  assert.equal(namesFile("/venue"), false);
});

test("cacheControlFor: hashed assets are immutable, the rest is revalidated", () => {
  assert.equal(cacheControlFor("/venue/assets/index-abc123.js"), IMMUTABLE_CACHE);
  assert.equal(cacheControlFor(PAGE_PATH), REVALIDATE_CACHE);
  assert.equal(cacheControlFor("/venue/favicon.svg"), REVALIDATE_CACHE);
  assert.equal(cacheControlFor("/venue/assetsx/a.js"), REVALIDATE_CACHE);
});

test("planFor: refuses outside the prefix and other methods, falls back only for addresses without a file", () => {
  assert.deepEqual(planFor("GET", "/venues"), { kind: "refuse", status: 404 });
  assert.deepEqual(planFor("POST", "/venue/wall"), { kind: "refuse", status: 405 });
  assert.deepEqual(planFor("GET", "/venue/wall"), {
    kind: "serve",
    pathname: "/venue/wall",
    fallback: true,
  });
  assert.deepEqual(planFor("HEAD", "/venue/assets/a.js"), {
    kind: "serve",
    pathname: "/venue/assets/a.js",
    fallback: false,
  });
});

test("a file of the build is served with its cache rule", async () => {
  const a = assets(BUILD);
  const res = await call(a, "/venue/assets/index-abc123.js");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), IMMUTABLE_CACHE);
  assert.equal(await res.text(), "console.log(1)");
  const icon = await call(a, "/venue/favicon.svg");
  assert.equal(icon.headers.get("Cache-Control"), REVALIDATE_CACHE);
});

test("/venue, /venue/ and every route of the app answer the page shell, revalidated", async () => {
  for (const path of [
    "/venue",
    "/venue/",
    "/venue/wall",
    "/venue/bench",
    "/venue/v1/edit?space=a",
  ]) {
    const a = assets(BUILD);
    const res = await call(a, path);
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), "<html>venue</html>", path);
    assert.equal(res.headers.get("Cache-Control"), REVALIDATE_CACHE, path);
    assert.equal(a.asked.at(-1), PAGE_PATH, path);
  }
});

test("a missing file is a 404, never the page (a stale hashed chunk must not answer with HTML)", async () => {
  const a = assets(BUILD);
  const res = await call(a, "/venue/assets/index-old999.js");
  assert.equal(res.status, 404);
  assert.deepEqual(a.asked, ["/venue/assets/index-old999.js"]);
});

test("nothing outside /venue is served, and the assets are not even asked", async () => {
  const a = assets(BUILD);
  for (const path of ["/", "/venues", "/venue-bench", "/assets/index-abc123.js", "/sign-in"]) {
    const res = await call(a, path);
    assert.equal(res.status, 404, path);
  }
  assert.deepEqual(a.asked, []);
});

test("only GET and HEAD: a write is a 405 with Allow, and the assets are not asked", async () => {
  const a = assets(BUILD);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const res = await call(a, "/venue/wall", method);
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get("Allow"), "GET, HEAD");
  }
  assert.deepEqual(a.asked, []);
  assert.equal((await call(a, "/venue/wall", "HEAD")).status, 200);
});

test("a build with no page shell is a 404, not a crash", async () => {
  const a = assets({});
  assert.equal((await call(a, "/venue/wall")).status, 404);
});
