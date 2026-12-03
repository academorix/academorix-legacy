import { existsSync, readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_CATALOGS } from "@academorix/i18n/definitions";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

import { loadedCatalogs, MOBILE_CATALOGS } from "../catalogs.function";

/** A namespace file's leaves under `prefix.`, as the phone's loader adds them. */
const flat = (v: unknown, prefix: string, out: Record<string, string> = {}) => {
  if (typeof v === "string") out[prefix] = v;
  else for (const [k, x] of Object.entries(v as object)) flat(x, `${prefix}.${k}`, out);
  return out;
};

/**
 * The phone's own namespaces (file, dotted prefix): `community.phone` (ACA-3163, en + ar only),
 * `medical` (ACA-3195), `medical.access` (ACA-3500), `card.share` (ACA-3607), `video.phone` (ACA-3996).
 */
const PHONE_NAMESPACES = [
  ["community.phone.json", "mobile.community"],
  ["medical.json", "mobile.medicalCard"],
  ["medical.access.json", "mobile.medicalAccess"],
  ["card.share.json", "mobile.cardShare"],
  ["video.phone.json", "mobile.video"],
] as const;

/** The phone's own namespace words under their dotted keys, read from the files a language has. */
const phoneWords = (code: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [name, prefix] of PHONE_NAMESPACES) {
    const file = join(__dirname, "..", "..", "..", "assets", "lang", code, name);
    if (!existsSync(file)) continue;
    flat(JSON.parse(readFileSync(file, "utf8")), prefix, out);
  }
  return out;
};

// ACA-2070: the phone builds English at start-up and every other catalogue only when it is read.
describe("per-language catalogues on the phone", () => {
  it("offers every catalogue of the package, English built up front", () => {
    expect(Object.keys(MOBILE_CATALOGS).sort()).toEqual(Object.keys(ACADEMORIX_CATALOGS).sort());
    expect([...loadedCatalogs]).toEqual(["en"]);
    // The package's text plus the phone's own namespace words, nothing else.
    expect(MOBILE_CATALOGS.en).toEqual({ ...ACADEMORIX_CATALOGS.en, ...phoneWords("en") });
  });

  it("builds a language on its first read, once, with the package's text", () => {
    expect(loadedCatalogs.has("hi")).toBe(false);
    const hi = MOBILE_CATALOGS.hi;
    expect(loadedCatalogs.has("hi")).toBe(true);
    expect(MOBILE_CATALOGS.hi).toBe(hi);
    expect(hi).toEqual({ ...ACADEMORIX_CATALOGS.hi, ...phoneWords("hi") });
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
