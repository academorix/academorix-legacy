/**
 * @file fallback-isolation.test.ts
 * @description ACA-3020 (CTO, 1 Dec 2026): the auto-coverage half. Read from `legal-fallback.keys`
 * at test time, so a key the list gains is covered with no change here:
 *   1. the translator returns every listed key's approved English as plain text in every
 *      catalogue that leaves it out: no bidi control character is ever injected into a string;
 *   2. no screen of the console, the mobile app or Ops draws a listed key with a plain `t()`
 *      except the calls `fallback-isolation.json` counts, each with its sink (an accessible name, a
 *      toast, a native alert or header, a string-only prop) and reason;
 *   3. the scan itself finds a new plain call and a stale entry.
 * The render half (`<bdi lang="en" dir="ltr">`, per screen family) is `web/fallback-isolation.test.tsx`;
 * the phone's is `apps/academorix/mobile/src/functions/__tests__/fallback-isolation.test.ts`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES, type AcademorixLocale } from "../../definitions";
import { createI18n } from "../../i18n";
import { createTranslator } from "../../translator";
import {
  isolationProblems,
  listedKeyLiterals,
  parseFallbackIsolation,
  plainListedCalls,
} from "../fallback-isolation";
import { parseLegalFallbackKeys } from "../legal-detector";

const PKG = fileURLToPath(new URL("../../../../", import.meta.url));
const ROOT = join(PKG, "..", "..", "..");
const read = (rel: string): string => readFileSync(join(PKG, rel), "utf8");

const legal = parseLegalFallbackKeys(read("legal-fallback.keys"));
const listed: ReadonlySet<string> = new Set(legal.keys);
const inventory = parseFallbackIsolation(JSON.parse(read("fallback-isolation.json")));
/** Every bidi control a translator could inject: LRM, RLM, LRE … RLO, LRI … PDI. */
const BIDI_CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/** Repo-relative paths of the scanned source files (tests excluded). */
function sourceFiles(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes("node_modules"))
    .map((f) => `${folder}/${f.replaceAll("\\", "/")}`)
    .sort();
}

describe("the translator never injects isolate characters (every listed key, every catalogue)", () => {
  const en: Readonly<Record<string, string>> = ACADEMORIX_CATALOGS.en ?? {};
  const english = createTranslator({ locale: "en", messages: en });
  const unapproved = ACADEMORIX_LOCALES.list()
    .filter((l) => !l.pseudo && !legal.approved.includes(l.catalog))
    .map((l) => l.code as AcademorixLocale);

  it("the list is read from legal-fallback.keys and covers the unapproved languages", () => {
    expect(legal.approved).toEqual(["en", "ar"]);
    expect(listed.size).toBeGreaterThan(300);
    expect(unapproved).toEqual(expect.arrayContaining(["ur", "fa", "hi", "ru"]));
  });

  it.each(unapproved)(
    "%s: each listed key shows the approved English, plain, reported as en",
    (code) => {
      const { t } = createI18n({
        locales: ACADEMORIX_LOCALES,
        catalogs: ACADEMORIX_CATALOGS,
        locale: code,
      });
      for (const key of listed) {
        if (en[key] === undefined) continue;
        const shown = t(key);
        expect(shown, `${code} ${key}`).not.toMatch(BIDI_CONTROLS);
        expect(shown, `${code} ${key}`).toBe(english(key));
        expect(t.dynamic(key, ""), `${code} ${key}`).toBe(english(key));
        expect(t.langOf(key), `${code} ${key}`).toBe("en");
      }
    },
  );
});

describe("no screen draws a listed key with a plain t() outside fallback-isolation.json", () => {
  const found = new Map<string, { key: string; line: number }[]>();
  for (const folder of inventory.scanned)
    for (const file of sourceFiles(folder)) {
      const calls = plainListedCalls(readFileSync(join(ROOT, file), "utf8"), listed);
      if (calls.length) found.set(file, calls);
    }

  it("scans the console, the mobile app and Ops", () => {
    expect(inventory.scanned).toEqual(
      expect.arrayContaining([
        "apps/academorix/console/src",
        "apps/academorix/mobile/src/app",
        "apps/academorix/ops/src",
      ]),
    );
    // The scan sees the screens: the listed keys are named in dozens of files.
    const naming = inventory.scanned
      .flatMap(sourceFiles)
      .filter((f) => listedKeyLiterals(readFileSync(join(ROOT, f), "utf8"), listed).length);
    expect(naming.length).toBeGreaterThan(40);
  });

  it("every plain call is an inventoried attribute or string sink, and every entry still matches", () => {
    expect(isolationProblems(found, inventory)).toEqual([]);
  });

  it("every inventoried key is a listed key", () => {
    for (const e of inventory.plainCalls)
      expect(listed.has(e.key), `${e.file} ${e.key}`).toBe(true);
  });
});

describe("the scan", () => {
  const keys = new Set(["consent.body", "consent.title"]);

  it("finds plain calls (also across a line break), never tn( / t.dynamic( / x.t(", () => {
    const src = [
      'const a = t("consent.body");',
      "const b = t(",
      '  "consent.title",',
      ");",
      'const c = tn("consent.body");',
      'const d = i18n.t("consent.body");',
      'const e = t("common.cancel");',
    ].join("\n");
    expect(plainListedCalls(src, keys)).toEqual([
      { key: "consent.body", line: 1 },
      { key: "consent.title", line: 2 },
    ]);
    expect(listedKeyLiterals(src, keys)).toEqual(["consent.body", "consent.title"]);
  });

  it("reports a new plain call and a stale entry", () => {
    const inv = parseFallbackIsolation({
      scanned: ["apps/x"],
      plainCalls: [
        { file: "a.tsx", key: "consent.body", calls: 1, sinks: ["attribute"], why: "aria-label" },
        { file: "b.tsx", key: "consent.title", calls: 1, sinks: ["toast"], why: "toast" },
      ],
    });
    const problems = isolationProblems(
      new Map([
        [
          "a.tsx",
          [
            { key: "consent.body", line: 3 },
            { key: "consent.body", line: 9 },
          ],
        ],
      ]),
      inv,
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("a.tsx:3,9");
    expect(problems[1]).toContain('b.tsx "consent.title"');
  });

  it("adds up the entries one file makes for one key (one per sink and reason)", () => {
    const inv = parseFallbackIsolation({
      scanned: ["apps/x"],
      plainCalls: [
        {
          file: "a.tsx",
          key: "consent.title",
          calls: 1,
          sinks: ["marked-at-render"],
          why: "heading",
        },
        { file: "a.tsx", key: "consent.title", calls: 1, sinks: ["native-header"], why: "header" },
      ],
    });
    const two = [
      { key: "consent.title", line: 3 },
      { key: "consent.title", line: 9 },
    ];
    expect(isolationProblems(new Map([["a.tsx", two]]), inv)).toEqual([]);
    const three = [...two, { key: "consent.title", line: 12 }];
    expect(isolationProblems(new Map([["a.tsx", three]]), inv)).toHaveLength(1);
    expect(isolationProblems(new Map([["a.tsx", two.slice(0, 1)]]), inv)).toHaveLength(1);
  });

  it("refuses an entry without a reason or with an unknown sink", () => {
    expect(() =>
      parseFallbackIsolation({
        scanned: [],
        plainCalls: [{ file: "a", key: "k", calls: 1, sinks: ["text"], why: "x" }],
      }),
    ).toThrow(/unknown sink/);
    expect(() =>
      parseFallbackIsolation({
        scanned: [],
        plainCalls: [{ file: "a", key: "k", calls: 1, sinks: ["toast"], why: "" }],
      }),
    ).toThrow(/why/);
  });
});
