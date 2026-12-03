import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_CATALOGS } from "@academorix/i18n/definitions";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

import { loadedCatalogs, MOBILE_CATALOGS } from "../catalogs.function";
import { withPhoneWords } from "../phone-namespaces.function";

// ACA-2070: the phone builds English at start-up and every other catalogue only when it is read.
describe("per-language catalogues on the phone", () => {
  it("offers every catalogue of the package, English built up front", () => {
    expect(Object.keys(MOBILE_CATALOGS).sort()).toEqual(Object.keys(ACADEMORIX_CATALOGS).sort());
    expect([...loadedCatalogs]).toEqual(["en"]);
    // The package's text plus the phone's own module namespaces under their old keys (ACA-3070).
    expect(MOBILE_CATALOGS.en).toEqual(withPhoneWords("en", ACADEMORIX_CATALOGS.en));
  });

  it("builds a language on its first read, once, with the package's text", () => {
    expect(loadedCatalogs.has("hi")).toBe(false);
    const hi = MOBILE_CATALOGS.hi;
    expect(loadedCatalogs.has("hi")).toBe(true);
    expect(MOBILE_CATALOGS.hi).toBe(hi);
    expect(hi).toEqual(withPhoneWords("hi", ACADEMORIX_CATALOGS.hi));
    // reading Hindi built nothing else
    expect([...loadedCatalogs].sort()).toEqual(["en", "hi"]);
  });

  it("has a catalogue for every language a member can choose", () => {
    for (const code of ACADEMORIX_LOCALES.codes) {
      const catalog = ACADEMORIX_LOCALES.get(code).catalog;
      expect(Object.keys(MOBILE_CATALOGS), code).toContain(catalog);
    }
  });
});

describe("no screen pulls in all fifteen catalogues", () => {
  const root = join(__dirname, "..", "..", "..");
  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p);
    }
  };
  for (const d of ["src"]) walk(join(root, d));

  it("imports from @academorix/i18n/definitions are type-only", () => {
    const valueImport = /import\s+(?!type\s)[^;]*?from\s+"@academorix\/i18n\/definitions";/s;
    expect(files.filter((f) => valueImport.test(readFileSync(f, "utf8")))).toEqual([]);
  });
});
