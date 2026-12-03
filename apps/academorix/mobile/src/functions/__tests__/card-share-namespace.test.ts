import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

import { MOBILE_CATALOGS } from "../catalogs.function";

/*
 * The phone's `card.share` locale namespace (ACA-3070 mechanism; ACA-3607). New phone words live
 * in `assets/lang/<locale>/card.share.json` (nested by path), never in the shared flat catalogue,
 * and the phone's catalogue loader (src/functions/phone-namespaces.function.ts) puts them under their prefix.
 * A key the legal detector lists in legal-fallback.keys (ACA-2987, fail-closed) is in the approved
 * catalogues only (en, ar): elsewhere it is absent, so the phone shows the approved English, marked.
 */

const app = join(__dirname, "..", "..", "..");
const repo = join(app, "..", "..", "..");
const FILE = "card.share.json";
const PREFIX = "mobile.cardShare";
const read = (p: string): unknown => JSON.parse(readFileSync(p, "utf8"));
const flat = (v: unknown, prefix: string, out: Record<string, string> = {}) => {
  if (typeof v === "string") out[prefix] = v;
  else for (const [k, x] of Object.entries(v as object)) flat(x, `${prefix}.${k}`, out);
  return out;
};
const placeholders = (m: string): string[] =>
  [...new Set([...m.matchAll(/\{\s*(\w+)\s*[,}]/g)].map((x) => x[1]!))].sort();

const en = flat(read(join(app, "assets", "lang", "en", FILE)), PREFIX);
const keysFile = readFileSync(
  join(repo, "packages", "figentra", "i18n", "legal-fallback.keys"),
  "utf8",
);
const approved = (/^# approved: (.+)$/m.exec(keysFile)?.[1] ?? "").split(" ");
const legal = new Set(
  keysFile
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith(`${PREFIX}.`)),
);
/** The keys a catalogue carries: all of English's, less the legal ones where it is not approved. */
const expectedKeys = (code: string): string[] =>
  Object.keys(en)
    .filter((k) => approved.includes(code) || !legal.has(k))
    .sort();
const catalogs = [
  ...new Set(ACADEMORIX_LOCALES.codes.map((c) => ACADEMORIX_LOCALES.get(c).catalog)),
];

describe("the phone's card.share namespace (ACA-3607)", () => {
  it("has a file for every catalogue, with English's keys and placeholders", () => {
    const langs = readdirSync(join(app, "assets", "lang")).sort();
    for (const code of catalogs) {
      expect(langs, code).toContain(code);
      const words = flat(read(join(app, "assets", "lang", code, FILE)), PREFIX);
      expect(Object.keys(words).sort(), code).toEqual(expectedKeys(code));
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

  it("the legal keys are listed and only the approved catalogues carry them", () => {
    expect(approved).toEqual(expect.arrayContaining(["en", "ar"]));
    expect([...legal].sort()).toEqual(
      ["mobile.cardShare.checks.label", "mobile.cardShare.checks.noPicture"].sort(),
    );
    for (const code of catalogs) {
      const catalog = MOBILE_CATALOGS[code as keyof typeof MOBILE_CATALOGS] as Record<
        string,
        string
      >;
      for (const k of legal) {
        expect(catalog[k] !== undefined, `${code} ${k}`).toBe(approved.includes(code));
      }
    }
  });

  it("no word is in the shared flat catalogue", () => {
    const shared = read(join(repo, "packages", "figentra", "i18n", "assets", "lang", "en.json"));
    expect(Object.keys(shared as object).filter((k) => k.startsWith(`${PREFIX}.`))).toEqual([]);
  });
});
