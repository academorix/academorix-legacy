// The theme bridge check (ACA-2378, ADR 0071): which CSS variables do @stackra/ui's web components
// read, with no fallback, that the console's stylesheet never defines?
//
// It compiles apps/academorix/console/src/styles/styles.css with Tailwind (HeroUI Pro's import dropped: it is licensed
// and absent on machines without the token), builds the utilities found in @stackra/ui's web entry and
// the chunks it imports, and collects every var(--x) without a fallback from those utilities and from
// the web entry's code (inline styles). A variable is missing when nothing in the compiled CSS defines it.
//
//   node packages/academorix/cli/bin/academorix.mjs codemod theme-bridge        prints the missing variables
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../../../..");
const consoleDir = path.join(repo, "apps/academorix/console");
const srcDir = path.join(consoleDir, "src");

/** Variables the bridge leaves undefined on purpose: Stackra-only components or values set at run time. */
export const NOT_BRIDGED = {
  // Stackra-only families: components the console does not use (blueprint frames, the Tamo mascot,
  // code syntax colours, chart ramps, Stackra's own tile line).
  families: ["--blueprint-", "--tamo-", "--syntax-", "--chart-", "--stk-"],
  // Set by the component, React Aria or HeroUI on the element at run time, or a prefix a template
  // literal completes (`--color-${…}`); never a theme token.
  runtime: [
    "--color-",
    "--color-area-background",
    "--color-area-thumb-color",
    "--color-field-border-invalid",
    "--color-swatch-current",
    "--disclosure-panel-height",
    "--editor-error",
    "--gallery-columns",
    "--illustration-mask",
    "--radius-panel",
    "--sb-col",
    "--sb-res",
    "--side-panel-width",
    "--toast-width",
    "--trigger-anchor-point",
    "--trigger-width",
    "--visual-viewport-height",
  ],
};

/** The web entry of @stackra/ui and every chunk it imports. */
export function stackraWebFiles() {
  const require = createRequire(path.join(consoleDir, "package.json"));
  const dist = path.join(path.dirname(require.resolve("@stackra/ui/react")));
  const seen = new Set();
  const todo = ["react.mjs"];
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(path.join(dist, file), "utf8");
    for (const m of code.matchAll(/(?:from|import)\s*"\.\/([^"]+)"/g)) todo.push(m[1]);
  }
  return [...seen].map((file) => path.join(dist, file));
}

async function tailwind() {
  const require = createRequire(require_from_vite());
  const node = await import(pathToFileURL(require.resolve("@tailwindcss/node")).href);
  const oxide = require("@tailwindcss/oxide");
  return { compile: node.compile, Scanner: oxide.Scanner };
}

/** @tailwindcss/node and oxide are dependencies of @tailwindcss/vite, the console's own Tailwind. */
function require_from_vite() {
  const require = createRequire(path.join(consoleDir, "package.json"));
  return require.resolve("@tailwindcss/vite");
}

/** The missing variables, sorted, each with where it is read ("utilities" or a dist file name). */
export async function missingVariables() {
  const { compile, Scanner } = await tailwind();
  const css = readFileSync(path.join(srcDir, "styles", "styles.css"), "utf8")
    .replace('@import "@heroui-pro/react/css";', "")
    .replace('@source "../node_modules/@heroui-pro/react/dist";', "");
  const files = stackraWebFiles();
  const stackra = new Scanner({
    sources: files.map((f) => ({
      base: path.dirname(f),
      pattern: path.basename(f),
      negated: false,
    })),
  }).scan();
  const own = new Scanner({ sources: [{ base: srcDir, pattern: "**/*", negated: false }] }).scan();
  const all = (await compile(css, { base: path.join(srcDir, "styles"), onDependency() {} })).build([
    ...own,
    ...stackra,
  ]);
  const fromStackra = (
    await compile(css, { base: path.join(srcDir, "styles"), onDependency() {} })
  ).build(stackra);

  const defined = new Set([...all.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const read = new Map();
  const collect = (text, where) => {
    for (const m of text.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) {
      if (m[2] || m[1].startsWith("--tw-")) continue;
      if (!read.has(m[1])) read.set(m[1], new Set());
      read.get(m[1]).add(where);
    }
  };
  collect(fromStackra, "utilities");
  for (const f of files) collect(readFileSync(f, "utf8"), path.basename(f));
  return [...read.keys()]
    .filter((v) => !defined.has(v))
    .sort()
    .map((v) => ({ variable: v, readBy: [...read.get(v)].sort() }));
}

/** Missing variables that are neither a Stackra-only family nor a run-time value. */
export function unbridged(missing) {
  return missing.filter(
    ({ variable }) =>
      !NOT_BRIDGED.runtime.includes(variable) &&
      !NOT_BRIDGED.families.some((prefix) => variable.startsWith(prefix)),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const missing = await missingVariables();
  for (const { variable, readBy } of missing)
    process.stdout.write(`${variable}\t${readBy.join(", ")}\n`);
  const open = unbridged(missing);
  process.stdout.write(
    open.length
      ? `\n${open.length} not bridged: ${open.map((m) => m.variable).join(" ")}`
      : "\nbridge complete\n",
  );
  process.exitCode = open.length ? 1 : 0;
}
