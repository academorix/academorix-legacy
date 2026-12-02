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

import { FallbackText } from "@/src/components/ui/fallback-text";

const ROOT = fileURLToPath(new URL("../../../../../../", import.meta.url));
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
    "apps/academorix/mobile/src/app/consent.tsx",
    "apps/academorix/mobile/src/app/family-consent.tsx",
    "apps/academorix/mobile/src/components/family-consent/child-consent-notice.tsx",
  ],
  "safety consents": [
    "apps/academorix/mobile/src/app/safety/consents/[athleteId].tsx",
    "apps/academorix/mobile/src/components/safety/domain-labels.ts",
    "apps/academorix/mobile/src/components/safety/paper-form-card.tsx",
    "apps/academorix/mobile/src/components/athlete-profile/consents-section.tsx",
    "apps/academorix/mobile/src/components/athlete-profile/labels.ts",
  ],
  "card photo": ["apps/academorix/mobile/src/components/safety/card-photo-consent.tsx"],
  "footbar connect": ["apps/academorix/mobile/src/app/footbar/connect/[athleteId].tsx"],
  "trial video": ["apps/academorix/mobile/src/components/safety/trial-video-consents.tsx"],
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

/*
 * i1v2 (independent verify): listed keys a screen reaches through a key map (`t(p.titleKey)`, a
 * rule list, a document label) or hands to a shared piece whose prop is a string (Section, Pill,
 * NavRow, AiCard, FormField, ExternalLink) were drawn plain. They now draw through `tn` or
 * `<FallbackText k text>`, which marks by the key like `useTn`: driven by legal-fallback.keys.
 */
describe("keys from a key map or a string prop are drawn marked where they show (FallbackText)", () => {
  const KEYS = [
    "mobile.consent.screensTitle",
    "mobile.consent.screensBody",
    "mobile.consent.childrenTitle",
    "mobile.consent.childrenBody",
    "mobile.consent.choiceTitle",
    "mobile.consent.choiceBody",
    "mobile.community.rules.kind",
    "mobile.community.rules.consent",
    "familyConsent.document.privacy_notice",
    "familyConsent.document.dpa",
    "familyConsent.settings.row",
    "familyConsent.settings.rowNeeded",
    "mobile.seasonReel.consent.on",
    "mobile.seasonReel.failed.body",
    "mobile.wallet.ai.description",
    "mobile.ai.freeTextGuard",
    "mobile.forms.register.marketingConsent.label",
    "mobile.forms.register.marketingConsent.description",
  ].filter((k) => listed.has(k) && plainEnglish(k));

  /** Each key drawn as `<FallbackText k text={t(k)}>`, the way the shared pieces draw it. */
  function drawn(locale: string, keys: readonly string[]): string[] {
    function Rows() {
      const { t } = useI18n();
      return createElement(
        Fragment,
        null,
        ...keys.map((k) =>
          createElement("cell", { key: k }, createElement(FallbackText, { k, text: t(k) })),
        ),
      );
    }
    const html = renderToStaticMarkup(
      createElement(
        I18nProvider,
        {
          catalogs,
          locale,
          locales: ACADEMORIX_LOCALES,
          renderFallback: markFallbackNative,
        } as I18nProviderProps<string>,
        createElement(Rows),
      ),
    );
    return [...html.matchAll(/<cell>(.*?)<\/cell>/gs)].map((m) => m[1] ?? "");
  }

  it("the keys are listed, with plain English", () => {
    expect(KEYS.length).toBeGreaterThan(10);
  });

  it.each(RTL_UNAPPROVED)("%s: each is a nested Text, en, ltr", (code) => {
    const out = drawn(code, KEYS);
    expect(out).toHaveLength(KEYS.length);
    out.forEach((cell, i) => {
      const key = KEYS[i] ?? "";
      expect(cell, `${code} ${key}`).toBe(marked(en[key] ?? ""));
      expect(cell).not.toMatch(BIDI_CONTROLS);
    });
  });

  it("a string Urdu translates is drawn unchanged", () => {
    const ur = catalogs.ur ?? {};
    const own =
      ["common.cancel", "common.save", "common.close"].find(
        (k) => ur[k] !== undefined && ur[k] !== en[k] && !/[{}&<>"']/.test(ur[k] ?? ""),
      ) ?? "common.cancel";
    expect(drawn("ur", [own])).toEqual([ur[own]]);
  });

  it("the screens hand the key to where the words are drawn", () => {
    const consent = read("apps/academorix/mobile/src/app/consent.tsx");
    expect(consent).toMatch(/\{tn\(p\.titleKey\)\}/);
    expect(consent).toMatch(/\{tn\(p\.bodyKey\)\}/);
    expect(consent).not.toMatch(/>\s*\{t\(p\.(?:title|body)Key\)\}/);
    expect(read("apps/academorix/mobile/src/app/community/rules.tsx")).toMatch(
      />\{tn\(k\)\}<\/Text>/,
    );
    expect(read("apps/academorix/mobile/src/app/family-consent.tsx")).toMatch(
      /labelKey=\{DOCUMENT_LABEL\[d\.kind\]\}/,
    );
    const reel = read("apps/academorix/mobile/src/app/season-reel/[athleteId]/index.tsx");
    expect(reel).toMatch(/titleKey="mobile\.seasonReel\.consent\.manageTitle"/);
    expect(reel).toMatch(/labelKey="mobile\.seasonReel\.consent\.on"/);
    expect(reel).toMatch(/k="mobile\.seasonReel\.failed\.body"/);
    expect(read("apps/academorix/mobile/src/app/settings.tsx")).toMatch(
      /labelKey="familyConsent\.settings\.row"/,
    );
    expect(read("apps/academorix/mobile/src/app/wallet.tsx")).toMatch(
      /descriptionKey="mobile\.wallet\.ai\.description"/,
    );
    expect(read("apps/academorix/mobile/src/components/ai/chat/ask-card.tsx")).toMatch(
      /descriptionKey="mobile\.ai\.freeTextGuard"/,
    );
    // The registration form draws its consent switch words through the forms slot, by key.
    expect(read("apps/academorix/mobile/src/components/shared/localized-form-field.tsx")).toMatch(
      /slots=\{\{ \.\.\.slots, text \}\}/,
    );
  });
});

/*
 * i1v3 (D1): the AI connect sheet built its consent keys with a local helper
 * (`key = (k) => \`${C}.${k}\``) and handed them, with the assistant's name, to AiPoster's string-only
 * title and body, so Urdu and Persian showed the approved English unmarked. AiPoster now takes
 * `titleKey` / `bodyKey` and draws `<FallbackText>`; the strings stay its plain words.
 */
describe("the AI connect consent sheet marks its consent title and intro (AiPoster keys)", () => {
  const KEYS = ["mobile.ai.connectors.consentTitle", "mobile.ai.connectors.consentIntro"];
  const values = { name: "Claude" };

  /** Each key drawn as AiPoster draws it: `<FallbackText k text={t(k, { name })}>`. */
  function drawn(locale: string, keys: readonly string[]): string[] {
    function Rows() {
      const { t } = useI18n();
      return createElement(
        Fragment,
        null,
        ...keys.map((k) =>
          createElement("cell", { key: k }, createElement(FallbackText, { k, text: t(k, values) })),
        ),
      );
    }
    const html = renderToStaticMarkup(
      createElement(
        I18nProvider,
        {
          catalogs,
          locale,
          locales: ACADEMORIX_LOCALES,
          renderFallback: markFallbackNative,
        } as I18nProviderProps<string>,
        createElement(Rows),
      ),
    );
    return [...html.matchAll(/<cell>(.*?)<\/cell>/gs)].map((m) => m[1] ?? "");
  }

  it("both keys are listed, in English only", () => {
    for (const k of KEYS) {
      expect(listed.has(k), k).toBe(true);
      expect(en[k], k).toContain("{name}");
      for (const code of RTL_UNAPPROVED)
        expect(catalogs[code]?.[k], `${code} ${k}`).toBeUndefined();
    }
  });

  it.each(RTL_UNAPPROVED)(
    "%s: each is a nested Text, en, ltr, with the name in its run",
    (code) => {
      const english = drawn("en", KEYS);
      const out = drawn(code, KEYS);
      expect(out).toHaveLength(KEYS.length);
      out.forEach((cell, i) => {
        const key = KEYS[i] ?? "";
        expect(english[i], key).toContain("Claude");
        expect(english[i], key).not.toContain("rn-text");
        expect(cell, `${code} ${key}`).toBe(
          `<rn-text data-lang="en" data-dir="ltr">${english[i] ?? ""}</rn-text>`,
        );
        expect(cell).not.toMatch(BIDI_CONTROLS);
      });
    },
  );

  it("a string Urdu translates is drawn unchanged", () => {
    const ur = catalogs.ur ?? {};
    const own =
      ["common.cancel", "common.save", "common.close"].find(
        (k) => ur[k] !== undefined && ur[k] !== en[k] && !/[{}&<>"']/.test(ur[k] ?? ""),
      ) ?? "common.cancel";
    expect(drawn("ur", [own])).toEqual([ur[own]]);
  });

  it("the sheet hands AiPoster the keys and AiPoster draws them through FallbackText", () => {
    const sheet = read("apps/academorix/mobile/src/app/ai/connect.tsx");
    expect(sheet).toMatch(/titleKey=\{c \? key\("consentTitle"\) : key\("title"\)\}/);
    expect(sheet).toMatch(/bodyKey: key\("consentIntro"\)/);
    const poster = read("apps/academorix/mobile/src/components/ai/ai-poster.tsx");
    expect(poster).toMatch(/titleKey \? <FallbackText k=\{titleKey\} text=\{title\} \/> : title/);
    expect(poster).toMatch(/bodyKey \? <FallbackText k=\{bodyKey\} text=\{body\} \/> : body/);
  });
});
