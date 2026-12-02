// Lets a node:test file import the Help Centre's components (`.tsx`) as they are, with no test
// package: the repository's TypeScript compiles each `.tsx` file to an ES module on load (JSX by the
// automatic runtime), `@/…` resolves to apps/academorix/docs as tsconfig.json says, and the repository's own
// resolver (packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs) handles extensionless imports, workspace sources and JSON.
// Import this file first; it registers the hooks once.
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import ts from "typescript";

await import("../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs");

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** `@/components/x` → apps/academorix/docs/src/components/brand-illustration/x(.ts|.tsx|/index.ts). */
function alias(specifier) {
  const base = join(app, specifier.slice(2));
  if (existsSync(base) && !statSync(base).isDirectory()) return base;
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      const file = alias(specifier);
      if (file) return next(pathToFileURL(file).href, context);
    }
    try {
      return next(specifier, context);
    } catch (error) {
      // A CommonJS package without an exports map (`next/navigation`) needs its file name in ESM.
      const bare =
        !specifier.startsWith(".") && !specifier.startsWith("/") && !/\.\w+$/.test(specifier);
      if (
        bare &&
        error instanceof Error &&
        "code" in error &&
        error.code === "ERR_MODULE_NOT_FOUND"
      )
        return next(`${specifier}.js`, context);
      throw error;
    }
  },
  load(url, context, next) {
    if (!url.startsWith("file:") || !url.endsWith(".tsx")) return next(url, context);
    const file = fileURLToPath(url);
    const out = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        verbatimModuleSyntax: false,
      },
    });
    return { format: "module", source: out.outputText, shortCircuit: true };
  },
});
