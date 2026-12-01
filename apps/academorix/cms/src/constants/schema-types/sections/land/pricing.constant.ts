/**
 * New section types of the "pricing" area — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/pricing.constant.ts` field for field — and the optional
 * fields the 2026-11 design adds to the five pricing sections of `../pricing.constant.ts` (exported here,
 * added there). Numbers are never typed here: prices, allowances and counts come from the price
 * list in code; these fields hold the words around them.
 */
import {
  bool,
  ctaList,
  defineSection,
  iconField,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  PRICE_TOKEN_NOTE,
} from "#constants/schema-types/helpers.constant";
import { CURRENCIES, SHIP_STATUSES } from "#constants/schema-types/lists.constant";

const status = () =>
  str("status", { list: SHIP_STATUSES, description: "Leave empty for a shipped part." });

const PLAN_ROW_KEYS = [
  { title: "Athletes", value: "athletes" },
  { title: "Branches", value: "branches" },
  { title: "Academies", value: "academies" },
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
    obj(
      "currency",
      [
        str("label", { required: true, description: 'The picker\'s name, e.g. "Currency".' }),
        str("trigger", { required: true, description: '"{code}, {name}".' }),
        objList(
          "groups",
          "pricingCurrencyGroup",
          [
            str("label", { required: true, description: 'E.g. "Gulf".' }),
            strList("currencies", { required: true, list: CURRENCIES }),
          ],
          { required: true, preview: { select: { title: "label" } } },
        ),
        objList(
          "names",
          "pricingCurrencyName",
          [
            str("currency", { required: true, list: CURRENCIES }),
            str("name", { required: true, description: 'E.g. "UAE dirham".' }),
            str("long", {
              description:
                'The name in the list and the table when longer, e.g. "US dollar, everywhere else".',
            }),
            str("plural", { required: true, description: 'E.g. "UAE dirhams".' }),
            str("country", { description: "The country it is shown for (empty for USD)." }),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "currency" } } },
        ),
        str("geoNote", {
          required: true,
          description: '"Shown in {currency} because you are visiting from {country}."',
        }),
        str("billedNote", { required: true }),
        str("close", { required: true, description: "The phone sheet's close button." }),
      ],
      {
        title: "Currency picker",
        description: "Words of the display-currency picker beside the page head.",
        collapsed: true,
      },
    ),
    strList("phoneRows", {
      list: PLAN_ROW_KEYS,
      description:
        "The rows a card keeps on phones; the support row shows on phones only when this is empty.",
    }),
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
    obj(
      "addOns",
      [
        str("label", { required: true, description: 'Over the switches, e.g. "Add-ons".' }),
        objList(
          "items",
          "pricingEstimatorAddOn",
          [
            str("id", { required: true, description: "The add-on's catalogue id." }),
            str("label", { required: true }),
            objList(
              "prices",
              "pricingEstimatorAddOnPrice",
              [
                str("plan", { required: true, description: "Plan id." }),
                typed("price", "priceTable", {
                  description: "Its monthly price on this plan (from the pricing catalogue).",
                }),
                bool("included", { description: "The plan includes it." }),
              ],
              {
                required: true,
                description: "One entry per plan that sells or includes it.",
                preview: { select: { title: "plan" } },
              },
            ),
            bool("from", { description: 'Its price grows with use: "from {price}".' }),
          ],
          { required: true, preview: { select: { title: "label", subtitle: "id" } } },
        ),
        str("from", { required: true, description: '"from {price}".' }),
        str("unavailable", {
          required: true,
          description: "Shown instead of the switches in a currency without add-on prices.",
        }),
      ],
      { title: "Add-ons", collapsed: true },
    ),
    strList("initialAddOns", { description: "Add-on ids switched on when the page opens." }),
    str("extraAthletes", { description: '"Extra athletes".' }),
    str("vat", { description: '"VAT".' }),
    str("vatValue", { description: '"None charged".' }),
    str("total", { description: '"A month, no VAT charged".' }),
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
    objList(
      "statuses",
      "pricingCompareStatus",
      [str("feature", { required: true, description: "A row's name." }), status()],
      {
        description: "Rows that carry a status chip beside their name.",
        preview: { select: { title: "feature", subtitle: "status" } },
      },
    ),
    objList(
      "groupNotes",
      "pricingCompareGroupNote",
      [str("module", { required: true, description: "A group's name." }), str("note")],
      {
        description: "A line under each group's name on phones.",
        preview: { select: { title: "module", subtitle: "note" } },
      },
    ),
    strList("checkCells", {
      description: 'Cells drawn with a check before their words ("Never counted"), exact texts.',
    }),
    strList("dashCells", {
      description: 'Cells drawn with a dash before their words ("Needs Pro"), exact texts.',
    }),
    str("phoneHint", { description: '"Open a group to see its rows."' }),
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
        str("price", {
          description: "The featured card's price line, from the pricing catalogue.",
        }),
        str("summary", { description: "The featured card's one sentence." }),
        str("slug", {
          description: 'The add-on page slug, e.g. "own-domain": the card links to it.',
        }),
        obj(
          "moment",
          [
            str("alt", {
              required: true,
              description: "What the strip shows, for a screen reader.",
            }),
            objList(
              "words",
              "pricingAddOnMomentWord",
              [str("key", { required: true }), str("text", { required: true })],
              { preview: { select: { title: "key", subtitle: "text" } } },
            ),
          ],
          { description: "The card's drawn moment strip." },
        ),
      ],
      { required: true, preview: { select: { title: "id", subtitle: "status" } } },
    ),
    str("more", { description: '"See every add-on".' }),
    obj(
      "how",
      [
        str("label", { required: true, description: '"How it works".' }),
        str("aria", { required: true, description: 'Accessible name, "How {name} works".' }),
      ],
      { description: "The card's link to the add-on's own page." },
    ),
    typed("link", "linkRef"),
    str("href", {
      description:
        "The teaser on /pricing: only the featured cards, each a link to this address (/pricing/add-ons).",
    }),
    str("label", {
      description: 'The section\'s accessible name when it has no head ("Add-ons").',
    }),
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

export const pricingCurrencies = defineSection(
  "pricingCurrencies",
  "Pricing: every currency",
  [
    str("columnLabel", { required: true, description: 'First column, e.g. "Currency".' }),
    str("yearlyLine", { required: true, description: '"{price} yearly".' }),
    str("fromLine", { required: true, description: '"from {price}".' }),
    str("agreed", { required: true, description: 'Under an agreed price: "yearly price agreed".' }),
    str("currentLabel", {
      required: true,
      description: 'Beside the visitor\'s currency: "Shown above".',
    }),
    strList("points"),
  ],
  {
    description:
      "Every plan in every currency of the price book. Prices come from the page's plans section; names from its currency picker.",
  },
);

export const pricingBestPrice = defineSection(
  "pricingBestPrice",
  "Pricing: best price",
  [
    text("body", { required: true, rows: 2 }),
    status(),
    obj(
      "example",
      [
        str("title", { required: true, description: '"An example month on Pro".' }),
        str("note", { description: '"No VAT charged".' }),
        objList(
          "rows",
          "pricingBestPriceRow",
          [
            str("label", { required: true }),
            str("value", { required: true, description: "Rated by the pricing catalogue." }),
            bool("strong"),
          ],
          { required: true, preview: { select: { title: "label", subtitle: "value" } } },
        ),
        text("footer", { rows: 2 }),
      ],
      { required: true },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The best-price promise: a dark band with an example month rated by the pricing catalogue.",
  },
);

export const pricingFaq = defineSection(
  "pricingFaq",
  "Pricing: questions",
  [
    objList(
      "items",
      "pricingFaqItem",
      [
        str("q", { title: "Question", required: true }),
        text("a", { description: PRICE_TOKEN_NOTE, title: "Answer", required: true }),
      ],
      { required: true, preview: { select: { title: "q", subtitle: "a" } } },
    ),
    bool("structuredData", {
      description: "Emit FAQPage JSON-LD for these questions (one per page).",
    }),
  ],
  {
    requireTitle: true,
    description: "Questions beside the head, the first open.",
  },
);

export const pricingHero = defineSection(
  "pricingHero",
  "Pricing: hero",
  [
    text("body", { required: true, rows: 3 }),
    objList(
      "breadcrumb",
      "pricingHeroCrumb",
      [str("label", { required: true }), str("href", { description: "Empty on the last crumb." })],
      { preview: { select: { title: "label", subtitle: "href" } } },
    ),
    str("breadcrumbLabel", { description: 'The breadcrumb\'s accessible name ("Breadcrumb").' }),
    ctaList("ctas", {
      description: '"Start free trial" is never primary (owner, 15 Nov): leave it secondary.',
    }),
    strList("chips"),
    str("chipsLabel", { description: "The chips' accessible name." }),
    obj(
      "picker",
      [
        str("title", { required: true, description: '"Plan picker".' }),
        str("label", { description: "The picker's accessible name." }),
        str("athletesLabel", { required: true }),
        obj(
          "athletes",
          [
            num("min", { required: true }),
            num("max", { required: true }),
            num("step", { required: true, min: 1 }),
            num("initial", { required: true }),
          ],
          { required: true },
        ),
        obj("branches", [str("label", { required: true }), num("value", { required: true })], {
          required: true,
        }),
        obj("staff", [str("label", { required: true }), num("value", { required: true })], {
          required: true,
        }),
        str("plansLabel", { required: true }),
        str("fits", { required: true, description: '"{plan} fits".' }),
        obj(
          "bill",
          [
            str("title", { required: true }),
            str("sub", { required: true, description: '"{billing}, {currency}, no VAT charged".' }),
            str("planLine", { required: true, description: '"{plan} plan".' }),
            str("athletesLine", {
              required: true,
              description: '"Athletes, {athletes} of {included}".',
            }),
            str("total", { required: true }),
            str("fit", { required: true, description: '"Fits {plan}".' }),
            str("over", { required: true }),
          ],
          { required: true },
        ),
        obj(
          "addOn",
          [
            str("label", { required: true }),
            typed("price", "priceTable", {
              required: true,
              description: "Its monthly price, from the pricing catalogue.",
            }),
          ],
          {},
        ),
      ],
      {
        title: "Plan picker (/pricing)",
        description: "The plan picker and bill preview, priced from the page's plans section.",
        collapsed: true,
      },
    ),
    typed("shot", "productShot", { description: "The page's subject when it is a screen." }),
    obj("toast", [str("title", { required: true }), str("body", { required: true })], {
      description: "The note lifted in front of the subject.",
    }),
  ],
  {
    requireTitle: true,
    description: "A pricing page's own hero: words beside the plan picker or a screen.",
  },
);

export const pricingFounding = defineSection(
  "pricingFounding",
  "Pricing: founding offer",
  [
    text("body", { required: true, rows: 3 }),
    strList("points"),
    typed("apply", "linkRef", { required: true }),
    typed("terms", "linkRef"),
    obj(
      "card",
      [
        str("plan", { required: true }),
        str("chip", { required: true }),
        str("price", {
          required: true,
          description:
            'The large figure: "{months}" (the free months, filled from the offer\'s settings).',
        }),
        str("perMonth", { required: true, description: 'Beside it: "months free".' }),
        str("note", {
          required: true,
          description:
            "Founding {tokens} ({months}, {places}, {noticeDays}, {trialDays}, {plan}) and price tokens.",
        }),
        objList(
          "rows",
          "pricingFoundingRow",
          [str("label", { required: true }), str("value", { required: true })],
          { required: true, preview: { select: { title: "label", subtitle: "value" } } },
        ),
      ],
      { required: true },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The founding offer beside its plan card; drawn only while places remain. Words may carry {months}, {places}, {noticeDays}, {trialDays}, {plan}.",
  },
);

export const pricingNext = defineSection("pricingNext", "Pricing: previous / next", [], {
  description: "The previous / next cards of the Pricing group, above the closing band.",
});

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  pricingHero,
  pricingFounding,
  pricingNext,
  pricingIncluded,
  pricingBand,
  pricingCurrencies,
  pricingBestPrice,
  pricingFaq,
];
