import en from "@academorix/i18n/locales/en/venue.json";
import { createPartLoader, PartStrings } from "@academorix/web-ui/parts";
import type { ReactNode } from "react";

/*
 * The Venue views' words are not in the catalogue the first page loads: they are the `venue` catalogue part
 * (packages/figentra/i18n/assets/lang/<lang>/venue.json, listed in assets/lang/parts.json). English travels with
 * the app's chunk; another language loads when the screens open in it, or when the language changes while they
 * are open. The loader is the shared one (`@academorix/web-ui/parts`). Every Venue route wraps itself in
 * `<VenueStrings>`, so a screen never renders a raw key.
 */
const load = createPartLoader("venue", {
  ar: () => import("@academorix/i18n/locales/ar/venue.json"),
  hi: () => import("@academorix/i18n/locales/hi/venue.json"),
  ur: () => import("@academorix/i18n/locales/ur/venue.json"),
  bn: () => import("@academorix/i18n/locales/bn/venue.json"),
  ml: () => import("@academorix/i18n/locales/ml/venue.json"),
  fil: () => import("@academorix/i18n/locales/fil/venue.json"),
  fa: () => import("@academorix/i18n/locales/fa/venue.json"),
  ru: () => import("@academorix/i18n/locales/ru/venue.json"),
  "zh-Hans": () => import("@academorix/i18n/locales/zh-Hans/venue.json"),
  fr: () => import("@academorix/i18n/locales/fr/venue.json"),
  es: () => import("@academorix/i18n/locales/es/venue.json"),
  "pt-BR": () => import("@academorix/i18n/locales/pt-BR/venue.json"),
  de: () => import("@academorix/i18n/locales/de/venue.json"),
  tr: () => import("@academorix/i18n/locales/tr/venue.json"),
});

export function VenueStrings({ children }: { children: ReactNode }) {
  return (
    <PartStrings en={en} load={load}>
      {children}
    </PartStrings>
  );
}
