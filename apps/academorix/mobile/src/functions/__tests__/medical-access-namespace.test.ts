import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

import { MOBILE_CATALOGS } from "../catalogs.function";

/*
 * The phone's `medical.access` locale namespace (ACA-3070 mechanism; ACA-3500). New phone words live
 * in `assets/lang/<locale>/medical.access.json` (nested by path), never in the shared flat catalogue,
 * and the phone's catalogue loader (src/functions/phone-namespaces.function.ts) puts them under their prefix.
 */

const app = join(__dirname, "..", "..", "..");
const repo = join(app, "..", "..", "..");
const FILE = "medical.access.json";
const PREFIX = "mobile.medicalAccess";
const read = (p: string): unknown => JSON.parse(readFileSync(p, "utf8"));
const flat = (v: unknown, prefix: string, out: Record<string, string> = {}) => {
  if (typeof v === "string") out[prefix] = v;
  else for (const [k, x] of Object.entries(v as object)) flat(x, `${prefix}.${k}`, out);
  return out;
};
const placeholders = (m: string): string[] =>
  [...new Set([...m.matchAll(/\{\s*(\w+)\s*[,}]/g)].map((x) => x[1]!))].sort();

const en = flat(read(join(app, "assets", "lang", "en", FILE)), PREFIX);
const catalogs = [
  ...new Set(ACADEMORIX_LOCALES.codes.map((c) => ACADEMORIX_LOCALES.get(c).catalog)),
];

describe("the phone's medical.access namespace (ACA-3500)", () => {
  it("has a file for every catalogue, with English's keys and placeholders", () => {
    const langs = readdirSync(join(app, "assets", "lang")).sort();
    for (const code of catalogs) {
      expect(langs, code).toContain(code);
      const words = flat(read(join(app, "assets", "lang", code, FILE)), PREFIX);
      expect(Object.keys(words).sort(), code).toEqual(Object.keys(en).sort());
      for (const [k, v] of Object.entries(words)) {
        expect(v.trim(), `${code} ${k}`).not.toBe("");
        expect(placeholders(v), `${code} ${k}`).toEqual(placeholders(en[k]!));
      }
    }
  });

  it("every word resolves on the phone, in its own language", () => {
    for (const code of catalogs) {
      const words = flat(read(join(app, "assets", "lang", code, FILE)), PREFIX);
      const catalog = MOBILE_CATALOGS[code as keyof typeof MOBILE_CATALOGS] as Record<
        string,
        string
      >;
      for (const [k, v] of Object.entries(words)) expect(catalog[k], `${code} ${k}`).toBe(v);
    }
  });

  it("no word is in the shared flat catalogue", () => {
    const shared = read(join(repo, "packages", "figentra", "i18n", "assets", "lang", "en.json"));
    expect(Object.keys(shared as object).filter((k) => k.startsWith(`${PREFIX}.`))).toEqual([]);
  });
});
