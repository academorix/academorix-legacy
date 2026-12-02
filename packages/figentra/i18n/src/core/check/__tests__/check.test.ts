import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import config from "../../../../check.config.json";
import ru from "../../../../assets/lang/ru.json";
import { readCatalogue, readParts, partPath } from "../../../../scripts/catalogue-parts.mjs";
import {
  compareCatalogs,
  duplicateKeys,
  findHardcodedStrings,
  icuArguments,
  legalTextKeys,
  usedKeys,
} from "../check";
import { parseLegalFallbackKeys } from "../legal-detector";

const pkg = fileURLToPath(new URL("../../../..", import.meta.url));

describe("duplicateKeys", () => {
  it("finds a repeated key that JSON.parse would silently drop", () => {
    expect(duplicateKeys('{"a": "1", "b": "x \\" a", "a": "2"}')).toEqual(["a"]);
  });

  it("scopes keys per object and reports nested paths", () => {
    expect(
      duplicateKeys('{"a": {"x": 1}, "b": {"x": 2, "x": 3}, "c": [{"x": 1}, {"x": 2}]}'),
    ).toEqual(["b.x"]);
  });

  it("passes the shipped catalogs", () => {
    for (const lang of ["en", "ar", "ru"]) {
      expect(
        duplicateKeys(
          readFileSync(new URL(`../../../../assets/lang/${lang}.json`, import.meta.url), "utf8"),
        ),
      ).toEqual([]);
      // ... and their parts (locales/<lang>/<part>.json), which are catalogues too.
      for (const part of Object.keys(readParts(pkg, lang)))
        expect(duplicateKeys(readFileSync(partPath(pkg, lang, part), "utf8"))).toEqual([]);
    }
  });
});

describe("compareCatalogs", () => {
  it("reports missing, extra, mismatched, invalid and untranslated keys", () => {
    const r = compareCatalogs(
      {
        a: "Hello {name}",
        b: "Bye",
        c: "{n, plural, one {# x} other {# xs}}",
        d: "Same",
        e: "Broken {",
      },
      { a: "مرحبًا {user}", c: "{n, plural, other {# س}}", d: "Same", e: "x", z: "stale" },
    );
    expect(r.missing).toEqual(["b"]);
    expect(r.extra).toEqual(["z"]);
    expect(r.argumentMismatch).toEqual([{ key: "a", source: ["name"], target: ["user"] }]);
    expect(r.invalid.map((i) => i.key)).toEqual(["e"]);
    expect(r.untranslated).toEqual(["d"]);
    expect(
      compareCatalogs({ d: "Same" }, { d: "Same" }, { allowIdentical: ["d"] }).untranslated,
    ).toEqual([]);
  });

  it("collects arguments inside plural and select branches", () => {
    expect(icuArguments("{a} {b, select, x {{c}} other {}} {n, plural, other {# {d}}}")).toEqual([
      "a",
      "b",
      "c",
      "d",
      "n",
    ]);
  });

  it("keeps the shipped Arabic catalog complete and argument-compatible", () => {
    // A language is its main file and its parts (scripts/catalogue-parts.mjs).
    const r = compareCatalogs(readCatalogue(pkg, "en"), readCatalogue(pkg, "ar"), {
      allowIdentical: config.allowIdentical,
    });
    expect(r.missing).toEqual([]);
    expect(r.extra).toEqual([]);
    expect(r.argumentMismatch).toEqual([]);
    expect(r.invalid).toEqual([]);
    expect(r.untranslated).toEqual([]);
  });

  it("keeps the shipped Russian catalog complete and argument-compatible", () => {
    const en = readCatalogue(pkg, "en");
    const r = compareCatalogs(en, readCatalogue(pkg, "ru"), {
      allowIdentical: config.allowIdentical,
    });
    // Russian has no native review recorded (CTO ruling of 29 Nov 2026, fail closed): it lacks
    // exactly its legal and consent texts and its hosting texts, which show the approved English.
    // The legal and consent texts are the list's AND legal-fallback.keys' (ACA-2987, main hotfix
    // #1136: the detector's generated list, without a namespace; a desktop: key is not here).
    const fallback = parseLegalFallbackKeys(
      readFileSync(new URL("../../../../legal-fallback.keys", import.meta.url), "utf8"),
    ).keys.filter((k) => !k.includes(":"));
    const legal = new Set([...legalTextKeys(en, config.legalTexts), ...fallback]);
    const doha = new RegExp(config.fallbackToEnglish.pattern);
    const hosting = new Set<string>(config.fallbackToEnglish.keys);
    const english = (k: string): boolean => {
      const v: unknown = Object.getOwnPropertyDescriptor(en, k)?.value;
      return legal.has(k) || hosting.has(k) || (typeof v === "string" && doha.test(v));
    };
    expect(config.legalTexts.targets).toContain("assets/lang/ru.json");
    expect(config.fallbackToEnglish.targets).toContain("assets/lang/ru.json");
    expect(r.missing.filter((k) => !english(k))).toEqual([]);
    expect(r.missing.length).toBeGreaterThan(200);
    expect(r.extra).toEqual([]);
    expect(r.argumentMismatch).toEqual([]);
    expect(r.invalid).toEqual([]);
    expect(r.untranslated).toEqual([]);
  });

  it("gives every Russian plural the one / few / many / other forms", () => {
    const lacking = Object.entries(ru).filter(
      ([, message]) =>
        /\bplural\s*,/.test(message) &&
        !["one", "few", "many", "other"].every((c) => new RegExp(`\\b${c}\\s*\\{`).test(message)),
    );
    expect(lacking.map(([k]) => k)).toEqual([]);
  });
});

describe("findHardcodedStrings", () => {
  const src = [
    "export function A({ n }: { n: number }) {",
    "  const m = new Map<string, number[]>();",
    "  if (n > 2 && n < 5) return null;",
    "  // A comment with <b>words</b> is not UI",
    "  return (",
    '    <Button aria-label="Open navigation" className="gap-2" onPress={() => go()}>',
    "      Save changes",
    '      <Label>{t("common.ok")}</Label>',
    '      <Input placeholder={t("x.y")} title={`Account: ${name}`} />',
    '      <Stack.Screen options={{ title: "Wallet", headerShown: false }} />',
    "      <span>Academorix</span>",
    "      <em>Ignored text</em> {/* i18n-ignore */}",
    "      <Kbd>K</Kbd>",
    "      <Item textValue={`${a.nativeLabel} ${a.label}`} />",
    "    </Button>",
    "  );",
    "}",
  ].join("\n");

  it("finds JSX text, text props and title options — and nothing else", () => {
    expect(findHardcodedStrings(src, { allow: ["Academorix"] })).toEqual([
      { line: 6, text: "Open navigation", kind: "attribute" },
      { line: 7, text: "Save changes", kind: "jsx-text" },
      { line: 9, text: "Account: ${name}", kind: "attribute" },
      { line: 10, text: "Wallet", kind: "option" },
    ]);
  });

  it("ignores catalog keys in lookup tables and TS generics that look like JSX", () => {
    const table = [
      "const L = { a: { label: 'console.x.status.active' } };",
      "const f = (v: V) => ({ id: v.id as Id<'team'>, to: v.to as Id<'team'> });",
    ].join("\n");
    expect(findHardcodedStrings(table)).toEqual([]);
  });

  it("lists literal keys passed to t() and <T>", () => {
    expect(usedKeys('t("a.b"); <T k="c.d" />; format(x); obj.t("no")')).toEqual(["a.b", "c.d"]);
  });
});
