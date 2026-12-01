/**
 * @file fallback-isolation.test.ts
 * @description ACA-3020 (CTO, 1 Dec 2026), the phone: a key `legal-fallback.keys` lists is drawn in
 * Urdu and Persian as a nested `<Text>` with `accessibilityLanguage` "en" and `writingDirection`
 * "ltr" around the approved English (`markFallbackNative`, the app's `renderFallback`), through
 * the same `<T>` / `useTn` / `useMarkFallback` the screens use; a string Urdu translates is drawn as
 * it is. One block per screen family (mobile consent, safety consents, card photo, Footbar connect,
 * trial video): the listed keys its screens name (calls and key maps alike), and that those screens
 * draw none of them with a plain t() outside `fallback-isolation.json`. The alert the consent
 * screens use keeps a marked body as its description and names a pressable alert by the plain words.
 *
 * React Native is replaced by host stand-ins, so `markFallbackNative` and the alert's helpers run
 * as written and React DOM's server renderer shows the props the phone would receive.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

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
  listedKeyLiterals,
  parseFallbackIsolation,
  plainListedCalls,
} from "@academorix/i18n/check/fallback-isolation";
import {
  I18nProvider,
  type I18nProviderProps,
  isFallbackMark,
  markFallbackNative,
  plainTextOf,
  T,
  useI18n,
  useMarkFallback,
  useTn,
} from "@academorix/i18n/native";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const read = (rel: string): string => readFileSync(`${ROOT}${rel}`, "utf8");
const keysFile = read("packages/figentra/i18n/legal-fallback.keys");
const listed: ReadonlySet<string> = new Set(
  keysFile
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#")),
);
const approved = (/^# approved: (.+)$/m.exec(keysFile)?.[1] ?? "").split(" ");
const inventory = parseFallbackIsolation(
  JSON.parse(read("packages/figentra/i18n/fallback-isolation.json")),
);
const catalogs = ACADEMORIX_CATALOGS as Record<string, Record<string, string>>;
const en = catalogs.en ?? {};
const RTL_UNAPPROVED = ["ur", "fa"] as const;
const BIDI_CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

const escapeHtml = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
const marked = (text: string): string =>
  `<rn-text data-lang="en" data-dir="ltr">${escapeHtml(text)}</rn-text>`;

/** Each key as one row of three cells (T, useTn, useMarkFallback) in `locale`, as the phone gets them. */
function rows(locale: string, keys: readonly string[]): string[][] {
  function Rows() {
    const { t } = useI18n();
    const tn = useTn();
    const mark = useMarkFallback();
    return createElement(
      Fragment,
      null,
      ...keys.map((k) =>
        createElement(
          "row",
          { key: k },
          createElement("cell", null, createElement(T, { k })),
          createElement("cell", null, tn(k)),
          createElement("cell", null, mark(k, t(k))),
        ),
      ),
    );
  }
  const html = renderToStaticMarkup(
    createElement(
      I18nProvider,
      // The provider's children come as createElement's third argument, not as a prop.
      {
        catalogs,
        locale,
        locales: ACADEMORIX_LOCALES,
        renderFallback: markFallbackNative,
      } as I18nProviderProps<string>,
      createElement(Rows),
    ),
  );
  return [...html.matchAll(/<row>(.*?)<\/row>/gs)].map((m) =>
    [...(m[1] ?? "").matchAll(/<cell>(.*?)<\/cell>/gs)].map((c) => c[1] ?? ""),
  );
}

/** English text with no ICU argument: what the plain translator shows for it. */
const plainEnglish = (k: string): boolean => !/[{}]/.test(en[k] ?? "{");

const FAMILIES: Record<string, readonly string[]> = {
  "mobile consent": [
    "apps/mobile/app/consent.tsx",
    "apps/mobile/app/family-consent.tsx",
    "apps/mobile/components/family-consent/child-consent-notice.tsx",
  ],
  "safety consents": [
    "apps/mobile/app/safety/consents/[athleteId].tsx",
    "apps/mobile/components/safety/domain-labels.ts",
    "apps/mobile/components/safety/paper-form-card.tsx",
    "apps/mobile/components/athlete-profile/consents-section.tsx",
    "apps/mobile/components/athlete-profile/labels.ts",
  ],
  "card photo": ["apps/mobile/components/safety/card-photo-consent.tsx"],
  "footbar connect": ["apps/mobile/app/footbar/connect/[athleteId].tsx"],
  "trial video": ["apps/mobile/components/safety/trial-video-consents.tsx"],
};

describe.each(Object.entries(FAMILIES))("screen family: %s (phone)", (_name, files) => {
  const keys = new Set<string>();
  const stray: string[] = [];
  for (const file of files) {
    const src = read(file);
    for (const k of listedKeyLiterals(src, listed)) if (en[k] !== undefined) keys.add(k);
    for (const c of plainListedCalls(src, listed))
      if (!inventory.plainCalls.some((e) => e.file === file && e.key === c.key))
        stray.push(`${file}:${c.line} ${c.key}`);
  }
  const shown = [...keys].filter(plainEnglish).sort();

  it("its screens name listed keys and draw none with a plain t() outside fallback-isolation.json", () => {
    expect(keys.size).toBeGreaterThan(0);
    expect(shown.length).toBeGreaterThan(0);
    expect(stray).toEqual([]);
  });

  it.each(RTL_UNAPPROVED)(
    "%s: each listed key is a nested Text, accessibilityLanguage en, writingDirection ltr",
    (code) => {
      expect(approved).not.toContain(code);
      const out = rows(code, shown);
      expect(out).toHaveLength(shown.length);
      out.forEach((cells, i) => {
        const key = shown[i] ?? "";
        for (const cell of cells) {
          expect(cell, `${code} ${key}`).toBe(marked(en[key] ?? ""));
          expect(cell, `${code} ${key}`).not.toMatch(BIDI_CONTROLS);
        }
      });
    },
  );

  it("a string Urdu translates is drawn unchanged, with no mark", () => {
    const ur = catalogs.ur ?? {};
    const own =
      ["common.cancel", "common.save", "common.close"].find(
        (k) => ur[k] !== undefined && ur[k] !== en[k] && !/[{}&<>"']/.test(ur[k] ?? ""),
      ) ?? "common.cancel";
    const [cells] = rows("ur", [own]);
    for (const cell of cells ?? []) expect(cell).toBe(ur[own]);
  });
});

describe("the consent screens' alert keeps a marked text in its place", () => {
  const mark = markFallbackNative("I agree to the terms.", { lang: "en", dir: "ltr" });

  it("recognises the mark and reads its plain words", () => {
    expect(isFallbackMark(mark)).toBe(true);
    expect(isFallbackMark("I agree")).toBe(false);
    expect(isFallbackMark(createElement("rn-text", null, "x"))).toBe(false);
    expect(plainTextOf(mark)).toBe("I agree to the terms.");
    expect(plainTextOf("Plain")).toBe("Plain");
    expect(plainTextOf(createElement(Fragment, null, "a", "b"))).toBeNull();
  });

  it("the mark is the props the phone needs, with no bidi character in the text", () => {
    expect(renderToStaticMarkup(mark)).toBe(marked("I agree to the terms."));
  });
});
