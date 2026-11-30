/*
 * Z6: the academy-font rules, resolved as a browser would (specificity, then source order) for an
 * Arabic page and a Latin-only face. Reads the generated assets/css/roles.css, not the generator's text.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  fileURLToPath(new URL("../assets/css/roles.css", import.meta.url)),
  "utf8",
);

interface Rule {
  parts: string[];
  decls: Map<string, string>;
  order: number;
}

/** Top-level rules whose selector is only `:root`, `[data-academy-font="x"]` and `:lang(xx)`. */
function fontRules(): Rule[] {
  const rules: Rule[] = [];
  const re = /^(:root[^\s{,]*)\s*\{([^{}]*)\}/gm;
  let m: RegExpExecArray | null;
  let order = 0;
  while ((m = re.exec(css))) {
    const parts = m[1]!.match(/:root|\[data-academy-font="[^"]*"\]|:lang\([a-z-]+\)/g) ?? [];
    if (parts.join("") !== m[1]) continue;
    const decls = new Map<string, string>();
    for (const d of m[2]!.split(";")) {
      const i = d.indexOf(":");
      if (i > 0) decls.set(d.slice(0, i).trim(), d.slice(i + 1).trim());
    }
    rules.push({ parts, decls, order: order++ });
  }
  return rules;
}

/** Each part is one pseudo-class or attribute selector: (0,1,0) apiece. */
const specificity = (r: Rule) => r.parts.length;

function resolve(name: string, page: { lang: string; font: string | null }): string | undefined {
  let best: Rule | undefined;
  for (const r of fontRules()) {
    if (!r.decls.has(name)) continue;
    const matches = r.parts.every((p) => {
      if (p === ":root") return true;
      if (p.startsWith(":lang(")) return p === `:lang(${page.lang})`;
      return page.font !== null && p === `[data-academy-font="${page.font}"]`;
    });
    if (!matches) continue;
    if (
      !best ||
      specificity(r) > specificity(best) ||
      (specificity(r) === specificity(best) && r.order > best.order)
    )
      best = r;
  }
  return best?.decls.get(name);
}

describe("academy font cascade (Z6)", () => {
  it("finds the font rules", () => {
    expect(fontRules().length).toBeGreaterThan(4);
  });

  it("an Arabic page with a Latin-only face resolves to the Arabic stack, not the face", () => {
    const base = resolve("--font-sans", { lang: "ar", font: null })!;
    expect(base.startsWith('"Tajawal"')).toBe(true);
    // barlow has no Arabic: its own :lang(ar) rule must win over its id rule.
    const sans = resolve("--font-sans", { lang: "ar", font: "barlow" })!;
    expect(sans.startsWith('"Tajawal"')).toBe(true);
    expect(sans.startsWith('"Barlow"')).toBe(false);
    const display = resolve("--font-display", { lang: "ar", font: "barlow" })!;
    expect(display.startsWith('"Changa"')).toBe(true);
  });

  it("an English page with that face leads with the face and keeps Arabic behind it", () => {
    const sans = resolve("--font-sans", { lang: "en", font: "geist" })!;
    expect(sans.startsWith('"Geist"')).toBe(true);
    expect(sans).toContain('"Tajawal"');
  });

  it("a face with Arabic leads the Arabic page with itself", () => {
    const sans = resolve("--font-sans", { lang: "ar", font: "tajawal" })!;
    expect(sans.startsWith('"Tajawal"')).toBe(true);
    const plex = resolve("--font-sans", { lang: "ar", font: "ibm-plex-sans-arabic" })!;
    expect(plex.startsWith('"IBM Plex Sans Arabic"')).toBe(true);
  });
});
