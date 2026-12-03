import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { MOBILE_CATALOGS } from "../catalogs.function";
import { PHONE_NAMESPACES, phoneModuleWords } from "../module-words.function";

/*
 * The phone's own locale namespaces (ACA-3070 mechanism; `community.phone` first, ACA-3280). Each
 * namespace is declared (gen lists it in the catalogue index for the phone), has the same keys in all
 * fifteen languages, and its words reach every language's catalogue under the dotted keys the
 * screens read; none of them is also in the flat catalogue.
 */

const root = join(__dirname, "..", "..", "..", "..", "..", "..");
const readJson = (rel: string): unknown => JSON.parse(readFileSync(join(root, rel), "utf8"));

interface IndexedNamespace {
  readonly id: string;
  readonly surfaces: readonly string[];
  readonly movedFrom: string | null;
  readonly locales: Readonly<Record<string, { readonly path: string }>>;
}

const index = (
  readJson(".generated/registries/locale-namespaces.json") as {
    namespaces: readonly IndexedNamespace[];
  }
).namespaces;

describe("the phone's own locale namespaces", () => {
  it("are declared for the phone with the prefix the loader uses", () => {
    for (const n of PHONE_NAMESPACES) {
      const row = index.find((x) => x.id === n.id);
      expect(row, n.id).toBeTruthy();
      expect(row?.surfaces).toContain("mobile");
      expect(row?.movedFrom).toBe(n.movedFrom);
      expect(Object.keys(row?.locales ?? {}).sort()).toEqual(Object.keys(n.words).sort());
    }
  });

  it("word every key in every language, into that language's catalogue", () => {
    const catalogs = MOBILE_CATALOGS as unknown as Record<string, Record<string, string>>;
    const english = Object.keys(phoneModuleWords("en")).sort();
    expect(english).toContain("mobile.community.reason.no_photo_consent");
    expect(english).toContain("mobile.community.compose.inItBlocked");
    for (const code of Object.keys(catalogs)) {
      const words = phoneModuleWords(code);
      expect(Object.keys(words).sort(), code).toEqual(english);
      const flat = readJson(`packages/figentra/i18n/assets/lang/${code}.json`) as Record<
        string,
        string
      >;
      for (const [key, word] of Object.entries(words)) {
        expect(word.trim(), `${code} ${key}`).not.toBe("");
        expect(key in flat, `${code} ${key} is also in the flat catalogue`).toBe(false);
        expect(catalogs[code]?.[key], `${code} ${key}`).toBe(word);
      }
    }
  });

  it("keep the {name} argument in every language's warnings", () => {
    for (const code of Object.keys(MOBILE_CATALOGS)) {
      const words = phoneModuleWords(code);
      for (const key of [
        "mobile.community.compose.inItBlocked",
        "mobile.community.compose.inItBlockedVideo",
      ])
        expect(words[key], `${code} ${key}`).toContain("{name}");
    }
  });
});
