/**
 * @file fallback-isolation-date.test.ts
 * @description ACA-3020 F-d2v-1 (CTO admitted), the phone's twin of the console's `formatDateIn`
 * (49012585a6). The family consent screen's "Given on {date} (version {version})" line falls back
 * to the approved English in Urdu and Persian and is drawn as one marked English run. Its date was
 * written in the page's language, so a right-to-left month name sat inside the left-to-right
 * sentence and reordered the line. The date now follows the language the sentence is shown in
 * (`formatDateIn(d, t.langOf(key), own)`): English inside the marked run in ur and fa; the page's
 * own date in English and in Arabic, where the line is translated.
 *
 * React Native is replaced by host stand-ins (as in `fallback-isolation.test.ts`), so the mark is
 * the props the phone would receive, rendered by React DOM's server renderer.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async () => {
  const { createElement: h } = await import("react");
  /** A host stand-in: what the phone's Text receives, as attributes. */
  const Text = (props: {
    children?: ReactNode;
    accessibilityLanguage?: string;
    style?: { writingDirection?: string };
  }) =>
    h(
      "rn-text",
      {
        "data-lang": props.accessibilityLanguage,
        "data-dir": props.style?.writingDirection,
      },
      props.children,
    );
  return {
    Text,
    Alert: { alert: () => undefined },
    DevSettings: { reload: () => undefined },
    I18nManager: {
      isRTL: false,
      allowRTL: () => undefined,
      forceRTL: () => undefined,
      swapLeftAndRightInRTL: () => undefined,
    },
  };
});

import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import {
  I18nProvider,
  type I18nProviderProps,
  markFallbackNative,
  useI18n,
  useMarkFallback,
} from "@academorix/i18n/native";

import { formatDateIn } from "@/src/functions/format.function";

const ROOT = fileURLToPath(new URL("../../../../../../", import.meta.url));
const read = (rel: string): string => readFileSync(`${ROOT}${rel}`, "utf8");
const keysFile = read("packages/figentra/i18n/legal-fallback.keys");
const listed = new Set(
  keysFile
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#")),
);
const approved = (/^# approved: (.+)$/m.exec(keysFile)?.[1] ?? "").split(" ");
const catalogs = ACADEMORIX_CATALOGS as Record<string, Record<string, string>>;

const KEY = "familyConsent.given.on";
const AT = "2026-10-01T09:00:00Z";
const VERSION = "3";
/** Hebrew, Arabic (with its presentation forms) and Syriac letters: a right-to-left script. */
const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const BIDI_CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

const provider = (locale: string, child: ReturnType<typeof createElement>): string =>
  renderToStaticMarkup(
    createElement(
      I18nProvider,
      {
        catalogs,
        locale,
        locales: ACADEMORIX_LOCALES,
        renderFallback: markFallbackNative,
      } as I18nProviderProps<string>,
      child,
    ),
  );

/** The Given-on line as the screen draws it (app/family-consent.tsx), in `locale`. */
function givenOn(locale: string): string {
  function Line() {
    const { t, format } = useI18n();
    const mark = useMarkFallback();
    return createElement(
      "line",
      null,
      mark(
        KEY,
        t(KEY, {
          date: formatDateIn(AT, t.langOf(KEY), (v) => format.date(v, "long")),
          version: VERSION,
        }),
      ),
    );
  }
  return /<line>(.*)<\/line>/s.exec(provider(locale, createElement(Line)))?.[1] ?? "";
}

/** The page's own long date in `locale` (what the line wrote before). */
function pageDate(locale: string): string {
  function PageDate() {
    const { format } = useI18n();
    return createElement("d", null, format.date(AT, "long"));
  }
  return /<d>(.*)<\/d>/s.exec(provider(locale, createElement(PageDate)))?.[1] ?? "";
}

describe("family consent: the Given-on line's date follows the language the line is shown in", () => {
  it("the line is listed and has a {date}", () => {
    expect(listed.has(KEY)).toBe(true);
    expect(catalogs.en?.[KEY]).toContain("{date}");
  });

  it.each(["ur", "fa"] as const)(
    "%s: an English date inside the marked English run, no right-to-left month name",
    (code) => {
      expect(approved).not.toContain(code);
      // Without the fix the line carried the page's own date: right-to-left letters.
      expect(pageDate(code)).toMatch(RTL_LETTER);
      const line = givenOn(code);
      expect(line).toBe(
        `<rn-text data-lang="en" data-dir="ltr">Given on 1 October 2026 (version ${VERSION})</rn-text>`,
      );
      expect(line).not.toMatch(RTL_LETTER);
      expect(line).not.toMatch(BIDI_CONTROLS);
    },
  );

  it("en: the page's own date, no mark", () => {
    const line = givenOn("en");
    expect(line).toBe(`Given on ${pageDate("en")} (version ${VERSION})`);
    expect(line).not.toContain("<rn-text");
  });

  it("ar (the line is translated): the page's own Arabic date, no mark", () => {
    expect(approved).toContain("ar");
    const own = pageDate("ar");
    expect(own).toMatch(RTL_LETTER);
    const line = givenOn("ar");
    expect(line).toBe(
      (catalogs.ar?.[KEY] ?? "").replace("{date}", own).replace("{version}", VERSION),
    );
    expect(line).not.toContain("<rn-text");
    expect(line).not.toContain("October");
    expect(line).not.toMatch(BIDI_CONTROLS);
  });

  it("the screen writes the date through formatDateIn with the line's own language", () => {
    const src = read("apps/academorix/mobile/src/app/family-consent.tsx");
    expect(src).toMatch(
      /formatDateIn\(s\.given\.at, t\.langOf\("familyConsent\.given\.on"\), \(v\) =>\s*format\.date\(v, "long"\),?\s*\)/,
    );
  });
});

describe("formatDateIn (phone)", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it("null (the text is in the page's language) returns the screen's own date", () => {
    expect(formatDateIn(AT, null, () => "own")).toBe("own");
  });

  it("English with Western digits, whatever digits the page uses", () => {
    expect(formatDateIn("2026-11-20T12:00:00Z", "en", () => "own")).toBe("20 November 2026");
  });

  it("a timestamp is read in the person's zone (the phone's)", () => {
    process.env.TZ = "Asia/Dubai";
    // 22:30 UTC on 30 Sep is 02:30 on 1 Oct in Dubai.
    expect(formatDateIn("2026-09-30T22:30:00Z", "en", () => "own")).toBe("1 October 2026");
  });
});
