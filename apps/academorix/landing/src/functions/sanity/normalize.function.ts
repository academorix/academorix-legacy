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
import type {
  AnyDoc,
  LibraryDoc,
  NavigationDoc,
  PriceTable,
  Section,
  SiteSettingsDoc,
} from "../../constants/marketing/content/schema";

import type {
  ComparisonCell as SanityComparisonCell,
  DOC_BY_SLUG_QUERY_RESULT,
  LIBRARY_BY_SLUG_QUERY_RESULT,
  NAVIGATION_QUERY_RESULT,
  PriceTable as SanityPriceTable,
  SITE_SETTINGS_QUERY_RESULT,
  PricingCell as SanityPricingCell,
} from "../../types/sanity/sanity.types.type";

export type RawDoc = NonNullable<DOC_BY_SLUG_QUERY_RESULT["doc"]>;
type RawSection = RawDoc["sections"][number];

function cell(c: SanityComparisonCell | SanityPricingCell) {
  return c.verdict === "text" ? { text: c.text ?? "" } : c.verdict;
}

function priceTable(p: SanityPriceTable | undefined): PriceTable | null {
  if (!p) return null;
  const { AED, SAR, USD, QAR, KWD, BHD, OMR } = p;
  return { AED, SAR, USD, QAR, KWD, BHD, OMR };
}

/**
 * The one place Sanity's generated shape is read as the landing's content model. The two match
 * field for field (see the table above) once the cells below are reshaped, and the Studio lists
 * allow only the model's literals, so this widens what validation already guarantees.
 */
function fromSanity<T>(value: unknown): T {
  return value as T;
}

function normalizeSectionShape(s: RawSection): unknown {
  switch (s._type) {
    case "table":
      return { ...s, rows: s.rows.map((r) => r.cells) };
    case "comparison":
      return {
        ...s,
        rows: s.rows.map((r) => ({ ...r, values: r.values.map(cell) })),
      };
    case "pricingComparison":
      return {
        ...s,
        groups: s.groups.map((g) => ({
          ...g,
          rows: g.rows.map((r) => ({ ...r, values: r.values.map(cell) })),
        })),
      };
    case "pricingPlans":
      return {
        ...s,
        plans: s.plans.map((p) => ({
          ...p,
          monthly: priceTable(p.monthly),
          yearly: priceTable(p.yearly),
          fromPrice: priceTable(p.fromPrice),
          overage: priceTable(p.overage),
          includedAthletes: p.includedAthletes ?? null,
          maxBranches: p.maxBranches ?? null,
          staffLogins: p.staffLogins ?? null,
          paymentFeeBps: p.paymentFeeBps ?? null,
          storageGb: p.storageGb ?? null,
        })),
      };
    case "pricingAddOns":
      return {
        ...s,
        items: s.items.map((i) => ({ ...i, price: priceTable(i.price) })),
      };
    default:
      return s;
  }
}

function normalizeSection(s: RawSection): Section {
  return fromSanity<Section>(normalizeSectionShape(s));
}

export function toDoc(raw: RawDoc): AnyDoc {
  return fromSanity<AnyDoc>({ ...raw, sections: (raw.sections ?? []).map(normalizeSection) });
}

export function toNavigation(raw: NonNullable<NAVIGATION_QUERY_RESULT>): NavigationDoc {
  return fromSanity<NavigationDoc>({
    ...raw,
    _id: "navigation",
    menus: raw.menus.map((m) => ({ ...m, featured: m.featured ?? undefined })),
  });
}

/**
 * Site settings pass through: the Sanity shape matches `SiteSettingsDoc` field for field. Sanity
 * is the only source, so a field added to the model must be imported before the code ships.
 */
export function toSiteSettings(raw: NonNullable<SITE_SETTINGS_QUERY_RESULT>): SiteSettingsDoc {
  return { ...fromSanity<SiteSettingsDoc>(raw), _id: "siteSettings" };
}

export type RawLibraryDoc = NonNullable<LIBRARY_BY_SLUG_QUERY_RESULT["doc"]>;

/**
 * A library document: the file asset reference becomes its URL (`fileUrl`, absent until a file
 * is uploaded), a template's `files` keep only the formats that exist (absent when none does), and
 * GROQ's `null`s for unset optional fields are dropped.
 */
export function toLibraryDoc(raw: RawLibraryDoc): LibraryDoc {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === "file" || v === null || v === undefined) continue;
    if (k === "files") {
      const files = Object.fromEntries(
        Object.entries(v as Record<string, unknown>).filter(
          ([, url]) => typeof url === "string" && url !== "",
        ),
      );
      if (Object.keys(files).length) out.files = files;
      continue;
    }
    out[k] = v;
  }
  return fromSanity<LibraryDoc>(out);
}
