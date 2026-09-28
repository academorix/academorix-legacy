/**
 * Pricing sections — mirrors `content/schema/pricing.ts`. Money is integer minor units per
 * currency (`priceTable`), authored per region, never FX-converted. An empty price means
 * "priced with the academy" (`null` in the TS model).
 */
import { defineField } from "sanity";

import {
  bool,
  defineSection,
  num,
  obj,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
} from "../helpers";
import { CURRENCIES } from "../lists";

const range = (name: string) =>
  obj(
    name,
    [
      str("label", { required: true }),
      num("min", { required: true }),
      num("max", { required: true }),
      num("step", { required: true, min: 1 }),
      num("initial", { required: true }),
    ],
    { required: true },
  );

export const pricingPlans = defineSection("pricingPlans", "Pricing plans", [
  bool("isPageHeading", { description: "Render the title as the page h1." }),
  num("annualMonthsCharged", {
    required: true,
    integer: true,
    min: 1,
    max: 12,
    description: 'Annual billing charges this many months for twelve (10 → "Save 2 months").',
  }),
  objList(
    "regions",
    "pricingRegion",
    [
      str("currency", { required: true, list: CURRENCIES }),
      str("label", { required: true }),
      str("region", { required: true }),
      str("taxNote", { required: true }),
    ],
    { required: true, preview: { select: { title: "region", subtitle: "currency" } } },
  ),
  objList(
    "plans",
    "pricingPlan",
    [
      str("id", {
        required: true,
        description: "Stable id: /demo?plan=<id>, referenced by other sections.",
      }),
      str("name", { required: true }),
      str("forWho", { required: true }),
      typed("monthly", "priceTable", {
        description: "Per month, billed monthly. Empty = priced with the academy.",
      }),
      str("limits", { required: true }),
      num("maxAthletes", { integer: true, min: 1, description: "Empty = no limit." }),
      num("includedBranches", { integer: true, min: 1, description: "Empty = unlimited." }),
      strList("features", { required: true }),
      typed("cta", "linkRef", { required: true }),
      bool("featured", {
        description: 'The one "Most popular" plan: its CTA is the page\'s one volt action.',
      }),
      str("badge"),
    ],
    { required: true, preview: { select: { title: "name", subtitle: "limits" } } },
  ),
  strList("assurances"),
  text("note"),
]);

export const pricingEstimator = defineSection("pricingEstimator", "Pricing estimator", [
  range("athletes"),
  range("branches"),
  str("extraBranchAddOn", {
    required: true,
    description: "Add-on id (in pricingAddOns) that prices extra branches.",
  }),
  text("note", { required: true }),
  obj(
    "overLimit",
    [
      str("title", { required: true }),
      text("body", { required: true }),
      typed("cta", "linkRef", { required: true }),
    ],
    { required: true },
  ),
  typed("cta", "linkRef"),
]);

export const pricingComparison = defineSection("pricingComparison", "Pricing comparison", [
  strList("planIds", {
    required: true,
    description: "Plan ids in column order (from pricingPlans).",
  }),
  objList(
    "groups",
    "pricingComparisonGroup",
    [
      str("module", { required: true }),
      pictogramField(),
      objList(
        "rows",
        "pricingComparisonRow",
        [
          str("feature", { required: true }),
          defineField({
            name: "values",
            type: "array",
            of: [{ type: "pricingCell" }],
            validation: (r) => r.required().min(1),
          }),
        ],
        { required: true, preview: { select: { title: "feature" } } },
      ),
    ],
    { required: true, preview: { select: { title: "module" } } },
  ),
  text("note"),
]);

export const pricingAddOns = defineSection("pricingAddOns", "Pricing add-ons", [
  objList(
    "items",
    "pricingAddOn",
    [
      str("id", { required: true }),
      str("name", { required: true }),
      text("body", { required: true }),
      typed("price", "priceTable", {
        description: "Per unit. Empty = not priced (e.g. coming soon).",
      }),
      str("unit", { description: 'e.g. "per branch / month".' }),
      str("badge"),
      pictogramField(),
    ],
    { required: true, preview: { select: { title: "name", subtitle: "unit" } } },
  ),
  text("note"),
]);

export const pricingEnterprise = defineSection(
  "pricingEnterprise",
  "Enterprise",
  [
    text("body", { required: true }),
    strList("points", { required: true }),
    typed("cta", "linkRef", { required: true }),
    pictogramField(),
  ],
  { requireTitle: true },
);

export const PRICING_SECTIONS = [
  pricingPlans,
  pricingEstimator,
  pricingComparison,
  pricingAddOns,
  pricingEnterprise,
];
