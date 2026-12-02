// What the console must not hold of a product app that has its own build (ADR 0079 decision 6, ui.md 5k).
//
// A product app (Venue on `/venue/*`) is another build. The console keeps only the entry that opens it, the old
// addresses that lead to it, a `<prefix>/*` stub and the sign-in round trip: no route, string, dependency or module
// of the product. Two guards read this list, one row per product, so a later app joins by adding a row:
//
//   - the source guard (scripts/__tests__/product-guards.test.mjs): the console's package.json lists none of the
//     `dependencies`, no file under `src/` imports one of the `specifiers`, and none of the `folders` exists;
//   - the build-output guard: after each build `bundle-meta.plugin.ts` records every module id a chunk holds that
//     matches a row's `modulePaths` (`productModules`), and the bundle budget
//     (packages/academorix/cli/src/core/scripts/check/console-bundle-budget.script.mjs) fails when the record is
//     missing or not empty. It matches by module PATH, never by chunk name: `venue-map-*.js` is the console's MapLibre
//     map (components/dashboard/map/venue-map.tsx) and must pass. It also catches a pull through a shared package,
//     which the source guard cannot see.
//
// Pure data and string rules (no Vite, no Node): the build plugin, the tests and the budget script all import it.

/** One product app the console must hold no code of. */
export interface ProductGuard {
  /** The product's plain name, as in `PRODUCT_APPS` (src/functions/product-apps.function.ts). */
  readonly id: string;
  /** Package names `package.json` must not list (dependencies, devDependencies, peerDependencies). */
  readonly dependencies: readonly string[];
  /** Import specifiers no file under `src/` may use: the bare name and every `name/subpath`. */
  readonly specifiers: readonly string[];
  /** Folders under the console's `src/` that must not exist (the product's old home). */
  readonly folders: readonly string[];
  /** Path fragments (forward slashes, with a trailing slash) no module in any built chunk may have. */
  readonly modulePaths: readonly string[];
}

/** The product apps with their own build. A new row needs an amendment to ADR 0079. */
export const PRODUCT_GUARDS: readonly ProductGuard[] = [
  {
    id: "venue",
    dependencies: ["three", "@types/three", "@academorix/venue", "@academorix/venue-app"],
    specifiers: ["three", "@academorix/venue", "@academorix/venue-app"],
    folders: ["components/dashboard/venue"],
    modulePaths: [
      "/packages/venue/venue/",
      "/apps/academorix/venue/",
      "/components/dashboard/venue/",
      "/node_modules/three/",
    ],
  },
];

/** A module id with forward slashes, so one list matches on every platform. */
const slashed = (id: string): string => id.replaceAll("\\", "/");

/** The module ids that sit under a product's paths, sorted and without repeats. */
export function productModules(
  moduleIds: readonly string[],
  guards: readonly ProductGuard[] = PRODUCT_GUARDS,
): string[] {
  const held = moduleIds.filter((id) => {
    const path = slashed(id);
    return guards.some((g) => g.modulePaths.some((p) => path.includes(p)));
  });
  return [...new Set(held)].sort();
}

/** Every package name `package.json` lists in its dependency tables. */
export function listedPackages(pkg: Readonly<Record<string, unknown>>): string[] {
  const names: string[] = [];
  for (const table of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    const t = pkg[table];
    if (typeof t === "object" && t !== null) names.push(...Object.keys(t));
  }
  return names;
}

/** The product's packages `package.json` lists, as `product: name` lines for a failure message. */
export function listedProductPackages(
  pkg: Readonly<Record<string, unknown>>,
  guards: readonly ProductGuard[] = PRODUCT_GUARDS,
): string[] {
  const names = new Set(listedPackages(pkg));
  return guards.flatMap((g) =>
    g.dependencies.filter((d) => names.has(d)).map((d) => `${g.id}: ${d}`),
  );
}

/** The code of a source file without its comments, so a docblock that names `import("three")` is not an import. */
const withoutComments = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\w])\/\/.*$/gm, "$1");

/** The import specifiers a source file uses: `from "x"`, `import("x")`, `import "x"`, `require("x")`. */
export function importSpecifiers(code: string): string[] {
  const found = withoutComments(code).matchAll(
    /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'`]([^"'`\n]+)["'`]/g,
  );
  return [...found].map((m) => m[1] ?? "");
}

/** The product specifiers a source file imports, as `product: specifier` lines for a failure message. */
export function productImports(
  code: string,
  guards: readonly ProductGuard[] = PRODUCT_GUARDS,
): string[] {
  const used = importSpecifiers(code);
  return guards.flatMap((g) =>
    used
      .filter((s) => g.specifiers.some((p) => s === p || s.startsWith(`${p}/`)))
      .map((s) => `${g.id}: ${s}`),
  );
}
