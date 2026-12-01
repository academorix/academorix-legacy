import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * assets/css/site/*.css: parts of the academy sites' kit kept in the library (ACA-989 the small, flat and
 * disabled buttons; ACA-991 the compound text field). Hand-written like controls.css; the site's
 * apps/sites/renderer/scripts/build-css.mjs inlines each sheet where its styles/v3 source imports it. Every
 * sheet is reachable through the package's exports, styles only inside the site root `.ax` and draws
 * with tokens (no colour written as a literal), so the library never leaks the site's look onto the
 * console or Ops and a theme change reaches the site's parts.
 */

const dir = new URL("../assets/css/site/", import.meta.url);
const sheets = readdirSync(dir)
  .filter((f) => f.endsWith(".css"))
  .sort();
const read = (f: string) => readFileSync(new URL(f, dir), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  exports: Record<string, unknown>;
};

/** Splits on commas outside brackets and quotes (`:is(a, b)` is one selector). */
function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      out.push(text.slice(from, i));
      from = i + 1;
    }
  }
  out.push(text.slice(from));
  return out.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** `{ selectors, body }` of each rule (the sheets hold plain rules, no at-rule). */
function rules(css: string) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    prelude: m[1]!.trim(),
    selectors: splitTop(m[1]!),
    body: m[2]!,
  }));
}

describe("assets/css/site: the site's kit parts kept in the library", () => {
  it("holds the moved parts", () => {
    expect(sheets).toEqual(
      expect.arrayContaining([
        "button-disabled.css",
        "button-flat.css",
        "button-small.css",
        "field-error.css",
        "field-invalid.css",
        "field.css",
      ]),
    );
  });

  it("is exported as @academorix/theming/site/*", () => {
    expect(pkg.exports["./site/*"]).toBe("./assets/css/site/*");
  });

  it.each(sheets)("%s styles only inside the site root .ax", (sheet) => {
    const found = rules(read(sheet));
    expect(found.length).toBeGreaterThan(0);
    for (const r of found) {
      expect(r.prelude.startsWith("@"), `${sheet}: no at-rule (${r.prelude})`).toBe(false);
      for (const s of r.selectors) expect(s, `${sheet}: ${s}`).toMatch(/^\.ax[\s.:[]/);
    }
  });

  it.each(sheets)("%s draws with tokens, never a colour literal", (sheet) => {
    const literal = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\(/i;
    for (const r of rules(read(sheet)))
      expect(r.body, `${sheet}: ${r.prelude}`).not.toMatch(literal);
  });
});
