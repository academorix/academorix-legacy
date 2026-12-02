import { createPartLoader, PartStrings } from "@academorix/web-ui/parts";
import en from "virtual:catalog-part/venue/en";
import type { ReactNode } from "react";

/*
 * The Venue views' strings (`console.venue*`) are not in the catalogue the first page loads: they are the `venue`
 * catalogue part (packages/figentra/i18n/assets/lang/<lang>/venue.json, locales/parts.json), and the console build serves
 * each language's as `virtual:catalog-part/venue/<lang>` (build/catalog-parts.ts). English travels with the Venue
 * views' chunk; another language loads when a view opens in it. The loader is the shared one
 * (`@academorix/web-ui/parts`), the same the Website editor and the Venue app use. Each Venue route wraps itself.
 */
const load = createPartLoader("venue", {
  ar: () => import("virtual:catalog-part/venue/ar"),
  hi: () => import("virtual:catalog-part/venue/hi"),
  ur: () => import("virtual:catalog-part/venue/ur"),
  bn: () => import("virtual:catalog-part/venue/bn"),
  ml: () => import("virtual:catalog-part/venue/ml"),
  fil: () => import("virtual:catalog-part/venue/fil"),
  fa: () => import("virtual:catalog-part/venue/fa"),
  ru: () => import("virtual:catalog-part/venue/ru"),
  "zh-Hans": () => import("virtual:catalog-part/venue/zh-Hans"),
  fr: () => import("virtual:catalog-part/venue/fr"),
  es: () => import("virtual:catalog-part/venue/es"),
  "pt-BR": () => import("virtual:catalog-part/venue/pt-BR"),
  de: () => import("virtual:catalog-part/venue/de"),
  tr: () => import("virtual:catalog-part/venue/tr"),
});

export function VenueStrings({ children }: { children: ReactNode }) {
  return (
    <PartStrings en={en} load={load}>
      {children}
    </PartStrings>
  );
}
