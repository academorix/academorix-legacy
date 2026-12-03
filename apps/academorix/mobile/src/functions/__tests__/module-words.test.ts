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

/** One word of a language's catalogue, read without a cast: the string there, or undefined. */
function catalogWord(code: string, key: string): string | undefined {
  const catalog: unknown = Reflect.get(MOBILE_CATALOGS, code);
  if (!catalog || typeof catalog !== "object") return undefined;
  const word: unknown = Reflect.get(catalog, key);
  return typeof word === "string" ? word : undefined;
}

/** A JSON object (not null, not an array). */
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** One row of the catalogue index, checked field by field. */
function isIndexedNamespace(value: unknown): value is IndexedNamespace {
  if (!isRecord(value)) return false;
  const { id, surfaces, movedFrom, locales } = value;
  return (
    typeof id === "string" &&
    Array.isArray(surfaces) &&
    surfaces.every((s) => typeof s === "string") &&
    (movedFrom === null || typeof movedFrom === "string") &&
    isRecord(locales) &&
    Object.values(locales).every((l) => isRecord(l) && typeof l.path === "string")
  );
}

/** The catalogue index gen writes, read without a cast: every row must have the index's shape. */
function readIndex(): readonly IndexedNamespace[] {
  const raw = readJson(".generated/registries/locale-namespaces.json");
  const list: unknown = isRecord(raw) ? raw.namespaces : undefined;
  if (!Array.isArray(list)) throw new Error("locale-namespaces.json has no namespaces list");
  const rows = list.filter(isIndexedNamespace);
  if (rows.length !== list.length) throw new Error("locale-namespaces.json has a malformed row");
  return rows;
}

const index = readIndex();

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
    const english = Object.keys(phoneModuleWords("en")).sort();
    expect(english).toContain("mobile.community.reason.no_photo_consent");
    expect(english).toContain("mobile.community.compose.inItBlocked");
    expect(english).toContain("mobile.community.compose.library.photoYesTitle");
    for (const code of Object.keys(MOBILE_CATALOGS)) {
      const words = phoneModuleWords(code);
      expect(Object.keys(words).sort(), code).toEqual(english);
      const flat = readJson(`packages/figentra/i18n/assets/lang/${code}.json`);
      for (const [key, word] of Object.entries(words)) {
        expect(word.trim(), `${code} ${key}`).not.toBe("");
        expect(
          !!flat && typeof flat === "object" && Object.hasOwn(flat, key),
          `${code} ${key} is also in the flat catalogue`,
        ).toBe(false);
        expect(catalogWord(code, key), `${code} ${key}`).toBe(word);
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
      expect(words["mobile.community.compose.library.item"], code).toContain("{date}");
    }
  });
});
