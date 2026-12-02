import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { isEnglishCatalogueFile } from "../../../scripts/mode-catalogue.mjs";
import {
  catalogueLanguages,
  loadersModule,
  namespaceId,
  NAMESPACES,
  planStrings,
  readCatalogue,
  resolverFor,
  REST,
  rewriteImports,
  SHELL,
  splitCatalog,
  stringsChunkName,
} from "../catalogue-strings.plugin.ts";

/*
 * Oversight's strings in two parts (ACA-836): the cut is by who reads a key, never loses one, and the lazy
 * screens that read the rest are the ones whose `import()` is rewritten to wait for it. Everything here runs on
 * the real catalogues and the real sources.
 */

const ROOT = new URL("../../../../../../", import.meta.url).pathname;
const APP = join(ROOT, "apps", "oversight", "oversight");
const LANGUAGES = catalogueLanguages(ROOT);
const MODES = ["demo", "production"] as const;

const plans = new Map<string, ReturnType<typeof planStrings>>();
function planFor(mode: (typeof MODES)[number]) {
  let plan = plans.get(mode);
  if (!plan) {
    plan = planStrings(ROOT, Object.keys(readCatalogue(ROOT, "en", mode)));
    plans.set(mode, plan);
  }
  return plan;
}

describe("the cut: no key lost, none twice", () => {
  for (const mode of MODES)
    for (const lang of LANGUAGES)
      it(`${lang} (${mode} build): the union of the core and the rest is the catalogue, key for key`, () => {
        const catalogue = readCatalogue(ROOT, lang, mode);
        const parts = splitCatalog(catalogue, planFor(mode).namespaceOf);
        assert.deepEqual([...parts.keys()].sort(), [...NAMESPACES].sort());
        const shell = parts.get(SHELL) ?? {};
        const rest = parts.get(REST) ?? {};
        assert.deepEqual(
          Object.keys(shell).filter((k) => k in rest),
          [],
          "a key in both parts",
        );
        assert.deepEqual({ ...shell, ...rest }, catalogue);
        assert.equal(
          Object.keys(shell).length + Object.keys(rest).length,
          Object.keys(catalogue).length,
        );
      });

  it("every language is cut by English's plan (a key is in the same part in every language)", () => {
    const plan = planFor("production");
    for (const lang of LANGUAGES) {
      const parts = splitCatalog(readCatalogue(ROOT, lang, "production"), plan.namespaceOf);
      for (const key of Object.keys(parts.get(SHELL) ?? {}))
        assert.equal(plan.namespaceOf(key), SHELL, `${lang} ${key}`);
    }
  });
});

describe("the core is what the first screen needs, and small", () => {
  const catalogue = readCatalogue(ROOT, "en", "production");
  const plan = planFor("production");
  const shell = Object.keys(catalogue).filter((k) => plan.namespaceOf(k) === SHELL);

  it("holds the sign-in page's words, the frame's navigation and the words an authority's terms are built from", () => {
    for (const prefix of [
      "oversight.auth.",
      "oversight.nav.",
      "oversight.term.",
      "oversight.band.",
    ])
      assert.ok(
        shell.some((k) => k.startsWith(prefix)),
        prefix,
      );
  });

  it("holds every key of the pages the first load can draw (the sign-in screen's own literals)", () => {
    const source = readFileSync(join(APP, "src", "screens", "sign-in.tsx"), "utf8");
    const named = [...source.matchAll(/["'`](oversight\.[A-Za-z0-9_.-]+)["'`]/g)]
      .map((m) => m[1]!)
      .filter((k) => k in catalogue);
    assert.ok(named.length > 3, "the sign-in screen names keys");
    assert.deepEqual(
      named.filter((k) => plan.namespaceOf(k) !== SHELL),
      [],
    );
  });

  it("is a small part of the catalogue (the rest is what the lazy screens wait for)", () => {
    const keys = Object.keys(catalogue).length;
    const bytes = JSON.stringify(Object.fromEntries(shell.map((k) => [k, catalogue[k]]))).length;
    assert.ok(shell.length > 100, `${shell.length} core keys`);
    assert.ok(shell.length < keys * 0.15, `${shell.length} of ${keys} keys in the core`);
    // The English core is in the first load: keep it near what the first screen needs (about 44 KB raw).
    assert.ok(bytes < 80_000, `${bytes} bytes of core`);
  });

  it("leaves a screen's own words to the rest", () => {
    const own = Object.keys(catalogue).filter((k) => k.startsWith("oversight.safeguarding."));
    assert.ok(own.length > 0);
    assert.ok(own.every((k) => plan.namespaceOf(k) === REST));
  });
});

describe("the lazy modules that read the rest wait for it", () => {
  const plan = planFor("production");
  const src = (file: string) => join(APP, "src", file);

  it("the sections of the app are entries, each waiting for the rest and never for the core", () => {
    for (const file of ["screens/command-centre.tsx", "screens/cases.tsx", "screens/reports.tsx"])
      assert.deepEqual(plan.entries.get(src(file)), [REST], file);
    for (const namespaces of plan.entries.values()) assert.deepEqual(namespaces, [REST]);
  });

  it("a file of the first load is never an entry, and a module that reads no key waits for nothing", () => {
    for (const file of plan.entries.keys()) assert.ok(!plan.shellFiles.has(file), file);
    assert.equal(plan.entries.has(src("functions/sentry-sdk.ts")), false);
  });

  it("the router's lazy imports are rewritten to wait for the rest, and only those", () => {
    const file = src("app.tsx");
    const code = readFileSync(file, "utf8");
    const runtime = src("functions/strings.function.ts");
    const out = rewriteImports(code, file, resolverFor(ROOT), plan.entries, runtime);
    assert.ok(out, "app.tsx has lazy screens that read the rest");
    assert.match(out, /__withStrings\(import\("\.\/screens\/command-centre"\), \["rest"\]\)/);
    assert.match(out, /import \{ withStrings as __withStrings \} from /);
    assert.ok(out.includes(runtime));
    // The count of rewritten calls is the count of entries named in the file.
    const rewritten = [...out.matchAll(/__withStrings\(import\(/g)].length;
    assert.ok(rewritten > 40, `${rewritten} lazy screens wait for their strings`);
  });
});

describe("the build's names", () => {
  it("names a part's chunk after its part and language, and no other chunk", () => {
    const shell = `\0${namespaceId(SHELL, "en")}`;
    const rest = `\0${namespaceId(REST, "ar")}`;
    assert.equal(
      stringsChunkName({ facadeModuleId: shell, moduleIds: [shell] }, LANGUAGES),
      "assets/strings-shell-en-[hash].js",
    );
    assert.equal(
      stringsChunkName({ facadeModuleId: rest }, LANGUAGES),
      "assets/strings-rest-ar-[hash].js",
    );
    // A shared chunk holding only English's part (the translations import it): no facade, still its part.
    assert.equal(
      stringsChunkName({ facadeModuleId: null, moduleIds: [shell] }, LANGUAGES),
      "assets/strings-shell-en-[hash].js",
    );
    // Code, a chunk of two parts, a chunk of a part and code, and a language that is not served are none.
    assert.equal(stringsChunkName({ facadeModuleId: "/src/screens/cases.tsx" }, LANGUAGES), null);
    assert.equal(
      stringsChunkName({ facadeModuleId: null, moduleIds: [shell, rest] }, LANGUAGES),
      null,
    );
    assert.equal(
      stringsChunkName({ facadeModuleId: null, moduleIds: [shell, "/src/app.tsx"] }, LANGUAGES),
      null,
    );
    assert.equal(stringsChunkName({}, LANGUAGES), null);
    assert.equal(
      stringsChunkName({ facadeModuleId: `\0${namespaceId(REST, "xx")}` }, LANGUAGES),
      null,
    );
  });

  it("writes a loader per part and language", () => {
    const code = loadersModule(["en", "ar"]);
    assert.ok(code.includes('export const NAMESPACES = ["shell","rest"];'));
    assert.ok(code.includes('"rest": () => import("virtual:oversight-ns/rest-ar"),'));
    assert.equal(code.match(/import\(/g)?.length, 4);
  });

  it("knows English's catalogue file by its real path (the manualChunks rule once named a folder the files had left)", () => {
    assert.ok(
      isEnglishCatalogueFile(join(ROOT, "packages/figentra/i18n/assets/lang/en/oversight.json")),
    );
    assert.ok(isEnglishCatalogueFile("/x/i18n/locales/en/oversight.json?import"));
    assert.ok(
      !isEnglishCatalogueFile(join(ROOT, "packages/figentra/i18n/assets/lang/ar/oversight.json")),
    );
    assert.ok(!isEnglishCatalogueFile(join(ROOT, "packages/figentra/i18n/assets/lang/en.json")));
  });

  it("the vite config routes English's file through that predicate", () => {
    const config = readFileSync(join(APP, "vite.config.ts"), "utf8");
    assert.match(config, /name: "catalog-en", test: \(id\) => isEnglishCatalogueFile\(id\)/);
    assert.doesNotMatch(config, /i18n\[\\\\\/\]locales/);
  });

  it("the vite config makes the first load one file that leaves the strings and the map's worker out (ACA-3049)", () => {
    const config = readFileSync(join(APP, "vite.config.ts"), "utf8");
    assert.match(config, /name: "initial",\s+tags: \["\$initial"\],/);
    // The entry (the page and main.tsx) stays its own chunk, one nothing imports: main.tsx awaits at its top level.
    assert.match(config, /!ENTRY\.has\(id\)/);
    assert.match(config, /entryNeverImported\(\),/);
    // A language's strings keep their own files: the bundle budget tells them from code by name.
    assert.match(config, /!id\.includes\("virtual:oversight-ns\/"\)/);
    // The worker is an entry of its own: inside the first load it would download before any map is open.
    assert.match(config, /!id\.includes\("maplibre-gl-worker"\)/);
  });
});
