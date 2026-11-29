// Academorix file contract:
// Purpose: app://console maps to the bundled console only: traversal refused, routes fall back to index.html, types fixed.
// Boundary: pure function tests.
// Runtime: node --test.
// Governing contract: functions/serve-app-file.function.ts; ADR 0251.

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { appFileFor, contentTypeOf, insideRoot } from "../serve-app-file.function.ts";

test("files of the console are served as they are", () => {
  assert.deepEqual(appFileFor("app://console/assets/index-abc.js"), {
    kind: "file",
    relative: "assets/index-abc.js",
  });
  assert.deepEqual(appFileFor("app://console/favicon.svg?v=2"), {
    kind: "file",
    relative: "favicon.svg",
  });
  assert.deepEqual(appFileFor("app://console/assets/a%20b.css"), {
    kind: "file",
    relative: "assets/a b.css",
  });
});

test("a console route gets index.html", () => {
  for (const url of [
    "app://console/",
    "app://console",
    "app://console/people/athletes",
    "app://console/schedule?event=evt_1",
  ])
    assert.deepEqual(appFileFor(url), { kind: "file", relative: "index.html" }, url);
});

test("traversal, encoded traversal, absolute paths and other origins are refused", () => {
  for (const url of [
    "app://console/%2E%2E%2Fpackage.json",
    "app://console/assets/..%2F..%2Fmain.js",
    "app://console/%2Fetc%2Fpasswd",
    "app://console//etc/passwd",
    "app://console/a%5Cb.js",
    "app://console/a%00.js",
    "app://console/%E0%A4%A",
    "app://other/index.html",
    "file:///etc/passwd",
    "https://console.academorix.com/index.html",
    "not a url",
  ])
    assert.deepEqual(appFileFor(url), { kind: "refused" }, url);
});

test("dot segments the URL parser resolves never climb above the root", () => {
  assert.deepEqual(appFileFor("app://console/../secret.txt"), {
    kind: "file",
    relative: "secret.txt",
  });
  assert.deepEqual(appFileFor("app://console/assets/%2e%2e/%2e%2e/etc/hosts.txt"), {
    kind: "file",
    relative: "etc/hosts.txt",
  });
});

test("the handler's last check keeps a resolved path inside the root", () => {
  const root = join("/app", "renderer");
  assert.equal(insideRoot(join(root, "index.html"), root), true);
  assert.equal(insideRoot(join("/app", "renderer-evil", "x"), root), false);
  assert.equal(insideRoot(join("/app", "dist", "main.js"), root), false);
});

test("content types are fixed, never sniffed", () => {
  assert.equal(contentTypeOf("index.html"), "text/html; charset=utf-8");
  assert.equal(contentTypeOf("assets/a.js"), "text/javascript; charset=utf-8");
  assert.equal(contentTypeOf("assets/a.WOFF2"), "font/woff2");
  assert.equal(contentTypeOf("assets/blob.bin"), "application/octet-stream");
  assert.equal(contentTypeOf("toString"), "application/octet-stream");
});
