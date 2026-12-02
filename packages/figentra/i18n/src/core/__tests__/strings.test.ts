import { createElement, Suspense, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { createTranslator } from "../translator";
import {
  createStringsStore,
  SHELL_NAMESPACE,
  SOURCE_CATALOG,
  StringsGate,
  type StringsManifest,
} from "../strings";
import {
  loadersModule,
  namespaceIds,
  preloadFiles,
  rewriteImports,
  splitCatalog,
} from "../strings/split";

/*
 * The strings runtime and the build helpers every app shares (ACA-3042): the console's catalogues and
 * Oversight's load the same way. The store waits for namespaces per language, the gate suspends a
 * screen until its part is in, the language overlay loads core then rest, and a slow catalogue never
 * shows a raw key.
 */

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

type Strings = Record<string, string>;

/** A manifest whose loaders resolve when the test says, counting calls. */
function fakeManifest(namespaces: string[], langs: string[]) {
  const gates = new Map<string, ReturnType<typeof deferred<{ default: Strings }>>>();
  const calls = new Map<string, number>();
  const LOADERS: StringsManifest["LOADERS"] = {};
  const table: Record<string, Record<string, () => Promise<{ default: Strings }>>> = {};
  for (const lang of langs) {
    table[lang] = {};
    for (const ns of namespaces) {
      const key = `${ns}-${lang}`;
      gates.set(key, deferred());
      table[lang]![ns] = () => {
        calls.set(key, (calls.get(key) ?? 0) + 1);
        return gates.get(key)!.promise;
      };
    }
  }
  Object.assign(LOADERS, table);
  const open = (ns: string, lang: string, strings: Strings) =>
    gates.get(`${ns}-${lang}`)!.resolve({ default: strings });
  return { manifest: { NAMESPACES: namespaces, LOADERS } satisfies StringsManifest, open, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("the strings store", () => {
  it("makes a lazy module wait for its namespace, in English and the active language", async () => {
    const f = fakeManifest(["shell", "money"], ["en", "ar"]);
    const store = createStringsStore(async () => f.manifest);
    store.setActiveCatalog("ar");
    let settled = false;
    const route = store.withStrings(Promise.resolve("the route module"), ["money"]).then((m) => {
      settled = true;
      return m;
    });
    await tick();
    expect(settled).toBe(false);
    f.open("money", "en", { "console.money.title": "Money" });
    await tick();
    expect(settled).toBe(false);
    f.open("money", "ar", { "console.money.title": "المال" });
    expect(await route).toBe("the route module");
    expect(store.catalog("en")["console.money.title"]).toBe("Money");
    expect(store.catalog("ar")["console.money.title"]).toBe("المال");
    expect(store.loaded("ar")).toEqual(["money"]);
  });

  it("loads a namespace once and keeps the merged catalogue stable until something loads", async () => {
    const f = fakeManifest(["shell", "common"], ["en"]);
    const store = createStringsStore(async () => f.manifest);
    const a = store.ensure([SHELL_NAMESPACE], [SOURCE_CATALOG]);
    const b = store.ensure([SHELL_NAMESPACE], [SOURCE_CATALOG]);
    f.open("shell", "en", { "nav.overview": "Overview" });
    await Promise.all([a, b]);
    expect(f.calls.get("shell-en")).toBe(1);
    const before = store.catalog("en");
    expect(store.catalog("en")).toBe(before);
    const v = store.version();
    const c = store.ensure(["common"], ["en"]);
    f.open("common", "en", { "console.state.retry": "Try again" });
    await c;
    expect(store.version()).toBeGreaterThan(v);
    expect(store.catalog("en")).not.toBe(before);
    expect(store.catalog("en")).toEqual({
      "nav.overview": "Overview",
      "console.state.retry": "Try again",
    });
  });

  it("counts a namespace that fails to load as loaded and empty (the fallbacks show)", async () => {
    const store = createStringsStore(async () => ({
      NAMESPACES: ["shell"],
      LOADERS: { en: { shell: () => Promise.reject(new Error("chunk gone")) } },
    }));
    await store.ensure(["shell"], ["en"]);
    expect(store.isLoaded("en", "shell")).toBe(true);
    expect(store.catalog("en")).toEqual({});
    await store.ensure(["shell"], ["en-XA"]);
    expect(store.isLoaded("en-XA", "shell")).toBe(true);
  });

  it("says complete when every namespace of the language and of English is in", async () => {
    const f = fakeManifest(["shell", "common", "money"], ["en", "ar"]);
    const store = createStringsStore(async () => f.manifest);
    expect(store.complete("ar")).toBe(false);
    const all = store.loadEverything("ar");
    await tick();
    for (const ns of ["shell", "common", "money"])
      for (const lang of ["en", "ar"]) f.open(ns, lang, {});
    await all;
    expect(store.complete("ar")).toBe(true);
    expect(store.complete("en")).toBe(true);
  });

  it("brings a language's own assets with its core (the zh-Hans faces)", async () => {
    const f = fakeManifest(["shell"], ["en", "zh-Hans"]);
    const face = deferred();
    let asked = 0;
    const store = createStringsStore(async () => f.manifest, {
      "zh-Hans": () => {
        asked++;
        return face.promise;
      },
    });
    const p = store.ensure(["shell"], ["zh-Hans"]);
    f.open("shell", "zh-Hans", {});
    await tick();
    expect(store.isLoaded("zh-Hans", "shell")).toBe(false);
    face.resolve();
    await p;
    expect(store.isLoaded("zh-Hans", "shell")).toBe(true);
    expect(asked).toBe(1);
  });

  it("resolves everything empty without a manifest, and throws nothing", async () => {
    const store = createStringsStore(() => Promise.reject(new Error("no virtual module")));
    await store.withStrings(Promise.resolve(1), ["money"]);
    await store.loadEverything("ar");
    expect(store.complete("ar")).toBe(true);
    expect(store.catalog("en")).toEqual({});
  });

  it("loads the language overlay core first, then the rest English already has", async () => {
    const f = fakeManifest(["shell", "money", "people"], ["en", "ar"]);
    const store = createStringsStore(async () => f.manifest);
    // English has the core and money (a screen was opened); people was never opened.
    const first = store.ensure(["shell", "money"], ["en"]);
    f.open("shell", "en", {});
    f.open("money", "en", {});
    await first;
    const overlay = store.ensureLanguage("ar");
    await tick();
    expect(f.calls.get("shell-ar")).toBe(1);
    expect(f.calls.get("money-ar")).toBeUndefined(); // the rest waits for the core
    f.open("shell", "ar", {});
    await tick();
    expect(f.calls.get("money-ar")).toBe(1);
    expect(f.calls.get("people-ar")).toBeUndefined(); // English never loaded it: neither does the overlay
    f.open("money", "ar", {});
    await overlay;
    expect(store.loaded("ar").sort()).toEqual(["money", "shell"]);
  });
});

describe("a slow catalogue never shows a raw key", () => {
  it("answers nothing for a key while its namespace is out, then the text, then the key once everything is in", async () => {
    const f = fakeManifest(["shell", "money"], ["en"]);
    const store = createStringsStore(async () => f.manifest);
    const render = () =>
      createTranslator({
        locale: "en",
        messages: store.catalog("en"),
        missingText: (key) => (store.complete("en") ? key : ""),
      });
    // The catalogue is slow: no manifest answered yet, the key is not shown.
    expect(render()("console.money.title")).toBe("");
    const all = store.loadEverything("en");
    await tick();
    expect(render()("console.money.title")).toBe("");
    f.open("shell", "en", { "nav.overview": "Overview" });
    f.open("money", "en", { "console.money.title": "Money" });
    await all;
    expect(render()("console.money.title")).toBe("Money");
    // Everything is in: a key no catalogue has shows as it always did.
    expect(render()("console.no.such")).toBe("console.no.such");
  });

  it("holds a screen behind its Suspense fallback until its namespaces are in", async () => {
    const f = fakeManifest(["shell", "money"], ["en"]);
    const store = createStringsStore(async () => f.manifest);
    const Screen = (): ReactNode =>
      createElement(
        "p",
        null,
        createTranslator({ locale: "en", messages: store.catalog("en") })("console.money.title"),
      );
    const tree = () =>
      createElement(
        Suspense,
        { fallback: createElement("p", null, "skeleton") },
        createElement(StringsGate, { store, namespaces: ["money"] }, createElement(Screen)),
      );
    // The part is out: the skeleton shows, the screen (and its raw key) does not render at all.
    const slow = renderToString(tree());
    expect(slow).toContain("skeleton");
    expect(slow).not.toContain("console.money.title");
    f.open("money", "en", { "console.money.title": "Money" });
    await tick();
    await tick();
    const done = renderToString(tree());
    expect(done).toContain("Money");
    expect(done).not.toContain("skeleton");
  });
});

describe("the build helpers", () => {
  const ids = namespaceIds("virtual:app-ns/", ["en", "ar", "pt-BR", "zh-Hans"]);

  it("names namespace modules and parses them back, dashed names and languages included", () => {
    expect(ids.namespaceId("money", "pt-BR")).toBe("virtual:app-ns/money-pt-BR");
    expect(ids.parseNamespaceId("\0virtual:app-ns/dashboard-reports-zh-Hans")).toEqual({
      ns: "dashboard-reports",
      lang: "zh-Hans",
    });
    expect(ids.parseNamespaceId("virtual:app-ns/shell-en")).toEqual({ ns: "shell", lang: "en" });
    expect(ids.parseNamespaceId(ids.loadersId)).toBeNull();
    expect(ids.parseNamespaceId("virtual:app-ns/shell-xx")).toBeNull();
  });

  it("cuts a catalogue by namespace, keeping the catalogue's key order and every key", () => {
    const catalog = { "a.1": "A1", "b.1": "B1", "a.2": "A2", "c.1": "C1" };
    const split = splitCatalog(catalog, (k) => (k.startsWith("a.") ? "x" : "y"));
    expect(Object.keys(split.get("x")!)).toEqual(["a.1", "a.2"]);
    expect(Object.keys(split.get("y")!)).toEqual(["b.1", "c.1"]);
    // No key lost: the union of the parts is the catalogue.
    expect(Object.assign({}, ...split.values())).toEqual(catalog);
  });

  it("writes a loader per namespace and language", () => {
    const code = loadersModule(["shell", "common"], ["en", "ar"], ids);
    expect(code).toContain('export const NAMESPACES = ["shell","common"];');
    expect(code).toContain('"shell": () => import("virtual:app-ns/shell-ar"),');
    expect(code.match(/import\(/g)).toHaveLength(4);
  });

  it("wraps an import() of a module that reads route strings, and nothing else", () => {
    const resolve = (spec: string) => (spec.startsWith("@/") ? `/src/${spec.slice(2)}.tsx` : null);
    const entries = new Map([["/src/a.tsx", ["common", "money"]]]);
    const code = [
      'const A = lazy(() => import("@/a"));',
      'const B = lazy(() => import("@/b"));',
      'type M = typeof import("@/a");',
      'void import("react");',
    ].join("\n");
    const out = rewriteImports(code, "/src/router.tsx", resolve, entries, "/src/strings.ts")!;
    const lines = out.split("\n");
    expect(lines[0]).toBe(
      'const A = lazy(() => __withStrings(import("@/a"), ["common","money"]));',
    );
    expect(lines.slice(1, 4)).toEqual(code.split("\n").slice(1));
    expect(
      rewriteImports('import("@/b")', "/src/router.tsx", resolve, entries, "/r.ts"),
    ).toBeNull();
  });

  it("lists the core chunk and the loaders with their static imports for the preload", () => {
    const bundle = {
      "a.js": { type: "chunk", facadeModuleId: "/src/main.tsx", imports: [] },
      "shell-en.js": { type: "chunk", facadeModuleId: "\0virtual:app-ns/shell-en", imports: [] },
      "shell-ar.js": {
        type: "chunk",
        facadeModuleId: "\0virtual:app-ns/shell-ar",
        imports: ["shell-en.js"],
      },
      "loaders.js": {
        type: "chunk",
        facadeModuleId: "\0virtual:app-ns/loaders",
        imports: ["p.js"],
      },
      "p.js": { type: "chunk", facadeModuleId: null, imports: [] },
      "x.css": { type: "asset" },
    };
    const wanted = new Set(["\0virtual:app-ns/loaders", "\0virtual:app-ns/shell-en"]);
    expect(preloadFiles(bundle, wanted)).toEqual(["loaders.js", "p.js", "shell-en.js"]);
  });
});
