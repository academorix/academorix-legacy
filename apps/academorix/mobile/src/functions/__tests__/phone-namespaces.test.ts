import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

import { MOBILE_CATALOGS } from "../catalogs.function";

/*
 * The phone's own locale namespaces (ACA-3070 mechanism; ACA-3195 adds `medical`). New phone words
 * live in `assets/lang/<locale>/<id>.json`, never in the shared flat catalogue, and the phone's
 * catalogue loader (src/functions/phone-namespaces.function.ts) puts them under their dotted prefix.
 */

const app = join(__dirname, "..", "..", "..");
const repo = join(app, "..", "..", "..");
const read = (p: string): Record<string, string> =>
  JSON.parse(readFileSync(p, "utf8")) as Record<string, string>;
const placeholders = (m: string): string[] =>
  [...new Set([...m.matchAll(/\{\s*(\w+)\s*[,}]/g)].map((x) => x[1]!))].sort();

const PREFIX = "mobile.medicalCard";
const en = read(join(app, "assets", "lang", "en", "medical.json"));
const catalogs = [
  ...new Set(ACADEMORIX_LOCALES.codes.map((c) => ACADEMORIX_LOCALES.get(c).catalog)),
];

describe("the phone's medical namespace (ACA-3195)", () => {
  it("has a file for every catalogue, with English's keys and placeholders", () => {
    const langs = readdirSync(join(app, "assets", "lang")).sort();
    for (const code of catalogs) {
      expect(langs, code).toContain(code);
      const words = read(join(app, "assets", "lang", code, "medical.json"));
      expect(Object.keys(words).sort(), code).toEqual(Object.keys(en).sort());
      for (const [k, v] of Object.entries(words)) {
        expect(v.trim(), `${code} ${k}`).not.toBe("");
        expect(placeholders(v), `${code} ${k}`).toEqual(placeholders(en[k]!));
      }
    }
  });

  it("every word resolves on the phone, in its own language", () => {
    for (const code of catalogs) {
      const words = read(join(app, "assets", "lang", code, "medical.json"));
      const catalog = MOBILE_CATALOGS[code as keyof typeof MOBILE_CATALOGS] as Record<
        string,
        string
      >;
      for (const [k, v] of Object.entries(words)) expect(catalog[`${PREFIX}.${k}`], code).toBe(v);
    }
  });

  it("no word is in the shared flat catalogue", () => {
    const flat = read(join(repo, "packages", "figentra", "i18n", "assets", "lang", "en.json"));
    expect(Object.keys(flat).filter((k) => k.startsWith(`${PREFIX}.`))).toEqual([]);
  });
});
