/**
 * The public locale namespaces (ACA-3070; ADR 0084 section 10.3, ADR 0085 section 5.3).
 *
 * `./definitions/public` must list exactly the catalogue index's public namespaces, with every language
 * file the index names, and give the moved words back under their old dotted keys in every catalogue
 * (`ACADEMORIX_CATALOGS`), while the flat catalogues hold none of them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ACADEMORIX_CATALOGS } from "../definitions";
import {
  flattenUnder,
  PUBLIC_NAMESPACES,
  publicWords,
  withPublicCatalogs,
  withPublicWords,
} from "../definitions/public";

const ROOT = fileURLToPath(new URL("../../../../../../", import.meta.url));
const readJson = (rel: string): unknown => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));

interface IndexedNamespace {
  id: string;
  visibility: string;
  movedFrom: string | null;
  locales: Record<string, { path: string }>;
}
const index = readJson(".generated/registries/locale-namespaces.json") as {
  namespaces: IndexedNamespace[];
};
const publicInIndex = index.namespaces.filter((n) => n.visibility === "public");

/** The seven promo2-wb keys ACA-3070 moved, by their old dotted names. */
const MOVED = [
  "error.code.safety_pickup_code_no_longer_valid",
  "error.code.safety_pickup_check_unavailable",
  "error.code.safety_pickup_code_not_allowed",
  "error.code.safety_pickup_code_unavailable",
  "error.code.safety_consent_age_unreadable",
  "error.code.wearables_consent_age_unreadable",
  "common.translationPendingReview",
] as const;

/** Every language's words of the public namespaces under their old keys, read from the files on disk. */
const onDisk = (code: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const n of publicInIndex) {
    const file = n.locales[code]?.path;
    if (file && n.movedFrom) flattenUnder(readJson(file), n.movedFrom, out);
  }
  return out;
};

describe("the public locale namespaces", () => {
  it("are exactly the index's public namespaces: errors and common", () => {
    const listed = PUBLIC_NAMESPACES.map((n) => `${n.id} ${n.movedFrom}`);
    expect(listed).toEqual(publicInIndex.map((n) => `${n.id} ${n.movedFrom}`));
    expect(listed).toEqual(["academorix.errors error.code", "platform.common common"]);
  });

  it("carry every language file the index names, word for word", () => {
    for (const n of PUBLIC_NAMESPACES) {
      const indexed = publicInIndex.find((x) => x.id === n.id);
      expect(Object.keys(n.words).sort(), n.id).toEqual(Object.keys(indexed?.locales ?? {}).sort());
      for (const [code, info] of Object.entries(indexed?.locales ?? {}))
        expect(n.words[code], `${n.id} ${code}`).toEqual(readJson(info.path));
    }
  });

  it("the seven moved keys left every flat catalogue and resolve in every catalogue", () => {
    const catalogs: Record<string, Record<string, string>> = ACADEMORIX_CATALOGS;
    expect(Object.keys(catalogs)).toHaveLength(15);
    for (const code of Object.keys(catalogs)) {
      const flat = readJson(`packages/figentra/i18n/assets/lang/${code}.json`) as object;
      const words = onDisk(code);
      for (const key of MOVED) {
        expect(key in flat, `${code} ${key} is still in the flat catalogue`).toBe(false);
        expect(words[key], `${code} ${key} has no namespace entry`).toBeTruthy();
        expect(catalogs[code]?.[key], `${code} ${key}`).toBe(words[key]);
      }
    }
  });

  it("builds a language's words once and never changes the flat catalogue", () => {
    expect(publicWords("ar")).toBe(publicWords("ar"));
    expect(publicWords("xx")).toEqual({});
    const flat = { "a.b": "A" };
    const merged = withPublicWords("en", flat);
    expect(flat).toEqual({ "a.b": "A" });
    expect(merged["a.b" as keyof typeof merged]).toBe("A");
    expect(Object.keys(merged)).toEqual(["a.b", ...Object.keys(publicWords("en"))]);
    const all = withPublicCatalogs({ en: flat, ar: flat });
    expect(Object.keys(all)).toEqual(["en", "ar"]);
    expect(all.ar).toBe(all.ar);
    expect(all.ar).toEqual(withPublicWords("ar", flat));
  });

  it("leaves ACADEMORIX_CATALOGS droppable for a bundle that reads only the locale list", () => {
    // The console takes only `ACADEMORIX_LOCALES` from ../definitions: an unmarked call kept all fifteen
    // flat catalogues in its production bundle (one ~15 MB chunk the PWA precache refused).
    const source = readFileSync(
      fileURLToPath(new URL("../definitions/index.ts", import.meta.url)),
      "utf8",
    );
    expect(source).toMatch(/ACADEMORIX_CATALOGS[\s\S]*= \/\* @__PURE__ \*\/ withPublicCatalogs\(/);
  });
});
