/**
 * New section types of the "pricing" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/pricing.ts` field for field — and the optional
 * fields the 2026-11 design adds to the five pricing sections of `../pricing.ts` (exported here,
 * added there). Numbers are never typed here: prices, allowances and counts come from the price
 * list in code; these fields hold the words around them.
 */
import {
  bool,
  defineSection,
  iconField,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
} from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

const status = () =>
  str("status", { list: SHIP_STATUSES, description: "Leave empty for a shipped part." });

const PLAN_ROW_KEYS = [
  { title: "Athletes", value: "athletes" },
  { title: "Branches", value: "branches" },
  { title: "Staff logins", value: "staff" },
  { title: "AI credits a month", value: "aiCredits" },
  { title: "Storage", value: "storage" },
  { title: "Card fee", value: "cardFee" },
];

/* ---------------------------------------------------------- fields on the existing sections */

/** `pricingPlans.land` */
export const plansLand = obj(
  "land",
  [
    objList(
      "rows",
      "pricingPlanRow",
      [str("key", { required: true, list: PLAN_ROW_KEYS }), str("label", { required: true })],
      {
        required: true,
        description: "The rows of each plan card, in order. Values come from the price list.",
        preview: { select: { title: "label", subtitle: "key" } },
      },
    ),
    str("supportLabel", { required: true }),
    objList(
      "support",
      "pricingPlanSupport",
      [str("id", { required: true, description: "Plan id." }), str("text", { required: true })],
      { required: true, preview: { select: { title: "text", subtitle: "id" } } },
    ),
    str("appsLabel", {
      required: true,
      description: 'Over each card\'s "features", e.g. "Apps included".',
    }),
    str("perMonth", { required: true }),
    str("from", { required: true }),
    str("yearlyLine", { required: true, description: '"{price} a month if billed yearly".' }),
    str("monthlyLine", { required: true, description: '"{price} a month if billed monthly".' }),
    str("contractLine", { required: true }),
    str("headNote"),
  ],
  { title: "2026-11 design", collapsed: true },
);

/** `pricingEstimator.land` */
export const estimatorLand = obj(
  "land",
  [
    obj(
      "staff",
      [
        str("label", { required: true }),
        num("min", { required: true }),
        num("max", { required: true }),
        num("step", { required: true, min: 1 }),
        num("initial", { required: true }),
      ],
      { required: true },
    ),
    str("fewer", { required: true }),
    str("more", { required: true }),
    str("billingLabel", { required: true }),
    str("bestFit", { required: true }),
    str("perMonth", { required: true }),
    str("planLine", {
      required: true,
      description: '"{plan} plan, {athletes} of {included} athletes".',
    }),
    str("planOnly", { required: true, description: '"{plan} plan".' }),
    str("perAthlete", { required: true, description: '"About {price} an athlete."' }),
    str("cardFee", { required: true, description: '"Card fee on family payments: {fee}."' }),
    str("nextPlan", {
      required: true,
      description: '"{plan} would cost {price} for the same academy."',
    }),
    typed("trial", "linkRef", {
      required: true,
      description: "The trial sign-up (console:/sign-up).",
    }),
  ],
  { title: "2026-11 design", collapsed: true },
);

/** `pricingComparison.priceGroup` */
export const comparePriceGroup = obj(
  "priceGroup",
  [
    str("title", { required: true }),
    str("monthly", { required: true }),
    str("yearly", { required: true }),
    str("term", { required: true }),
    str("agreed", { required: true }),
    str("termMonthly", { required: true }),
    str("termMonths", { required: true, description: '"{count} months".' }),
    str("caption", { required: true, description: '"Prices in {currency}".' }),
  ],
  {
    title: "Price group",
    description: "A first group with each plan's price in the visitor's currency. Empty = none.",
    collapsed: true,
  },
);

/** `pricingAddOns.land` */
export const addOnsLand = obj(
  "land",
  [
    objList(
      "items",
      "pricingAddOnLand",
      [
        str("id", { required: true, description: "The add-on's id in Items." }),
        iconField(),
        status(),
        objList(
          "facts",
          "pricingAddOnFact",
          [str("label", { required: true }), str("value", { required: true })],
          { preview: { select: { title: "label", subtitle: "value" } } },
        ),
        bool("featured", { description: "Shown first; the others open under More." }),
      ],
      { required: true, preview: { select: { title: "id", subtitle: "status" } } },
    ),
    str("more", { description: '"See every add-on".' }),
    typed("link", "linkRef"),
  ],
  { title: "2026-11 design", collapsed: true },
);

/** `pricingEnterprise.card` */
export const enterpriseCard = obj(
  "card",
  [
    str("id", { required: true, description: "The plan whose price it shows." }),
    str("from", { required: true }),
    str("perMonth", { required: true }),
    str("note", { required: true }),
    typed("link", "linkRef"),
  ],
  { title: "Plan card", collapsed: true },
);

/* --------------------------------------------------------------------------- new sections */

export const pricingIncluded = defineSection(
  "pricingIncluded",
  "Pricing: on every plan",
  [
    objList(
      "items",
      "pricingIncludedItem",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        iconField(),
        bool("ai", { description: "Draw the Academorix AI mark instead of an icon." }),
        status(),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "status" } } },
    ),
    text("note", { rows: 2 }),
  ],
  { description: "What every plan includes, as cards, with a line for the rest." },
);

export const pricingBand = defineSection(
  "pricingBand",
  "Pricing: dark band",
  [
    text("body", { required: true, rows: 2 }),
    strList("chips"),
    text("note", { rows: 2 }),
    status(),
  ],
  {
    requireTitle: true,
    description: "A dark band: a short claim, one sentence, chips and a footnote.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [pricingIncluded, pricingBand];
