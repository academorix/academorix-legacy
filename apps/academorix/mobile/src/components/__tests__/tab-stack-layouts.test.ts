import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/*
 * The tab-stack layouts built with makeTabStack are plain data, so their shape is checked here from
 * the files themselves (standing replacement for the one-off equivalence script of the sweep): every
 * screen name is a route that exists next to the layout, no name repeats, every title key is in the
 * catalogue, and the layout is the factory's default export.
 */
const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "app");
const LOCALE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "packages",
  "figentra",
  "i18n",
  "assets",
  "lang",
  "en.json",
);
const EN = JSON.parse(readFileSync(LOCALE, "utf8")) as Record<string, string>;

/** Every `app/<persona>/(<tab>)/_layout.tsx` that calls makeTabStack. */
function layouts(): { file: string; dir: string; text: string }[] {
  const out: { file: string; dir: string; text: string }[] = [];
  for (const persona of readdirSync(APP, { withFileTypes: true })) {
    if (!persona.isDirectory()) continue;
    for (const tab of readdirSync(join(APP, persona.name), { withFileTypes: true })) {
      if (!tab.isDirectory() || !tab.name.startsWith("(")) continue;
      const dir = join(APP, persona.name, tab.name);
      const file = join(dir, "_layout.tsx");
      if (!existsSync(file)) continue;
      const text = readFileSync(file, "utf8");
      if (text.includes("makeTabStack("))
        out.push({ file: `${persona.name}/${tab.name}`, dir, text });
    }
  }
  return out;
}

const found = layouts();

describe("makeTabStack layouts", () => {
  it("finds the converted layouts", () => {
    expect(found.length).toBeGreaterThanOrEqual(19);
  });

  for (const l of found) {
    describe(`${l.file}`, () => {
      const names = [...l.text.matchAll(/name:\s*"([^"]+)"/g)].map((m) => m[1] as string);
      const titles = [...l.text.matchAll(/title:\s*"([^"]+)"/g)].map((m) => m[1] as string);

      it("is the factory's default export", () => {
        expect(l.text).toMatch(/export default makeTabStack\(/);
      });

      it("has at least one screen and no repeated name", () => {
        expect(names.length).toBeGreaterThan(0);
        expect(new Set(names).size).toBe(names.length);
      });

      it("names routes that exist next to the layout", () => {
        for (const name of names) {
          const exists = [`${name}.tsx`, join(name, "index.tsx")].some((p) =>
            existsSync(join(l.dir, p)),
          );
          expect(exists, `${l.file}: no route file for "${name}"`).toBe(true);
        }
      });

      it("uses title keys that are in the catalogue", () => {
        for (const key of titles) expect(EN[key], `${l.file}: ${key}`).toBeTypeOf("string");
      });
    });
  }
});
