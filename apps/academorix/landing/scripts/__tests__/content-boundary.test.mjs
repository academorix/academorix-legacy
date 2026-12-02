/**
 * Guardrail: the local content is a snapshot for tests and the Studio seed, not a source.
 *
 * Every word the landing renders is authored in Sanity and reaches components through the
 * loader (`src/constants/marketing/content/index.ts`: getPage / getAll / getNavigation / getSiteSettings).
 * The snapshot (`content/local.constant.ts`, `content/docs/*`, `content/navigation.ts`, `content/ar/*`, `content/ru/*`,
 * `content/library/*`)
 * exists only so tests can run with `SANITY_DISABLED=1` and the Studio seed can build its NDJSON. A component
 * importing it directly would render text that editing in Sanity cannot change — the bug this
 * test exists to prevent (the home pricing teaser read prices from `content/docs/pricing`).
 *
 * Allowed importers: files inside `lib/marketing/content/`, tests (the snapshot exists for them) and the Studio seed
 * (`apps/academorix/cms/scripts/seed.ts`, `case-study-drafts.ts`, `republish-legal-from-repo.ts`: it builds the
 * dataset's legal documents from the snapshot, the same job as the seed, and writes only through the owner's Studio login).
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const APPS = resolve(WEB, "..");
const SCAN = [WEB, resolve(APPS, "cms")];
const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".next-e2e",
  ".open-next",
  "dist",
  ".sanity",
  "seed",
]);
const CONTENT_DIR = join(WEB, "src", "constants", "marketing", "content") + sep;
const ALLOWED = new Set([
  resolve(APPS, "cms", "scripts", "seed.ts"),
  resolve(APPS, "cms", "scripts", "case-study-drafts.ts"),
  resolve(APPS, "cms", "scripts", "republish-legal-from-repo.ts"),
]);

/** `content/local`, `content/docs/…`, `content/navigation`, `content/ar/…`, `content/ru/…`, `content/library/…` — by alias or relative path. */
const SNAPSHOT =
  /(?:^|\/)content\/(?:local|docs(?:\/[\w-]+)?|navigation|ar(?:\/[\w-]+)?|ru(?:\/[\w-]+)?|library(?:\/[\w-]+)?)(?:\.constant)?(?:\.[jt]sx?)?$/;
const IMPORT =
  /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(?:[cm]?[jt]sx?)$/.test(name) && !name.endsWith(".d.ts")) yield path;
  }
}

/** The module a specifier points at, normalised to a `…/content/…` path when it is one. */
function target(from, spec) {
  if (spec.startsWith("@/")) return spec.slice(2);
  if (spec.startsWith("."))
    return relative(WEB, resolve(dirname(from), spec))
      .split(sep)
      .join("/");
  return spec;
}

test("nothing outside src/constants/marketing/content imports the fallback snapshot", () => {
  const offenders = [];
  for (const root of SCAN) {
    for (const file of files(root)) {
      if (file.startsWith(CONTENT_DIR) || ALLOWED.has(file) || /\.test\.[cm]?[jt]sx?$/.test(file))
        continue;
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(IMPORT)) {
        const spec = m[1] ?? m[2] ?? m[3];
        if (spec && SNAPSHOT.test(target(file, spec)))
          offenders.push(`${relative(APPS, file)} → ${spec}`);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `Read content through the loader (getPage/getAll/getNavigation/getSiteSettings), not the snapshot:\n  ${offenders.join("\n  ")}`,
  );
});

test("the guard recognises snapshot imports", () => {
  const file = join(WEB, "src", "components", "x.tsx");
  for (const spec of [
    "@/lib/marketing/content/docs/pricing",
    "@/src/constants/marketing/content/local.constant",
    "../../src/constants/marketing/content/ar",
    "../lib/marketing/content/ru/legal",
    "../../src/constants/marketing/content/navigation.constant.ts",
    "@/lib/marketing/content/library",
    "@/src/constants/marketing/content/library/posts.constant",
  ]) {
    assert.ok(SNAPSHOT.test(target(file, spec)), spec);
  }
  for (const spec of [
    "@/lib/marketing/content",
    "@/lib/marketing/content/schema",
    "@/src/functions/sanity/queries.function",
  ]) {
    assert.ok(!SNAPSHOT.test(target(file, spec)), spec);
  }
});
