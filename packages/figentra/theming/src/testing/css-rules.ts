/*
 * Test helpers: read the installed HeroUI and HeroUI Pro stylesheets (never an older copy, never a
 * docs page) and flatten them into rules. The packages are the console's own dependencies, so they
 * are found from `apps/academorix/console`; the theming package does not depend on them.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const consoleRequire = createRequire(
  new URL("../../../../../apps/academorix/console/package.json", import.meta.url),
);

export interface CssRule {
  /** The at-rules around it, outermost first (`@layer components`, `@media …`). */
  readonly context: readonly string[];
  readonly selector: string;
  readonly body: string;
}

export interface InstalledSheet {
  readonly path: string;
  readonly css: string;
}

/** What `installedStylesheets` found: a sheet, or the file that is missing (named, for a skip message). */
export type Found =
  | { readonly ok: true; readonly sheet: InstalledSheet }
  | { readonly ok: false; readonly missing: string };

function find(resolveFrom: () => string, relative: string, label: string): Found {
  let base: string;
  try {
    base = resolveFrom();
  } catch {
    return { ok: false, missing: label };
  }
  const path = join(dirname(base), relative);
  try {
    return { ok: true, sheet: { path, css: readFileSync(path, "utf8") } };
  } catch {
    return { ok: false, missing: path };
  }
}

/**
 * Where the installed stylesheets are. HeroUI Pro is licensed and arrives through a private
 * registry's payload, so a checkout without it reports the file that is missing instead of
 * throwing; the tests that need it skip with that name. The theming package does not depend on
 * either package: they are found from `apps/academorix/console`.
 */
export function installedStylesheets() {
  return {
    heroui: find(
      () => consoleRequire.resolve("@heroui/styles/package.json"),
      "dist/heroui.min.css",
      "@heroui/styles/dist/heroui.min.css",
    ),
    // `@heroui-pro/react/css` is dist/css/index.css; the compiled whole sits beside the css folder.
    pro: find(
      () => consoleRequire.resolve("@heroui-pro/react/css"),
      "../heroui-pro.min.css",
      "@heroui-pro/react/dist/heroui-pro.min.css",
    ),
  };
}

/** `@tailwindcss/node` (the console's Tailwind), or the name of what is missing. */
export function tailwindNode(): { ok: true; path: string } | { ok: false; missing: string } {
  try {
    const viteEntry = consoleRequire.resolve("@tailwindcss/vite");
    return { ok: true, path: createRequire(viteEntry).resolve("@tailwindcss/node") };
  } catch {
    return {
      ok: false,
      missing: "@tailwindcss/node (a dependency of @tailwindcss/vite in apps/academorix/console)",
    };
  }
}

export function versionOf(pkg: string): string {
  return (
    JSON.parse(readFileSync(consoleRequire.resolve(`${pkg}/package.json`), "utf8")) as {
      version: string;
    }
  ).version;
}

/** Split a selector list at top-level commas (not inside parentheses or brackets). */
export function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    if (ch === "," && depth === 0) {
      out.push(current.trim());
      current = "";
    } else current += ch;
  }
  out.push(current.trim());
  return out.filter(Boolean);
}

/** One spelling for a selector: no whitespace, no quotes (the minifier and Tailwind disagree on both). */
export const normaliseSelector = (s: string): string => s.replace(/\s+/g, "").replaceAll('"', "");

/**
 * Flatten a minified, un-nested stylesheet (what `heroui.min.css` is, and what Tailwind's `optimize`
 * returns) into rules, keeping the at-rules around each. Keyframes and font faces are left out.
 */
export function parseRules(source: string, context: readonly string[] = []): CssRule[] {
  const css = context.length ? source : source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];
  let start = 0;
  let parens = 0;
  let quote: string | null = null;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]!;
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") parens++;
    else if (ch === ")") parens--;
    else if (ch === ";" && parens === 0) start = i + 1;
    else if (ch === "{" && parens === 0) {
      let depth = 1;
      let j = i + 1;
      let q: string | null = null;
      while (j < css.length && depth > 0) {
        const c = css[j]!;
        if (q) {
          if (c === "\\") j++;
          else if (c === q) q = null;
        } else if (c === '"' || c === "'") q = c;
        else if (c === "{") depth++;
        else if (c === "}") depth--;
        j++;
      }
      const head = css.slice(start, i).trim();
      const body = css.slice(i + 1, j - 1);
      if (head.startsWith("@")) {
        if (/^@(layer|media|supports|container)/.test(head))
          rules.push(...parseRules(body, [...context, head]));
      } else rules.push({ context, selector: head, body });
      i = j - 1;
      start = j;
    }
  }
  return rules;
}

const RADIUS_DECLARATION = /(border(?:-[a-z]+)*-radius)\s*:\s*([^;}]+)/g;

export interface RadiusDeclaration {
  readonly selector: string;
  /** `radius` for `border-radius`, else the corner (`start-start`, `top-left` …). */
  readonly corner: string;
  readonly value: string;
  readonly context: readonly string[];
}

/** Every radius declaration, one per selector of the list and per corner, in source order. */
export function radiusDeclarations(rules: readonly CssRule[]): RadiusDeclaration[] {
  const out: RadiusDeclaration[] = [];
  for (const rule of rules)
    for (const m of rule.body.matchAll(RADIUS_DECLARATION)) {
      const corner = m[1]!.replace(/^border-/, "").replace(/-radius$/, "");
      for (const selector of splitSelectors(rule.selector))
        out.push({ selector, corner, value: m[2]!.trim(), context: rule.context });
    }
  return out;
}

/** A value that draws no corner of its own: a square edge, or whatever the parent draws. */
export const isNeutralRadius = (value: string): boolean => value === "0" || value === "inherit";
