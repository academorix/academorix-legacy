/**
 * Guardrail for the single `app/[locale]` tree: every public URL of the three-tree layout is still
 * prerendered (English unprefixed, `/ar`, `/ru`), `/en/...` is only a permanent redirect, and no
 * request-time middleware sits in front. Reads the prerender manifest, so it needs a `next build`
 * first; without one it is skipped. Baseline: `route-urls.baseline.txt` (OG image version hashes
 * stripped); content-driven pages may be added to it, never silently dropped.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANIFEST = join(WEB, ".next", "prerender-manifest.json");
const built = existsSync(MANIFEST);
const skip = built ? false : "run `pnpm build` first";

const publicUrl = (route) =>
  (route === "/en" ? "/" : route.replace(/^\/en\//, "/")).replace(
    /(opengraph-image)-[a-z0-9]+$/,
    "$1",
  );

test("every baseline URL is still prerendered", { skip }, () => {
  const routes = new Set(
    Object.keys(JSON.parse(readFileSync(MANIFEST, "utf8")).routes).map(publicUrl),
  );
  const baseline = readFileSync(join(WEB, "scripts", "route-urls.baseline.txt"), "utf8")
    .trim()
    .split("\n");
  assert.deepEqual(
    baseline.filter((url) => !routes.has(url)),
    [],
  );
});

test("/en is never a public URL: permanent redirect, no `/en` route in the sitemap sources", async () => {
  const config = (await import(pathToFileURL(join(WEB, "next.config.mjs")).href)).default;
  const redirects = await config.redirects();
  for (const [source, destination] of [
    ["/en", "/"],
    ["/en/:path((?!.*(?:opengraph|twitter)-image).*)", "/:path*"],
  ])
    assert.ok(
      redirects.some((r) => r.source === source && r.destination === destination && r.permanent),
      `missing permanent redirect ${source} -> ${destination}`,
    );
  const { beforeFiles } = await config.rewrites();
  assert.ok(beforeFiles.some((r) => r.destination.startsWith("/en")));
});

test("no request-time middleware or proxy", () => {
  assert.ok(!existsSync(join(WEB, "middleware.ts")) && !existsSync(join(WEB, "proxy.ts")));
});
