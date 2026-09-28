/**
 * Sanity shape → the landing's TS content model (`lib/marketing/content/schema`).
 *
 * The two models match field for field except where Sanity cannot store a TS shape directly:
 *
 * | TS model                               | Sanity                                        |
 * | -------------------------------------- | --------------------------------------------- |
 * | `ComparisonCell` = verdict \| {text}   | `comparisonCell { verdict, text }`            |
 * | `PricingCell`    = verdict \| {text}   | `pricingCell { verdict, text }`               |
 * | `table.rows: string[][]`               | `tableRow { cells[] }`                        |
 * | `PriceTable \| null`, `number \| null` | `priceTable` / number, absent when empty      |
 * | `NavMenu.featured` (union with `kind`) | `featured[0]` of five types (`kind` in GROQ)  |
 *
 * Everything else passes through. Literal unions (icon keys, pictograms…) arrive as the same
 * strings the Studio lists allow, so the final cast only widens what validation already
 * guarantees.
 */
import type { AnyDoc, NavigationDoc, PriceTable, Section } from "@/lib/marketing/content/schema";

import type {
  ComparisonCell as SanityComparisonCell,
  DOC_BY_SLUG_QUERY_RESULT,
  NAVIGATION_QUERY_RESULT,
  PriceTable as SanityPriceTable,
  PricingCell as SanityPricingCell,
} from "./sanity.types";

export type RawDoc = NonNullable<DOC_BY_SLUG_QUERY_RESULT["doc"]>;
type RawSection = RawDoc["sections"][number];

function cell(c: SanityComparisonCell | SanityPricingCell) {
  return c.verdict === "text" ? { text: c.text ?? "" } : c.verdict;
}

function priceTable(p: SanityPriceTable | undefined): PriceTable | null {
  return p ? { AED: p.AED, SAR: p.SAR, USD: p.USD } : null;
}

function normalizeSection(s: RawSection): Section {
  switch (s._type) {
    case "table":
      return { ...s, rows: s.rows.map((r) => r.cells) } as unknown as Section;
    case "comparison":
      return {
        ...s,
        rows: s.rows.map((r) => ({ ...r, values: r.values.map(cell) })),
      } as unknown as Section;
    case "pricingComparison":
      return {
        ...s,
        groups: s.groups.map((g) => ({
          ...g,
          rows: g.rows.map((r) => ({ ...r, values: r.values.map(cell) })),
        })),
      } as unknown as Section;
    case "pricingPlans":
      return {
        ...s,
        plans: s.plans.map((p) => ({
          ...p,
          monthly: priceTable(p.monthly),
          maxAthletes: p.maxAthletes ?? null,
          includedBranches: p.includedBranches ?? null,
        })),
      } as unknown as Section;
    case "pricingAddOns":
      return {
        ...s,
        items: s.items.map((i) => ({ ...i, price: priceTable(i.price) })),
      } as unknown as Section;
    default:
      return s as unknown as Section;
  }
}

export function toDoc(raw: RawDoc): AnyDoc {
  return { ...raw, sections: (raw.sections ?? []).map(normalizeSection) } as unknown as AnyDoc;
}

export function toNavigation(raw: NonNullable<NAVIGATION_QUERY_RESULT>): NavigationDoc {
  return {
    ...raw,
    _id: "navigation",
    menus: raw.menus.map((m) => ({ ...m, featured: m.featured ?? undefined })),
  } as unknown as NavigationDoc;
}
