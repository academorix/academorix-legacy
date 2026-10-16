/**
 * Pricing sections — mirrors `content/schema/pricing.ts`. Money is integer minor units per
 * currency (`priceTable`: 50 = USD 0.50), authored per region, never FX-converted. An empty
 * price or limit means `null` in the TS model; each field says what that stands for.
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
    description:
      'Yearly billing\'s saving, for the toggle label only (10 → "2 months free"). Prices come from each plan\'s "yearly".',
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
        description: "Stable id: ?plan=<id> in links, referenced by other sections.",
      }),
      str("name", { required: true }),
      str("forWho", { required: true }),
      typed("monthly", "priceTable", {
        description: "Per month, billed monthly. Empty = priced with the academy (set From price).",
      }),
      typed("yearly", "priceTable", {
        description: "Per month, billed yearly (the year is 12 of these). Empty = a contract.",
      }),
      typed("fromPrice", "priceTable", {
        description: 'Per month, "From …" for a plan priced with the academy (Enterprise).',
      }),
      str("limits", { required: true }),
      num("includedAthletes", {
        integer: true,
        min: 1,
        description: "Athletes in the price; more cost the extra-athlete price. Empty = unlimited.",
      }),
      num("maxBranches", {
        integer: true,
        min: 1,
        description: "Most branches allowed. Empty = unlimited.",
      }),
      num("staffLogins", { integer: true, min: 1, description: "Empty = unlimited." }),
      typed("overage", "priceTable", {
        description: "Per extra athlete per month. Empty = no extras (upgrade instead).",
      }),
      num("paymentFeeBps", {
        integer: true,
        min: 0,
        description: "Online payment fee in basis points: 150 = 1.5%. Empty = custom.",
      }),
      num("storageGb", { integer: true, min: 1, description: "Storage in GB. Empty = custom." }),
      strList("features", { required: true }),
      typed("cta", "linkRef", { required: true }),
      bool("featured", {
        description: "The one most popular plan: its CTA is the page's one volt action.",
      }),
      str("badge"),
    ],
    { required: true, preview: { select: { title: "name", subtitle: "limits" } } },
  ),
  strList("assurances"),
  text("note"),
  obj(
    "trialBand",
    [
      str("title", { required: true }),
      str("body", { required: true }),
      typed("cta", "linkRef", { required: true }),
    ],
    {
      title: "Free trial band",
      description:
        'The free trial as a slim band under the plan cards ("Not sure yet?" + "Try every Pro feature free for 15 days"), with the trial sign-up (console:/sign-up). Empty = no band.',
    },
  ),
]);

export const pricingEstimator = defineSection("pricingEstimator", "Pricing estimator", [
  range("athletes"),
  range("branches"),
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
  str("limitsTitle", {
    description:
      "Title of a first group generated from the plans' numbers (athletes, branches, staff, extra athlete, payment fee, storage). Empty = no such group.",
  }),
  pictogramField("limitsPictogram"),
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
        description: "Per unit. Empty = not priced.",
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

export const pricingFounding = defineSection(
  "pricingFounding",
  "Founding offer",
  [
    text("body", { required: true }),
    strList("points", { required: true }),
    strList("terms", {
      required: true,
      description: "The conditions in plain words: the cap, VAT, the price after the offer ends.",
    }),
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
  pricingFounding,
];
