/*
 * For SSR tests that render `ConsoleI18n` through Vite: the console's string namespaces
 * (src/build/catalog-namespaces.plugin.ts) served from the source catalogues (no pruning of mobile / operator keys), and a
 * stub for HeroUI Pro (a licensed package not installed everywhere the tests run).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { consoleStrings } from "../src/build/catalog-namespaces.plugin.ts";
import { withoutParts } from "../src/build/catalog-parts.plugin.ts";
import { withoutDeferred } from "../src/build/catalog-prune.plugin.ts";

export const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const LOCALES = join(REPO_ROOT, "packages", "figentra", "i18n", "assets", "lang");

/** The `academorix:console-strings` plugin over the source catalogues. */
export function testStrings() {
  const cache = new Map();
  const catalog = (lang) => {
    if (!cache.has(lang))
      cache.set(
        lang,
        // As the build serves them: help / story and the Website editor part are chunks of their own.
        withoutParts(
          withoutDeferred(JSON.parse(readFileSync(join(LOCALES, `${lang}.json`), "utf8"))),
        ),
      );
    return cache.get(lang);
  };
  return consoleStrings({ root: REPO_ROOT, catalog });
}

const SRC = join(REPO_ROOT, "apps", "academorix", "console", "src");
const PRO = /^@heroui-pro\//;
const PRO_PREFIX = "\0pro-stub:";

/** Every name the console imports from a Pro entry point, so the stub can export each. */
function proNames(spec) {
  const names = new Set();
  const quoted = spec.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const named = new RegExp(
    `import\\s+(?:type\\s+)?\\{([^}]*)\\}\\s*from\\s*["']${quoted}["']`,
    "g",
  );
  for (const f of readdirSync(SRC, { recursive: true }).map(String)) {
    if (!/\.tsx?$/.test(f) || f.includes("node_modules")) continue;
    const text = readFileSync(join(SRC, f), "utf8");
    if (!text.includes(spec)) continue;
    for (const m of text.matchAll(named))
      for (const part of m[1].split(",")) {
        const name = part
          .replace(/^\s*type\s+/, "")
          .split(/\s+as\s+/)[0]
          .trim();
        if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
      }
  }
  return [...names];
}

/** HeroUI Pro as components that render their children, hooks that return {}. */
export function proStub() {
  return {
    name: "test-pro-stub",
    enforce: "pre",
    resolveId(id) {
      return PRO.test(id) ? PRO_PREFIX + id : undefined;
    },
    load(id) {
      if (!id.startsWith(PRO_PREFIX)) return undefined;
      const lines = [
        "const part = new Proxy(function ProStub(p) { return p?.children ?? null; }, {",
        "  get(t, k) { return k in t ? t[k] : typeof k === 'string' && /^[A-Z]/.test(k) ? part : undefined; },",
        "});",
        "export default part;",
      ];
      for (const n of proNames(id.slice(PRO_PREFIX.length)))
        lines.push(
          /^use[A-Z]/.test(n)
            ? `export function ${n}() { return {}; }`
            : `export const ${n} = part;`,
        );
      return lines.join("\n");
    },
  };
}
