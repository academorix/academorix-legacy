/**
 * @file fallback-isolation-query-state.test.ts
 * @description ACA-3020 d2 (defect D2 of the d1v verify): a screen's failed or offline load draws
 * the `title` it hands `QueryPending` / `QueryState` as the visible heading (QueryState -> Empty ->
 * IllustrationPanel). The family consent screen hands it `familyConsent.settings.row`, a key
 * `legal-fallback.keys` lists, so on an Urdu or Persian phone the heading showed the approved English
 * unmarked. `titleKey` now travels with the title to where it is drawn (`FallbackText`): a nested
 * `<Text>` with `accessibilityLanguage` "en" and `writingDirection` "ltr" in ur and fa; a string Urdu
 * translates is drawn as it is; the announcement keeps the plain words.
 *
 * React Native and the UI kits are replaced by host stand-ins, so `QueryPending`, `QueryState`,
 * `Empty`, `IllustrationPanel` and the app's `markFallbackNative` run as written and React DOM's
 * server renderer shows what the phone would receive.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { UseQueryResult } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ online: false }));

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
      { "data-lang": props.accessibilityLanguage, "data-dir": props.style?.writingDirection },
      props.children,
    );
  const box =
    (tag: string) =>
    ({ children }: { children?: ReactNode }) =>
      h(tag, null, children);
  return {
    Text,
    View: box("rn-view"),
    ScrollView: box("rn-scroll"),
    Pressable: box("rn-pressable"),
    RefreshControl: () => null,
    ActivityIndicator: () => null,
    Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default },
    AccessibilityInfo: { announceForAccessibility: () => undefined },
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
vi.mock("heroui-native", async () => {
  const { createElement: h } = await import("react");
  const box =
    (tag: string) =>
    ({ children }: { children?: ReactNode }) =>
      h(tag, null, children);
  return {
    Button: Object.assign(box("hn-button"), { Label: box("hn-label") }),
    Skeleton: () => h("hn-skeleton"),
  };
});
vi.mock("heroui-native-pro", async () => {
  const { createElement: h } = await import("react");
  const box =
    (tag: string) =>
    ({ children }: { children?: ReactNode }) =>
      h(tag, null, children);
  return {
    EmptyState: Object.assign(box("es"), {
      Header: box("es-header"),
      Media: box("es-media"),
      Title: box("es-title"),
      Description: box("es-description"),
      Content: box("es-content"),
    }),
  };
});
vi.mock("react-native-reanimated", async () => {
  const { createElement: h } = await import("react");
  const View = ({ children }: { children?: ReactNode }) => h("anim-view", null, children);
  return { default: { View }, FadeInDown: {}, createAnimatedComponent: (c: unknown) => c };
});
vi.mock("expo-router", () => ({
  router: { canGoBack: () => false, back: () => undefined, replace: () => undefined },
}));
vi.mock("@/src/components/ui/styled", async () => {
  const { createElement: h } = await import("react");
  return {
    FlashList: () => null,
    SafeAreaView: ({ children }: { children?: ReactNode }) => h("safe-area", null, children),
  };
});
vi.mock("@/src/components/brand/illustration", () => ({ Illustration: () => null }));
vi.mock("@/src/components/brand/pictogram", () => ({ Pictogram: () => null }));
vi.mock("@/src/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/src/components/motion/motion", () => ({ useReducedMotion: () => true }));
vi.mock("@/src/functions/connectivity.function", () => ({ useIsOnline: () => net.online }));
vi.mock("@/src/components/i18n/i18n", async () => {
  const { useI18n } = await import("@academorix/i18n/native");
  return { useT: () => useI18n().t };
});

import { ACADEMORIX_CATALOGS, ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import {
  I18nProvider,
  type I18nProviderProps,
  markFallbackNative,
  useI18n,
} from "@academorix/i18n/native";

import { Empty } from "@/src/components/ui/empty";
import { QueryPending } from "@/src/components/ui/screen";

const ROOT = fileURLToPath(new URL("../../../../../../", import.meta.url));
const read = (rel: string): string => readFileSync(`${ROOT}${rel}`, "utf8");
const listed: ReadonlySet<string> = new Set(
  read("packages/figentra/i18n/legal-fallback.keys")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#")),
);
const catalogs = ACADEMORIX_CATALOGS as Record<string, Record<string, string>>;
const en = catalogs.en ?? {};
const ur = catalogs.ur ?? {};
const RTL_UNAPPROVED = ["ur", "fa"] as const;
const BIDI_CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
const KEY = "familyConsent.settings.row";

const escapeHtml = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
const marked = (text: string): string =>
  `<rn-text data-lang="en" data-dir="ltr">${escapeHtml(text)}</rn-text>`;

/** A string Urdu translates (no markup characters), to show an own translation is left alone. */
const own =
  ["common.cancel", "common.save", "common.close"].find(
    (k) => ur[k] !== undefined && ur[k] !== en[k] && !/[{}&<>"']/.test(ur[k] ?? ""),
  ) ?? "common.cancel";

/** A query with no data: offline (paused) when `failed` is false, a server error when true. */
function pendingQuery(failed: boolean): UseQueryResult<unknown> {
  return {
    data: undefined,
    isError: failed,
    error: failed ? new Error("boom") : null,
    fetchStatus: failed ? "idle" : "paused",
    refetch: () => undefined,
  } as unknown as UseQueryResult<unknown>;
}

function draw(locale: string, node: ReactNode): string {
  return renderToStaticMarkup(
    createElement(
      I18nProvider,
      // The provider's children come as createElement's third argument, not as a prop.
      {
        catalogs,
        locale,
        locales: ACADEMORIX_LOCALES,
        renderFallback: markFallbackNative,
      } as I18nProviderProps<string>,
      node,
    ),
  );
}

/** The family consent screen's load: `<QueryPending title={t(k)} titleKey={k}>`, as it hands it. */
function FamilyConsentLoad({ k, failed }: { k: string; failed: boolean }) {
  const { t } = useI18n();
  return createElement(QueryPending, {
    query: pendingQuery(failed),
    rows: 3,
    title: t(k),
    titleKey: k,
  });
}

/** The visible heading (`EmptyState.Title`) of the drawn state. */
const heading = (html: string): string | undefined =>
  /<es-title>(.*?)<\/es-title>/s.exec(html)?.[1];

describe("a failed or offline load draws its title marked (QueryPending titleKey, D2)", () => {
  it("the key is listed, plain English, and left out of ur and fa", () => {
    expect(listed.has(KEY)).toBe(true);
    expect(en[KEY]).toBeTruthy();
    expect(en[KEY]).not.toMatch(/[{}]/);
    for (const code of RTL_UNAPPROVED) expect(catalogs[code]?.[KEY], code).toBeUndefined();
  });

  for (const failed of [false, true])
    it.each(RTL_UNAPPROVED)(
      `%s, ${failed ? "server error" : "offline"}: the heading is a nested Text, en, ltr`,
      (code) => {
        net.online = failed;
        const html = draw(code, createElement(FamilyConsentLoad, { k: KEY, failed }));
        // The skeleton is gone: this is the failed / offline state, with its retry action.
        expect(html).not.toContain("hn-skeleton");
        expect(html).toContain("<hn-label>");
        expect(heading(html), code).toBe(marked(en[KEY] ?? ""));
        expect(html).not.toMatch(BIDI_CONTROLS);
      },
    );

  it("in English the heading is the plain words", () => {
    net.online = false;
    expect(heading(draw("en", createElement(FamilyConsentLoad, { k: KEY, failed: false })))).toBe(
      escapeHtml(en[KEY] ?? ""),
    );
  });

  it("a string Urdu translates is drawn unchanged", () => {
    net.online = false;
    const html = draw("ur", createElement(FamilyConsentLoad, { k: own, failed: false }));
    expect(heading(html)).toBe(escapeHtml(ur[own] ?? ""));
  });

  it.each(RTL_UNAPPROVED)("%s: Empty without an illustration marks its title too", (code) => {
    const html = draw(code, createElement(Empty, { title: en[KEY] ?? "", titleKey: KEY }));
    expect(heading(html)).toBe(marked(en[KEY] ?? ""));
  });

  it("the screen hands the key; the announcement keeps the plain words", () => {
    expect(read("apps/academorix/mobile/src/app/family-consent.tsx")).toMatch(
      /title=\{t\("familyConsent\.settings\.row"\)\}\s*titleKey="familyConsent\.settings\.row"/,
    );
    const screen = read("apps/academorix/mobile/src/components/ui/screen.tsx");
    expect(screen).toMatch(/<Announce text=\{`\$\{heading\}\. \$\{description\}`\} \/>/);
    expect(read("apps/academorix/mobile/src/components/ui/illustration-panel.tsx")).toMatch(
      /titleKey \? <FallbackText k=\{titleKey\} text=\{title\} \/> : title/,
    );
  });
});
