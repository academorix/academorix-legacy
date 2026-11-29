/**
 * Guardrail: the landing's fonts are self-hosted (`src/styles/fonts.css`, @fontsource) so the build
 * never reaches Google Fonts and works offline. Fails if `next/font/google` comes back, or if a
 * `--font-*` family variable the brand stacks read is no longer declared. Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE_DIRS = ["app", "src"];

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (/\.(tsx?|mjs|css)$/.test(entry.name)) yield path;
  }
}

test("no source imports next/font/google", () => {
  const offenders = SOURCE_DIRS.flatMap((d) => [...files(join(WEB, d))]).filter((f) =>
    /from\s+["']next\/font\/google["']/.test(readFileSync(f, "utf8")),
  );
  assert.deepEqual(offenders, []);
});

test("fonts.css declares every --font-* family globals.css reads, and its imports resolve", () => {
  const fonts = readFileSync(join(WEB, "src", "styles", "fonts.css"), "utf8");
  const globals = readFileSync(join(WEB, "src", "styles", "globals.css"), "utf8");
  const declared = new Set([...fonts.matchAll(/(--font-[a-z-]+):/g)].map((m) => m[1]));
  const ownStacks = new Set(["--font-sans", "--font-display", "--font-endorse", "--font-mono"]);
  const read = new Set(
    [...globals.matchAll(/var\((--font-[a-z-]+)\)/g)]
      .map((m) => m[1])
      .filter((v) => !ownStacks.has(v)),
  );
  for (const v of read) assert.ok(declared.has(v), `${v} is read in globals.css but not declared`);

  const require = createRequire(join(WEB, "package.json"));
  for (const [, spec] of fonts.matchAll(/@import "([^"]+)";/g)) {
    assert.doesNotThrow(() => require.resolve(spec), `${spec} does not resolve`);
  }
});
