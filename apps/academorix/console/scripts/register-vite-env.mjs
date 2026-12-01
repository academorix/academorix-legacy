/*
 * Test-only module hook for `node --test` (loaded by run-node-tests.mjs after packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs). Vite defines
 * `import.meta.env` at build time; plain Node does not, so a console source file that reads `import.meta.env.VITE_*` at module
 * top crashed its test before it ran (src/functions/config.function.ts, src/functions/error-reporting.function.ts). This hook rewrites `import.meta.env` to
 * `(import.meta.env ?? {})` in the console's own source files while they load for a test: every VITE_* value reads as
 * undefined, as in an unconfigured local build. The app build never uses this file.
 *
 * It uses the in-thread `registerHooks`, like ts-resolve.mjs: an off-thread `register()` hook would load modules without the
 * repo's resolver and miss the workspace packages' `src/`.
 */
import { registerHooks } from "node:module";

// `__DEV_TOOLS__` is a Vite `define` (vite.config.ts); under node:test it reads as off.
globalThis.__DEV_TOOLS__ ??= false;
// `__DESKTOP__` too (src/build/desktop.plugin.ts); under node:test it reads as on, so the desktop app's code
// is tested (it still checks for the shell, `window.__TAURI__`, as in the app).
globalThis.__DESKTOP__ ??= true;

const SRC = "/apps/academorix/console/src/";

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (!url.startsWith("file:") || !url.includes(SRC) || result.source == null) return result;
    const text =
      typeof result.source === "string"
        ? result.source
        : Buffer.from(result.source).toString("utf8");
    if (!text.includes("import.meta.env")) return result;
    return { ...result, source: text.replaceAll("import.meta.env", "(import.meta.env ?? {})") };
  },
});
