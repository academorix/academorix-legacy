import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import config from "../../check.config.json";
import ar from "../../locales/ar.json";
import en from "../../locales/en.json";
import ru from "../../locales/ru.json";
import serverAr from "../../locales/ar/server.json";
import serverEn from "../../locales/en/server.json";
import serverRu from "../../locales/ru/server.json";
import { serverTextArguments } from "../core/server-text";
import {
  compareCatalogs,
  duplicateKeys,
  findHardcodedStrings,
  icuArguments,
  usedKeys,
} from "./check";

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
    for (const lang of ["en", "ar", "ru"])
      expect(
        duplicateKeys(readFileSync(new URL(`../../locales/${lang}.json`, import.meta.url), "utf8")),
      ).toEqual([]);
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
    const r = compareCatalogs(en, ar, { allowIdentical: config.allowIdentical });
    expect(r.missing).toEqual([]);
    expect(r.extra).toEqual([]);
    expect(r.argumentMismatch).toEqual([]);
    expect(r.invalid).toEqual([]);
    expect(r.untranslated).toEqual([]);
    // The first full parse of the ~18k-key catalogs is slow on a loaded CI box.
  }, 60_000);

  it("keeps the shipped Russian catalog complete and argument-compatible", () => {
    const r = compareCatalogs(en, ru, { allowIdentical: config.allowIdentical });
    expect(r.missing).toEqual([]);
    expect(r.extra).toEqual([]);
    expect(r.argumentMismatch).toEqual([]);
    expect(r.invalid).toEqual([]);
    expect(r.untranslated).toEqual([]);
  });

  it("keeps the server-text catalogs complete in Arabic and Russian, with no invented slots", () => {
    const allow = new Set(config.namespaces.server.allowIdentical);
    for (const target of [serverAr, serverRu] as Record<string, string>[]) {
      const missing = Object.keys(serverEn).filter((k) => !target[k]?.trim());
      expect(missing).toEqual([]);
      expect(Object.keys(target).filter((k) => !(k in serverEn))).toEqual([]);
      const invented = Object.entries(serverEn as Record<string, string>).filter(([k, en]) =>
        serverTextArguments(target[k] ?? "").some((a) => !serverTextArguments(en).includes(a)),
      );
      expect(invented.map(([k]) => k)).toEqual([]);
    }
    const english = Object.entries(serverEn as Record<string, string>).filter(
      ([k, en]) => (serverRu as Record<string, string>)[k] === en && !allow.has(k),
    );
    expect(english.map(([k]) => k)).toEqual([]);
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
