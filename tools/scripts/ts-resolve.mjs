// Resolve extensionless relative imports to `.ts` / `/index.ts` so Node's own TypeScript
// support (`--experimental-transform-types`) can run package sources directly — used by repo
// scripts and node:test files (`--import <path>` or a bare `import`), never by the apps (they bundle).
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, ctx, next) {
    // Structure Wave D: workspace packages with hybrid exports resolve to src/, not an unbuilt dist/.
    const context = { ...ctx, conditions: ["academorix-source", ...(ctx.conditions ?? [])] };
    // Bundler-style `import x from "./a.json"` (no `with { type: "json" }`) — add the attribute Node needs.
    if (specifier.endsWith(".json") && !context.importAttributes?.type) {
      const attrs = { ...context.importAttributes, type: "json" };
      return {
        ...next(specifier, { ...context, importAttributes: attrs }),
        importAttributes: attrs,
      };
    }
    if ((specifier.startsWith(".") || specifier.startsWith("/")) && context.parentURL) {
      const base = new URL(specifier, context.parentURL);
      const path = fileURLToPath(base);
      if (!existsSync(path) || statSync(path).isDirectory()) {
        for (const cand of [`${path}.ts`, `${path}.tsx`, `${path}/index.ts`]) {
          if (existsSync(cand)) return next(new URL(`file://${cand}`).href, context);
        }
      }
    }
    return next(specifier, context);
  },
});
