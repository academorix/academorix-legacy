// Packages the bundler may drop when nothing reads them (console bundle diet, round 2; 28 Nov 2026).
//
// Refine's core (`@refinedev/core`, one ES module marked side-effect free) imports `papaparse` for
// its `useImport` / `useExport` hooks. The console never calls them (its imports and exports are
// its own hooks in `@academorix/api`), so both hooks are shaken out, but papaparse stayed: it is a
// UMD bundle with no `sideEffects` field, so the bundler had to run it for its side effects and
// it rode in the first load (≈5.7 KiB gzip). It has none in a page (it sets a global only inside
// its own worker blob), so the build marks it side-effect free: dropped while unread, bundled
// exactly as before the moment anything reads it. `scripts/__tests__/side-effect-free.test.mjs` checks the
// plugin and that console code still never calls Refine's CSV hooks or imports papaparse itself.
import type { Plugin } from "vite";

/** Bare imports whose modules have no side effects in the console (what reads them keeps them). */
export const SIDE_EFFECT_FREE: readonly string[] = ["papaparse"];

/** Resolves the listed packages as usual, marked side-effect free; anything else is left alone. */
export function sideEffectFree(packages: readonly string[] = SIDE_EFFECT_FREE): Plugin {
  return {
    name: "academorix:side-effect-free",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!packages.includes(source)) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved ? { ...resolved, moduleSideEffects: false } : null;
    },
  };
}
