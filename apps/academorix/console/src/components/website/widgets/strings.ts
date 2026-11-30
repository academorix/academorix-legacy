import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import en from "virtual:catalog-part/website/en";
import { use, useCallback } from "react";

import { useT } from "@/components/i18n/i18n";

/*
 * The widget screens' words: `console.website.widgets.*`, a part of the Website editor's lazy
 * catalogue part (`<WebsiteStrings>` loads it; src/build/catalog-parts.plugin.ts). New keys travel in the
 * i18n sidecar until they are merged into the catalogues, so the key type is widened here.
 *
 * `useWordsIn(lang)` reads the same part in ANOTHER language: the preview draws the widget in the
 * language a visitor would see, whatever language the console is in.
 */

export type WidgetKey = `console.website.widgets.${string}`;
type Values = Readonly<Record<string, string | number>>;

/** `t` for the widget keys. */
export function useWidgetT(): (key: WidgetKey, values?: Values) => string {
  const t = useT();
  return useCallback(
    (key: WidgetKey, values?: Values) => t(key as AcademorixMessageKey, values),
    [t],
  );
}

type Catalog = Record<string, string>;

const LOADERS: Record<"ar" | "ru", () => Promise<{ default: Catalog }>> = {
  ar: () => import("virtual:catalog-part/website/ar"),
  ru: () => import("virtual:catalog-part/website/ru"),
};

const parts = new Map<string, Promise<Catalog>>();

/** One request per language; a failure is forgotten (the next render asks again) and gives English. */
function part(lang: "ar" | "ru"): Promise<Catalog> {
  let p = parts.get(lang);
  if (!p) {
    p = LOADERS[lang]().then(
      (m) => m.default,
      () => {
        parts.delete(lang);
        return {};
      },
    );
    parts.set(lang, p);
  }
  return p;
}

/** Fill `{name}` placeholders (the sample words use plain ones only). */
const fill = (message: string, values?: Values): string =>
  values ? message.replace(/\{(\w+)\}/g, (m, k: string) => String(values[k] ?? m)) : message;

/**
 * The widget words in `lang` (suspends while that language's part loads; English fills any gap).
 * Used only inside the preview, under its own Suspense.
 */
export function useWordsIn(lang: string): (key: WidgetKey, values?: Values) => string {
  // The console's sample words exist in English, Arabic and Russian; any other language shows the
  // English sample (the live frame, from the site itself, speaks the real language).
  const own = lang === "ar" || lang === "ru" ? use(part(lang)) : null;
  return useCallback(
    (key: WidgetKey, values?: Values) => fill(own?.[key] ?? en[key] ?? key, values),
    [own],
  );
}
