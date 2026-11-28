/**
 * New section types of the "platform" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/platform.ts` field for field.
 */
import { defineArrayMember, defineField } from "sanity";

import {
  bool,
  ctaList,
  defineSection,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
} from "../../helpers";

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
    str("layout", {
      description: "Unset: plain rows. Proof: three ruled columns side by side.",
      list: [{ title: "Proof (three columns)", value: "proof" }],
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

/* ------------------------------------------------------------- the 25 Nov redesign (ACA-2306) */

const req = { required: true };

/** Mirrors `LinkRef`. */
const linkField = (name: string, o: { required?: boolean } = {}) =>
  obj(name, [str("label", req), str("href", req)], { required: o.required });
const linkList = (name: string, description?: string) =>
  objList(name, "platformLink", [str("label", req), str("href", req)], {
    description,
    preview: { select: { title: "label", subtitle: "href" } },
  });

/** Mirrors `PlatformCard`. */
const platformCards = (name: string, description?: string) =>
  objList(
    name,
    "platformCard",
    [
      str("title", req),
      text("body", { required: true, rows: 2 }),
      str("href", { required: true, description: "The capability's home page." }),
      str("icon", { required: true, list: PLATFORM_ICONS }),
      chipField("Leave empty for a capability that is live on every plan."),
    ],
    { required: true, description, preview: { select: { title: "title", subtitle: "href" } } },
  );

/** Mirrors `PlatformLine`. */
const lines = (name: string) =>
  objList(
    name,
    "platformLine",
    [
      str("label", req),
      pillField("end"),
      amountField("amount"),
      bool("lock", { description: "The end chip is closed to the viewer (a lock before it)." }),
    ],
    { preview: { select: { title: "label" } } },
  );

/** Mirrors `PlatformPhoneScreen`. */
const phoneScreen = (name: string) =>
  obj(
    name,
    [
      str("kicker", { required: true, description: "The small capitals over the title." }),
      str("title", req),
      str("code", { description: "A one-time code (digits)." }),
      str("codeLabel", { description: "The code's accessible name." }),
      strList("steps", { description: "Steps done, drawn as ticked chips." }),
      lines("rows"),
      str("note"),
      str("button", { description: "A button drawn at the foot (not a control)." }),
      strList("tabs", { description: "The app's tab bar, the first one current." }),
    ],
    { required: true },
  );

/** Mirrors `KanbanBoard` (kit/kanban.tsx), as `moduleSplit` holds it. */
const KANBAN_TONES = [
  { title: "Neutral", value: "neutral" },
  { title: "Warning", value: "warn" },
  { title: "Info", value: "info" },
  { title: "Accent", value: "accent" },
  { title: "Success", value: "ok" },
  { title: "Danger", value: "bad" },
];
const kanbanChip = (name: string) =>
  obj(name, [str("label", req), str("tone", { list: KANBAN_TONES, required: true })]);
const kanbanBoard = obj("board", [
  str("label", { required: true, description: "What the board shows, for assistive technology." }),
  str("heading"),
  str("subheading"),
  objList(
    "columns",
    "kanbanColumn",
    [
      str("title", req),
      str("note"),
      str("tone", { list: KANBAN_TONES, required: true }),
      num("count", req),
      objList("cards", "kanbanCard", [
        str("title", req),
        str("meta"),
        str("owner"),
        str("date"),
        kanbanChip("chip"),
        num("moveFrom", { description: "The column this card glides from, once." }),
      ]),
      str("more"),
    ],
    { min: 2 },
  ),
]);

export const platformIntroHero = defineSection(
  "platformIntroHero",
  "Overview hero with the areas as a constellation",
  [
    str("eyebrowNote", { description: "After the label's dot (Everything one academy needs)." }),
    text("body", { required: true, rows: 3 }),
    ctaList("ctas", { required: true, max: 2 }),
    str("replacedLabel", { required: true, description: "The replaced tools' accessible name." }),
    strList("replaced", {
      required: true,
      description: "The tools it replaces (a before → after row, never struck through).",
    }),
    str("replacedBy", { description: "The after chip (Replaced by one record)." }),
    str("replacedItem", {
      description:
        "What a screen reader hears per tool, {tool} the tool ({tool}, replaced by one record).",
    }),
    obj(
      "record",
      [
        str("label", { required: true, description: "The card's accessible name." }),
        str("badge", { required: true, description: "The short tag in the round badge (U12)." }),
        str("title", req),
        str("note", req),
        lines("rows"),
      ],
      { required: true, description: "The sample record in the middle (never a person's name)." },
    ),
    str("areasLabel", { required: true, description: "The constellation's accessible name." }),
    objList(
      "areas",
      "platformAreaLink",
      [
        str("number", req),
        str("label", req),
        str("href", { required: true, description: "An anchor on this page (#money)." }),
        str("icon", { required: true, list: PLATFORM_ICONS }),
      ],
      { required: true, max: 6, preview: { select: { title: "label", subtitle: "href" } } },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The product overview's hero: words and actions, and a sample record with the page's areas around it as links.",
  },
);

export const platformPicture = defineSection(
  "platformPicture",
  "Panel picture with lifts",
  [
    str("note", { description: "The sample-data caption after the lede." }),
    typed("shot", "productShot", { required: true, description: "The console screen." }),
    objList(
      "lifts",
      "platformLift",
      [
        str("place", {
          required: true,
          list: [
            { title: "Over the top edge", value: "top" },
            { title: "Start side, low", value: "start" },
          ],
        }),
        typed("shot", "productShot", { required: true }),
      ],
      { max: 2, preview: { select: { title: "place" } } },
    ),
  ],
  {
    requireTitle: true,
    description: "One live console screen in a panel, with two parts lifted out.",
  },
);

export const platformNumbers = defineSection(
  "platformNumbers",
  "Numbers strip",
  [
    str("label", { required: true, description: "The strip's accessible name." }),
    objList("items", "platformNumber", [str("value", req), str("label", req)], {
      required: true,
      max: 6,
      description: "Only counted or already published numbers.",
      preview: { select: { title: "value", subtitle: "label" } },
    }),
  ],
  { description: "A strip of counted numbers between hairlines." },
);

export const platformDay = defineSection(
  "platformDay",
  "A day at the academy (tabs)",
  [
    str("tabsLabel", { required: true, description: "The tab list's accessible name." }),
    objList(
      "steps",
      "platformDayStep",
      [
        str("time", { required: true, description: "A sample-day time (16:30)." }),
        str("label", { required: true, description: "The tab's caption." }),
        str("title", req),
        text("body", { required: true, rows: 2 }),
        str("href", req),
        str("link", { required: true, description: "The link's words." }),
        momentField,
      ],
      { required: true, min: 2, max: 6, preview: { select: { title: "label", subtitle: "time" } } },
    ),
    str("alsoLabel"),
    linkList("also", "The area's other capabilities."),
  ],
  {
    requireTitle: true,
    description: "The page's one auto-advancing showcase: a tab per moment of the day.",
  },
);

export const platformBento = defineSection(
  "platformBento",
  "Bento of capabilities",
  [
    str("moreLabel", { required: true, description: 'The words at the foot of a tile ("Open").' }),
    objList(
      "tiles",
      "platformBentoTile",
      [
        str("layout", {
          required: true,
          list: [
            { title: "Two columns, two rows", value: "hero" },
            { title: "Two columns", value: "wide" },
            { title: "Three columns", value: "long" },
            { title: "One column", value: "small" },
          ],
        }),
        str("title", req),
        text("body", { rows: 2 }),
        str("href", req),
        str("icon", { list: PLATFORM_ICONS }),
        chipField("Leave empty for a capability that is live on every plan."),
        pillField("tag"),
        obj("visual", [
          str("kind", {
            required: true,
            list: [
              { title: "Board", value: "board" },
              { title: "Moment", value: "moment" },
              { title: "Figure", value: "figure" },
              { title: "Shop", value: "shop" },
            ],
          }),
          kanbanBoard,
          { ...momentField, validation: undefined },
          str("value", { description: "figure" }),
          typed("shot", "productShot", { description: "shop" }),
          shopItems("items"),
        ]),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "layout" } } },
    ),
  ],
  { requireTitle: true, description: "A group of capabilities as tiles of different sizes." },
);

export const platformStory = defineSection(
  "platformStory",
  "Story on a phone (inverse band)",
  [
    str("chaptersLabel", { required: true, description: "The chapters' accessible name." }),
    objList(
      "chapters",
      "platformChapter",
      [str("title", req), text("body", { required: true, rows: 2 }), phoneScreen("screen")],
      { required: true, max: 4, preview: { select: { title: "title" } } },
    ),
    str("phoneLabel", {
      description: "The phone's accessible name (\"The family's app, sample\").",
    }),
    str("checksLabel", { required: true, description: "The checks list's accessible name." }),
    platformCards("checks"),
  ],
  { requireTitle: true, description: "Chapters as tabs, a phone showing each one, and checks." },
);

export const platformCoaching = defineSection(
  "platformCoaching",
  "Card and board in a sport",
  [
    str("sportsLabel", { required: true, description: "The sport picker's accessible name." }),
    objList(
      "sports",
      "platformCoachingSport",
      [
        str("sport", { required: true, description: "Sport registry key." }),
        str("label", { required: true, description: "The sport's name on the picker." }),
        str("position", { required: true, description: "The sample value of the position term." }),
        defineField({
          name: "values",
          type: "array",
          of: [defineArrayMember({ type: "number" })],
          description: "Sample values, one per stat of the sport's card (seconds for times).",
        }),
      ],
      { required: true, max: 4, preview: { select: { title: "sport" } } },
    ),
    obj(
      "card",
      [
        str("label", req),
        str("level", req),
        num("percent", { required: true, min: 0, max: 100 }),
        str("skill", req),
        str("backTitle", req),
        text("backBody", { required: true, rows: 2 }),
        objList("backStats", "platformBackStat", [str("value", req), str("label", req)]),
      ],
      { required: true },
    ),
    str("turnLabel", req),
    objList(
      "terms",
      "platformTerm",
      [
        str("key", {
          required: true,
          list: ["training", "event", "venue", "squad"].map((value) => ({ title: value, value })),
        }),
        str("label", req),
      ],
      { preview: { select: { title: "label", subtitle: "key" } } },
    ),
    str("boardLabel", req),
    linkField("boardLink", { required: true }),
    platformCards("cards"),
  ],
  { requireTitle: true, description: "A card that turns over and a board, in the chosen sport." },
);

export const platformDuo = defineSection(
  "platformDuo",
  "Phone and site side by side",
  [
    str("phoneLabel", req),
    phoneScreen("phone"),
    typed("site", "productShot", { required: true, description: "The academy site." }),
    obj("lead", [str("chip", req), str("text", req), str("count", req)], { required: true }),
    platformCards("cards"),
  ],
  {
    requireTitle: true,
    description: "The family app and the academy site, with the enquiry's path.",
  },
);

export const platformStack = defineSection(
  "platformStack",
  "Scale story",
  [
    objList(
      "layers",
      "platformLayer",
      [
        str("label", req),
        str("kind", {
          required: true,
          list: [
            { title: "Tree of branches", value: "tree" },
            { title: "Assistant line", value: "ai" },
            { title: "Providers", value: "providers" },
            { title: "Linked cards", value: "links" },
          ],
        }),
        str("treeLabel", { description: "tree: the picture's accessible name and caption." }),
        str("root", { description: "tree: the organisation (Elite Sports Academy)." }),
        str("rootNote", { description: "tree: under the organisation (UAE · 3 branches)." }),
        strList("leaves", { description: "tree: branch names, drawn as chips without branches." }),
        objList(
          "branches",
          "platformBranch",
          [
            str("name", req),
            str("place", req),
            num("athletes", { required: true, integer: true, min: 0 }),
            num("attendance", { required: true, integer: true, min: 0, max: 100 }),
            amountField("collected", { required: true }),
          ],
          {
            description:
              "tree: the branches with their figures (sample data); the roll-up sums them.",
            preview: { select: { title: "name", subtitle: "place" } },
          },
        ),
        obj("figureLabels", [str("athletes", req), str("attendance", req), str("collected", req)], {
          description: "tree: the three figures' names.",
        }),
        str("allLabel", { description: "tree: the roll-up's name (All branches)." }),
        chipField("tree: a plan chip."),
        str("text", { description: "ai: the prepared line." }),
        str("aiLabel", { description: "ai: the label every AI output carries (AI-generated)." }),
        pillField("pill", {}),
        text("body", { rows: 2, description: "tree, ai" }),
        linkList("links", "tree"),
        linkField("link"),
        objList("providers", "platformProvider", [str("name", req), chipField("A plan chip.")], {
          description: "providers: live ones only.",
          preview: { select: { title: "name" } },
        }),
        str("note", { description: "providers: under the rail (Works with, not endorsed by)." }),
        platformCards("cards", "links"),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "kind" } } },
    ),
  ],
  { requireTitle: true, description: "A group of capabilities as the scale story (ui.md 5g.2)." },
);

export const platformIndex = defineSection(
  "platformIndex",
  "Index of every capability",
  [
    str("filterLabel", req),
    str("allLabel", req),
    objList(
      "groups",
      "platformIndexGroup",
      [
        str("key", { required: true, description: "A stable id for the filter (money)." }),
        str("title", req),
        objList(
          "items",
          "platformIndexItem",
          [str("title", req), str("href", req), chipField("A plan, add-on or beta chip.")],
          { required: true, preview: { select: { title: "title", subtitle: "href" } } },
        ),
      ],
      { required: true, preview: { select: { title: "title" } } },
    ),
  ],
  { requireTitle: true, description: "Every capability as link rows, a column per area." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  platformHero,
  platformSays,
  platformGroup,
  platformChecklist,
  platformIntroHero,
  platformPicture,
  platformNumbers,
  platformDay,
  platformBento,
  platformStory,
  platformCoaching,
  platformDuo,
  platformStack,
  platformIndex,
];
