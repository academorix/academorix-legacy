import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  catalogueCodeOf,
  catalogueLoaders,
  type CatalogueLoader,
} from "../catalogue-loaders.function.ts";
import { APP_LOCALES } from "../locales.function.ts";

/*
 * ACA-3044: the glob in `catalogues.function.ts` climbed one level too few, matched no file, and no language
 * but English loaded. `import.meta.glob` only exists under Vite, so this test reads the glob's own text,
 * resolves it against the real folders, and runs the loader table on the files it finds.
 */

const source = readFileSync(new URL("../catalogues.function.ts", import.meta.url), "utf8");
const here = new URL("../", import.meta.url);

/** The quoted strings of the `import.meta.glob([...])` call: patterns, the `!` ones are exclusions. */
const patterns = [
  ...(/import\.meta\.glob<.*?>\(\s*\[([\s\S]*?)\]/.exec(source)?.[1] ?? "").matchAll(/"([^"]+)"/g),
].map((m) => m[1]!);
const include = patterns.filter((p) => !p.startsWith("!"));
const exclude = patterns.filter((p) => p.startsWith("!")).map((p) => p.slice(1));

/** The files a pattern with one wildcard language folder points at, from the real disk. */
function matches(pattern: string): string[] {
  const [dirPart, tail] = pattern.split("/*/");
  const dir = new URL(`${dirPart}/`, here);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((code) => existsSync(new URL(`${code}/${tail}`, dir)))
    .map((code) => new URL(`${code}/${tail}`, dir).pathname);
}

const found = include.flatMap(matches);
const excluded = new Set(exclude.map((p) => new URL(p, here).pathname));
const files = found.filter((f) => !excluded.has(f));

const shipped = readdirSync(
  new URL("../../../../../../packages/figentra/i18n/assets/lang/", import.meta.url),
  { withFileTypes: true },
)
  .filter(
    (d) =>
      d.isDirectory() &&
      existsSync(
        new URL(
          `../../../../../../packages/figentra/i18n/assets/lang/${d.name}/oversight.json`,
          import.meta.url,
        ),
      ),
  )
  .map((d) => d.name)
  .filter((code) => code !== "en");

test("the glob is a literal with one include and the English exclusion", () => {
  assert.equal(include.length, 1, patterns.join(" | "));
  assert.equal(exclude.length, 1, patterns.join(" | "));
});

test("the glob's folder exists and the glob matches a file (a path that matches nothing ships English only)", () => {
  assert.ok(found.length > 0, `no catalogue file under ${include[0]}`);
  assert.ok(files.length > 0);
});

test("English is excluded from the glob (it is in the entry chunk)", () => {
  assert.ok(found.some((f) => f.endsWith("/en/oversight.json")));
  assert.ok(!files.some((f) => f.endsWith("/en/oversight.json")));
});

test("every shipped language file resolves to a loader, Arabic among them", () => {
  assert.ok(shipped.includes("ar"), "the Arabic catalogue is shipped");
  const modules = Object.fromEntries(
    files.map((f): [string, CatalogueLoader] => [f, async () => ({})]),
  );
  const table = catalogueLoaders(modules);
  assert.ok(table.has("ar"), "ar has a loader");
  assert.deepEqual([...table.keys()].sort(), [...shipped].sort());
  for (const code of shipped) assert.ok((APP_LOCALES as readonly string[]).includes(code), code);
});

test("each loader is its own lazy function: nothing loads until a language is asked for", () => {
  let calls = 0;
  const table = catalogueLoaders({
    "/x/lang/ar/oversight.json": async () => (calls++, { a: "b" }),
    "/x/lang/ru/oversight.json": async () => (calls++, { a: "c" }),
    "/x/lang/en/oversight.json": async () => (calls++, { a: "d" }),
  });
  assert.equal(calls, 0);
  assert.deepEqual([...table.keys()].sort(), ["ar", "ru"]);
  assert.notEqual(table.get("ar"), table.get("ru"));
});

test("a catalogue path gives its language, in the assets/lang folder and the older locales one", () => {
  assert.equal(catalogueCodeOf("../../packages/figentra/i18n/assets/lang/ar/oversight.json"), "ar");
  assert.equal(catalogueCodeOf("/i18n/assets/lang/zh-Hans/oversight.json"), "zh-Hans");
  assert.equal(catalogueCodeOf("/i18n/locales/pt-BR/oversight.json"), "pt-BR");
  assert.equal(catalogueCodeOf("/i18n/assets/lang/ar.json"), null);
  assert.equal(catalogueCodeOf("/i18n/assets/lang/ar/console.json"), null);
});
