import type { ComponentType } from "react";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type {
  AnyDoc,
  LinkRef,
  PriceTable,
  Section,
  SiteSettingsDoc,
  TrialBand,
} from "@/src/constants/marketing/content";

/** A plan as other pages summarise it (home / core `pricingTeaser`), from the pricing document. */
export interface PlanSummary {
  id: string;
  name: string;
  forWho: string;
  /** Per month, billed monthly, per currency (minor units). `null` = priced with the academy. */
  monthly: PriceTable | null;
  /** "From" price per month for a plan priced with the academy. */
  fromPrice?: PriceTable | null;
  limits: string;
  featured?: boolean;
  cta: LinkRef;
}

/** Page-independent content every section may need, loaded once per page on the server. */
export interface SiteContext {
  locale: Locale;
  settings: SiteSettingsDoc;
  /** Plans from the pricing document (only loaded when the page has a `pricingTeaser`). */
  plans: readonly PlanSummary[];
  /** The pricing document's free-trial band, when it has one (the teaser shows it too). */
  trialBand: TrialBand | null;
  /** The pricing document's footnote (VAT not currently charged, card fees), under any teaser prices. */
  priceNote: string | null;
  /** Sport registry key → the sport document's title in this locale. */
  sportNames: Readonly<Record<string, string>>;
}

/** What every section component receives. */
export interface SectionProps<S extends Section> {
  section: S;
  /** The document being rendered (for context such as its title or path). */
  doc: AnyDoc;
  site: SiteContext;
}

/** A `_type → component` map for a slice of the section union. */
export type SectionRenderers<S extends Section> = {
  [K in S["_type"]]: ComponentType<SectionProps<Extract<S, { _type: K }>>>;
};
