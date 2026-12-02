import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import config from "../../../../check.config.json";
import {
  inPart,
  languageOfFile,
  partPath,
  readCatalogue,
  readModuleNamespaces,
  readParts,
  readPartsConfig,
} from "../../../../scripts/catalogue-parts.mjs";
import { duplicateKeys } from "../check";

/*
 * Catalogue parts (ACA-2653 R1): a part is a slice of the catalogue stored per language in assets/lang/<lang>/<part>.json.
 * The move out of the main files kept every key; these tests keep it so: each language has a file for each part, the part
 * holds exactly the keys of its prefixes, the main file holds none of them, no key is in both, and the key count of
 * each language's part is the one the move recorded in assets/lang/parts.json (a key lost or added by hand fails here,
 * with the number to update when the change is on purpose).
 */
const pkg = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const languages = [config.source, ...config.targets, ...config.partialTargets].map((f) => {
  const lang = languageOfFile(f);
  if (!lang) throw new Error(`${f} is not a catalogue path`);
  return lang;
});
const { parts } = readPartsConfig(pkg);

/** A value the data must hold: the test fails with what was missing instead of asserting it away. */
function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} is missing`);
  return value;
}

describe("assets/lang/parts.json", () => {
  it("lists the venue part and the languages the check lists, no more", () => {
    expect(Object.keys(parts)).toEqual(["venue"]);
    expect(languages).toHaveLength(15);
    expect(Object.keys(must(parts.venue, "the venue part").keys).sort()).toEqual(
      [...languages].sort(),
    );
  });
});

for (const [name, spec] of Object.entries(parts))
  describe(`the ${name} part`, () => {
    it.each(languages)("%s: a file exists with the recorded key count", (lang) => {
      expect(existsSync(partPath(pkg, lang, name))).toBe(true);
      const keys = Object.keys(must(readParts(pkg, lang)[name], `${lang} ${name} part`));
      expect(keys.length).toBe(spec.keys[lang]);
    });

    it.each(languages)(
      "%s: the part holds only its keys, the main file none, nothing twice",
      (lang) => {
        const part = must(readParts(pkg, lang)[name], `${lang} ${name} part`);
        const main: Record<string, string> = JSON.parse(
          readFileSync(join(pkg, "assets", "lang", `${lang}.json`), "utf8"),
        );
        for (const key of Object.keys(part)) {
          expect(inPart(key, spec), `${key} is not a ${name} key`).toBe(true);
          expect(key in main, `${key} is in both files`).toBe(false);
        }
        expect(Object.keys(main).filter((k) => inPart(k, spec))).toEqual([]);
        expect(duplicateKeys(readFileSync(partPath(pkg, lang, name), "utf8"))).toEqual([]);
      },
    );

    it.each(languages)("%s: the whole catalogue is the main file and the part", (lang) => {
      const main = Object.keys(
        JSON.parse(readFileSync(join(pkg, "assets", "lang", `${lang}.json`), "utf8")),
      ).length;
      // Plus the words modules moved into their own locale namespaces, back under their old keys
      // (ACA-3070: readCatalogue adds them; they are in neither the main file nor a part).
      const moved = Object.keys(readModuleNamespaces(pkg, lang)).length;
      expect(Object.keys(readCatalogue(pkg, lang)).length).toBe(
        main + must(spec.keys[lang], `${lang} recorded count`) + moved,
      );
    });

    it("a language that has a venue key has the same keys as English (the part is not partial by accident)", () => {
      const en = Object.keys(must(readParts(pkg, "en")[name], `en ${name} part`));
      for (const lang of ["ar", "ru", "fr", "es", "pt-BR", "hi", "ur"])
        expect(
          Object.keys(must(readParts(pkg, lang)[name], `${lang} ${name} part`)).sort(),
          lang,
        ).toEqual([...en].sort());
    });
  });

/* The move script, on a small package of its own: count before = count after, or nothing is written. */
const tmp = mkdtempSync(join(tmpdir(), "i18n-move-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function fakePackage(name: string, files: Record<string, unknown>) {
  const root = join(tmp, name);
  for (const dir of ["scripts", "assets/lang"]) mkdirSync(join(root, dir), { recursive: true });
  for (const f of ["move-part.mjs", "catalogue-parts.mjs"])
    copyFileSync(join(pkg, "scripts", f), join(root, "scripts", f));
  const write = (rel: string, value: unknown) =>
    writeFileSync(join(root, rel), `${JSON.stringify(value, null, 2)}\n`);
  write("check.config.json", { source: "assets/lang/en.json", targets: ["assets/lang/ar.json"] });
  write("assets/lang/parts.json", { parts: { p: { prefixes: ["x.part"], keys: {} } } });
  for (const [rel, value] of Object.entries(files)) write(rel, value);
  return root;
}
const move = (root: string, ...args: string[]) =>
  spawnSync(process.execPath, [join(root, "scripts", "move-part.mjs"), "p", ...args], {
    encoding: "utf8",
  });
const readJson = (root: string, rel: string) => JSON.parse(readFileSync(join(root, rel), "utf8"));

describe("scripts/move-part.mjs", () => {
  const en = { "x.keep": "Keep", "x.part.a": "A", "x.partial": "B", "y.other": "Other" };
  const ar = { "x.keep": "ابقِ", "x.part.a": "ا", "y.other": "آخر" };

  it("a dry run prints the counts and writes nothing", () => {
    const root = fakePackage("dry", { "assets/lang/en.json": en, "assets/lang/ar.json": ar });
    const r = move(root);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("en: 4 keys → 2 in the main file + 2 in the part");
    expect(r.stdout).toContain("ar: 3 keys → 2 in the main file + 1 in the part");
    expect(existsSync(join(root, "assets", "lang", "en", "p.json"))).toBe(false);
  });

  it("moves the keys, keeps count before = count after, and records the counts", () => {
    const root = fakePackage("write", { "assets/lang/en.json": en, "assets/lang/ar.json": ar });
    const r = move(root, "--write");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("count before = count after for all 2 languages");
    expect(readJson(root, "assets/lang/en/p.json")).toEqual({ "x.part.a": "A", "x.partial": "B" });
    expect(readJson(root, "assets/lang/en.json")).toEqual({ "x.keep": "Keep", "y.other": "Other" });
    expect(readJson(root, "assets/lang/ar/p.json")).toEqual({ "x.part.a": "ا" });
    expect(readJson(root, "assets/lang/parts.json").parts.p.keys).toEqual({ en: 2, ar: 1 });
    // Run again: already moved, nothing changes.
    const again = move(root, "--write");
    expect(again.status).toBe(0);
    expect(again.stdout).toContain("already moved");
    expect(readJson(root, "assets/lang/en.json")).toEqual({ "x.keep": "Keep", "y.other": "Other" });
  });

  it("refuses a main file that is not in the canonical format, and writes nothing for any language", () => {
    const root = fakePackage("format", { "assets/lang/en.json": en, "assets/lang/ar.json": ar });
    writeFileSync(join(root, "assets", "lang", "ar.json"), JSON.stringify(ar));
    const r = move(root, "--write");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("not in the canonical format");
    expect(existsSync(join(root, "assets", "lang", "en", "p.json"))).toBe(false);
    expect(readJson(root, "assets/lang/en.json")).toEqual(en);
  });
});
