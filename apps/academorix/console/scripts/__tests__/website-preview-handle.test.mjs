#!/usr/bin/env node
/*
 * The preview frame's address carries a one-minute handle, never the token (review H1), plus the
 * review's small console fixes: the old-page notice needs the editor's permission (M7), the
 * same-origin preview is "not set up" (L14), and no raw colour or pixel text sizes in the
 * website folder (M6, L15).
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const dir = new URL("../../src/components/website/", import.meta.url);
const src = (p) => read(`../../src/components/website/${p}`);

test("previewUrl is built from a handle and never contains the token", async () => {
  const { previewUrl } = await import("../../src/components/website/website-model.ts");
  const o = "https://elite.sites.example";
  const token = "SECRET-TOKEN-VALUE";
  const url = previewUrl(o, "handle1", "en", "en", "/camps");
  assert.equal(url, `${o}/~preview/handle1/camps`);
  assert.ok(!url.includes(token));
  assert.equal(previewUrl(o, "h2", "ar", "en", "/"), `${o}/ar/~preview/h2`);
  const frame = src("preview-frame.tsx");
  // The frame passes the minted handle, not preview.token, to previewUrl.
  assert.match(frame, /previewUrl\(origin, view\.handle,/);
  assert.doesNotMatch(frame, /previewUrl\([^)]*preview\.token/);
});

test("every (re)load mints a fresh handle; no 'reload' message is sent any more", () => {
  const frame = src("preview-frame.tsx");
  assert.match(frame, /mintView\(token\)/);
  // The dependencies that re-run the mint: renewal, language, page, save, Reload preview.
  assert.match(
    frame,
    /preview\.expiresAt,\s*lang,\s*defaultLocale,\s*path,\s*savedVersion,\s*reloads/,
  );
  assert.doesNotMatch(frame, /type: "reload"/);
  assert.doesNotMatch(src("website-model.ts"), /type: "reload"/);
  const hooks = read("../../../../../packages/academorix/api/src/core/react/website.tsx");
  assert.match(hooks, /export function useMintPreviewView/);
  // A renewal sends the held token in a header, in memory only.
  assert.match(hooks, /\.mintSitePreview\(shared\.token \?\? undefined\)/);
  const routes = read("../../../../../packages/academorix/api/src/core/http/routes-marketing.ts");
  assert.match(routes, /POST \/marketing\/site\/v2\/preview\/view/);
  // The routes hand the token to the generated client, which sends it as the header (never in
  // the address or the body).
  assert.match(routes, /c\.enc\.marketing\.mintSitePreview\(\{ current: renewToken/);
  assert.match(routes, /c\.enc\.marketing\.mintPreviewView\(\{ token \}\)/);
  const client = read(
    "../../../../../packages/academorix/api/src/core/generated/encore/marketing.ts",
  );
  assert.match(client, /"x-preview-token": params\.current,/);
  assert.match(client, /"x-preview-token": params\.token,/);
});

test("the old-page notice is hidden without the editor's permission", () => {
  const n = src("old-page-notice.tsx");
  assert.match(n, /useCanOpen\(\)/);
  assert.match(n, /!canOpen\("\/website"\)/);
});

test("the same-origin preview setting is 'not set up'", async () => {
  const { siteOrigin, previewMissing } =
    await import("../../src/components/website/website-model.ts");
  globalThis.window = { location: { origin: "http://localhost:5173" } };
  try {
    assert.equal(siteOrigin("elite", "sites.example", "http://localhost:5173/x"), null);
    assert.equal(previewMissing("elite", "sites.example", "http://localhost:5173"), "origin");
    assert.equal(siteOrigin("elite", null, "http://localhost:8787"), "http://localhost:8787");
  } finally {
    delete globalThis.window;
  }
});

test("no text-white or text-[10px] in the website folder", () => {
  for (const f of readdirSync(dir)) {
    if (!/\.(tsx?|css)$/.test(f)) continue;
    const text = readFileSync(new URL(f, dir), "utf8");
    assert.doesNotMatch(text, /text-white|text-\[10px\]/, f);
  }
});
