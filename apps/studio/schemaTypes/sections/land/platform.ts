/**
 * New section types of the "platform" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/platform.ts` field for field.
 */
import { defineArrayMember, defineField } from "sanity";

import { bool, ctaList, defineSection, num, obj, objList, str, strList, text } from "../../helpers";

/** Mirrors `PLATFORM_ICONS` (the glyph on a capability card's tile). */
const PLATFORM_ICONS = [
  "calendar",
  "display",
  "personPlus",
  "dashboard",
  "upload",
  "power",
  "card",
  "book",
  "payroll",
  "plug",
  "tag",
  "receipt",
  "shieldCheck",
  "heart",
  "lock",
  "eye",
  "warning",
  "personCheck",
  "sealCheck",
  "comment",
  "shield",
  "target",
  "board",
  "cup",
  "video",
  "watch",
  "phone",
  "globe",
  "megaphone",
  "palette",
  "persons",
  "pin",
  "tree",
  "ai",
  "apps",
  "code",
  "database",
  "landmark",
  "bag",
].map((value) => ({ title: value, value }));

const CHIP_KINDS = [
  { title: "Coming (not shipped)", value: "coming" },
  { title: "Beta", value: "beta" },
  { title: "Plan (sold from a plan upward)", value: "plan" },
  { title: "Add-on", value: "addon" },
];

/** Mirrors `PlatformChip`. */
const chipField = (description: string) =>
  obj(
    "chip",
    [
      str("kind", { required: true, list: CHIP_KINDS }),
      str("label", {
        required: true,
        description: 'In the board\'s words: "Coming", "Medals coming", "Business+", "Add-on".',
      }),
    ],
    { description },
  );

/** Mirrors `PlatformAmount`: a sample amount in integer minor units. */
const amountField = (name: string, o: { required?: boolean } = {}) =>
  obj(
    name,
    [
      num("minor", { required: true, integer: true, description: "Minor units (fils, cents)." }),
      str("currency", { required: true, description: "ISO code (AED)." }),
    ],
    { required: o.required },
  );

/** Mirrors `PlatformPill`. */
const pillField = (name: string, o: { required?: boolean } = {}) =>
  obj(
    name,
    [
      str("text", { required: true }),
      str("tone", {
        list: [
          { title: "Success chip", value: "ok" },
          { title: "Accent chip", value: "new" },
          { title: "Plain chip", value: "plain" },
          { title: "Quiet words", value: "muted" },
        ],
      }),
      bool("check", { description: "Draw the tick before the words." }),
    ],
    { required: o.required },
  );

/** Mirrors `PlatformShopItem`. */
const shopItems = (name: string) =>
  objList(
    name,
    "platformShopItem",
    [str("name", { required: true }), amountField("price", { required: true }), str("note")],
    { preview: { select: { title: "name", subtitle: "note" } } },
  );

const MOMENT_KINDS = [
  "rows",
  "figure",
  "flow",
  "spark",
  "shop",
  "code",
  "person",
  "level",
  "board",
  "bubble",
  "chips",
  "site",
  "kpis",
  "ai",
  "tree",
  "toggles",
].map((value) => ({ title: value, value }));

/**
 * Mirrors `PlatformMoment` (a union keyed by `kind`): one object with every kind's fields; the
 * kind decides which are read.
 */
const momentField = obj(
  "moment",
  [
    str("kind", { required: true, list: MOMENT_KINDS }),
    objList(
      "rows",
      "platformMomentRow",
      [str("time"), str("label", { required: true }), pillField("end", { required: true })],
      { description: "rows", preview: { select: { title: "label", subtitle: "time" } } },
    ),
    str("value", { description: "figure: the big number (or use amount)." }),
    amountField("amount"),
    str("unit", { description: "figure: the words after the number." }),
    num("percent", { min: 0, max: 100, description: "figure, level: the bar, 0 to 100." }),
    pillField("chip"),
    str("note", { description: "figure, spark, code, person, level, chips: the quiet line." }),
    objList(
      "steps",
      "platformMomentStep",
      [str("value", { required: true }), str("label", { required: true }), bool("on")],
      { description: "flow", preview: { select: { title: "label", subtitle: "value" } } },
    ),
    defineField({
      name: "heights",
      type: "array",
      of: [defineArrayMember({ type: "number" })],
      description: "spark: bar heights, 0 to 100.",
    }),
    shopItems("items"),
    str("digits", { description: "code" }),
    str("name", { description: "person" }),
    str("photo", { description: "person: the library id of the official photo (img-0NN)." }),
    str("photoLabel", { description: "person: the photo's accessible name." }),
    str("title", { description: "level" }),
    str("text", { description: "bubble, ai" }),
    strList("chips", { description: "chips" }),
    str("button", { description: "site" }),
    objList(
      "kpis",
      "platformMomentKpi",
      [str("label", { required: true }), str("value"), amountField("amount")],
      { description: "kpis" },
    ),
    str("root", { description: "tree" }),
    strList("leaves", { description: "tree" }),
    objList("toggles", "platformMomentToggle", [str("label", { required: true }), bool("on")], {
      description: "toggles",
    }),
  ],
  { required: true },
);

export const platformHero = defineSection(
  "platformHero",
  "Overview hero with capability tiles",
  [
    str("eyebrowNote", { description: "After the label's dot (Everything one academy needs)." }),
    text("body", { required: true, rows: 3 }),
    ctaList("ctas", { required: true, max: 2 }),
    str("tilesLabel", { required: true, description: "The tile grid's accessible name." }),
    objList(
      "tiles",
      "platformTile",
      [
        str("title", { required: true }),
        str("href", { description: "Empty for a capability still coming (not a link)." }),
        str("icon", { required: true, list: PLATFORM_ICONS }),
        chipField("Leave empty for a capability that is live on every plan."),
        momentField,
        pillField("summary", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "href" } } },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The product overview's own hero: label, display line, lede and actions, then a tile per capability with one drawn moment.",
  },
);

export const platformSays = defineSection(
  "platformSays",
  "Three statements",
  [
    str("note", { description: "The caption line over the statements." }),
    objList(
      "items",
      "platformSay",
      [str("title", { required: true }), text("body", { required: true, rows: 2 })],
      { required: true, min: 1, max: 3, preview: { select: { title: "title", subtitle: "body" } } },
    ),
  ],
  { description: "The product overview: three short statements in display type under the hero." },
);

export const platformGroup = defineSection(
  "platformGroup",
  "Capability group",
  [
    str("moreLabel", {
      required: true,
      description: 'The words at the foot of each card ("Open").',
    }),
    objList(
      "cards",
      "platformCard",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        str("href", { required: true, description: "The capability's home page." }),
        str("icon", { required: true, list: PLATFORM_ICONS }),
        chipField("Leave empty for a capability that is live on every plan."),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "href" } } },
    ),
    obj(
      "wide",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 3 }),
        str("icon", { required: true, list: PLATFORM_ICONS }),
        str("href", { description: "Empty: the card is not a link." }),
        chipField("The capability's status."),
        shopItems("items"),
      ],
      { description: "A capability drawn across the whole row under the cards (the Shop)." },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The product overview: one group of capabilities (label as eyebrow, the pain as title), a card per capability page.",
  },
);

export const platformChecklist = defineSection(
  "platformChecklist",
  "Rows of points",
  [
    str("mark", {
      required: true,
      list: [
        { title: "Clock (what follows launch)", value: "coming" },
        { title: "Check", value: "check" },
      ],
      radio: true,
    }),
    objList(
      "groups",
      "platformChecklistRow",
      [str("title", { required: true }), strList("items", { required: true })],
      { required: true, preview: { select: { title: "title" } } },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The product overview: rows of short points, each row named on the reading-start side.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  platformHero,
  platformSays,
  platformGroup,
  platformChecklist,
];
