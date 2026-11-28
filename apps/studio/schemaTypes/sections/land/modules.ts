/**
 * New section types of the "modules" area (the capability page template, /product/<slug>) —
 * mirrors `apps/web/lib/marketing/content/schema/land/modules.ts` field for field (the field guide
 * is the comment at the top of that file). Prices and counts in the words are written from the
 * price book when the seed is built: edit them there, not here.
 */
import {
  bool,
  ctaList,
  defineSection,
  iconField,
  num,
  obj,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
  PRICE_TOKEN_NOTE,
} from "../../helpers";
import { SHIP_STATUSES } from "../../lists";
import { playerCardFields, playerCardLabelFields } from "./home";

const req = { required: true };
const kebab = { pattern: /^[a-z0-9-]+$/, name: "kebab-case" };
const status = (description = "Leave empty for a shipped part.") =>
  str("status", { list: SHIP_STATUSES, description });
const shot = (name = "shot", o: { required?: boolean; description?: string } = {}) =>
  typed(name, "productShot", o);

/**
 * The app's holo player cards drawn as a scene in place of its captured cards (owner, 28 Nov, round
 * 2; mirrors `ModuleHoloCards`): the cards and the words every card shares.
 */
export const holoCards = (section: string) =>
  obj(
    "holoCards",
    [
      objList("cards", `${section}HoloCard`, playerCardFields(), {
        required: true,
        description: "The cards, in the order the row shows them.",
        preview: { select: { title: "name", subtitle: "sport" } },
      }),
      obj("labels", playerCardLabelFields(), {
        required: true,
        description: "The words every player card shares.",
      }),
    ],
    { description: "The app's holo player cards, drawn in place of the scene's shots." },
  );

/** `ModuleCheck`: one point with its chips. */
const checks = (name: string, required = true) =>
  objList(
    name,
    "moduleCheck",
    [
      str("text", req),
      str("status", { list: [{ title: "Coming", value: "coming" }] }),
      str("plan", { description: 'A plan chip, e.g. "Pro and up".' }),
      strList("logos", {
        description: "Providers named on the point, as the product code lists them.",
      }),
    ],
    { required },
  );

const guides = () =>
  bool("guides", {
    fieldset: "display",
    description: "No longer drawn (no rule lines down a page). Kept so old documents still load.",
    hidden: true,
  });

/** Shorter words the phone board uses in place of the title and the lede (below 768 px). */
const phoneWords = () => [
  str("phoneTitle", {
    fieldset: "display",
    description: "The title the phone board uses, if shorter.",
  }),
  text("phoneLede", {
    fieldset: "display",
    rows: 2,
    description: "The lede the phone board uses.",
  }),
];

/** `look`: the board's drawing of the template (standard, or bold: 52 px titles, halves head). */
const look = () =>
  str("look", {
    fieldset: "display",
    list: [
      { title: "Standard", value: "standard" },
      { title: "Bold (large titles, hairlines between sections)", value: "bold" },
    ],
    radio: true,
  });

/** `KanbanBoard`: the console's kanban drawn in HTML (kit/kanban.tsx). Mirrors the web schema. */
const KANBAN_TONES = [
  { title: "Neutral", value: "neutral" },
  { title: "Warning", value: "warn" },
  { title: "Info", value: "info" },
  { title: "Accent", value: "accent" },
  { title: "Success", value: "ok" },
  { title: "Danger", value: "bad" },
];
const kanbanChip = (name: string) =>
  obj(name, [str("label", req), str("tone", { list: KANBAN_TONES, required: true })], {
    description: "An icon and words; the colour is never the only signal.",
  });
const kanbanCard = objList(
  "cards",
  "kanbanCard",
  [
    str("title", { required: true, description: "The person or thing the card is about." }),
    str("meta", { description: "Age, team, sport: a muted line." }),
    str("owner", { description: "The owner's name (the card draws initials). Empty: unassigned." }),
    str("date", { description: "A short date or time." }),
    kanbanChip("chip"),
    num("moveFrom", {
      description:
        "Zero-based index of the column this card arrived from: it glides from there once when the board comes into view.",
    }),
  ],
  { required: true },
);
const kanbanColumns = objList(
  "columns",
  "kanbanColumn",
  [
    str("title", { required: true, description: "The status word." }),
    str("note", { description: "A muted line under the head." }),
    str("tone", { list: KANBAN_TONES, required: true }),
    num("count", { required: true, description: "The column's real count." }),
    kanbanCard,
    str("more", { description: "A foot line when the column holds more than it shows." }),
  ],
  { required: true, min: 2 },
);
const kanbanBoard = (name = "board") =>
  obj(
    name,
    [
      str("label", {
        required: true,
        description: "What the board shows, for assistive technology.",
      }),
      str("heading", { description: "A page head over the columns." }),
      str("subheading"),
      obj("session", [
        str("team", req),
        str("detail"),
        str("when", req),
        kanbanChip("chip"),
        str("place"),
        str("placesLabel", req),
        str("placesValue", req),
        num("fill", { required: true, description: "0 to 100: how full the session is." }),
        str("fillLabel", { required: true, description: "The bar's description in words." }),
        str("placesNote"),
        str("coach", req),
        str("coachNote"),
      ]),
      kanbanColumns,
    ],
    {
      description:
        "The screen drawn as the console's kanban instead of the picture (the picture stays as the fallback).",
    },
  );

export const moduleHero = defineSection(
  "moduleHero",
  "Capability hero",
  [
    str("eyebrowNote", { description: "Words after the label, behind a dot." }),
    str("markStyle", {
      list: [
        { title: "Mark-coloured letters", value: "ink" },
        { title: "Lime slab", value: "slab" },
      ],
      radio: true,
    }),
    text("body", { required: true, rows: 3 }),
    ctaList("ctas"),
    str("note", { description: "A fine line under the actions." }),
    str("layout", {
      list: [
        { title: "Centred, scene below", value: "center" },
        { title: "Words beside the scene", value: "split" },
      ],
      radio: true,
    }),
    shot("shot", { required: true, description: "The hero scene." }),
    kanbanBoard(),
    num("sceneHeight", {
      description: "How much of the scene shows before the hero ends (board px at 1200 wide).",
    }),
    shot("phoneShot", { description: "The phone composition of the scene." }),
    holoCards("moduleHero"),
    bool("bleed", {
      description:
        "The scene runs to the window's edges (the shot is the whole 1440 px window width). The phone composition stays in the column.",
    }),
  ],
  { requireTitle: true, description: "The page's own hero, with its scene." },
);

const figure = objList(
  "figures",
  "moduleFigure",
  [
    str("anchor", { regex: kebab, description: "In-page anchor of this figure." }),
    str("title"),
    text("body", { rows: 2 }),
    status(),
    str("statusLabel", {
      description:
        "The chip's own words in place of the site's word for the status, e.g. \"In the family app: Coming\".",
    }),
    str("plan", { description: 'A plan chip, e.g. "Pro and up".' }),
    shot("shot", { required: true }),
    kanbanBoard(),
    shot("phoneShot", { description: "The phone board's own crop of this screen (below 768 px)." }),
    bool("phoneHide", { description: "Leave this figure out at phone width." }),
  ],
  { required: true },
);

/** How a section's head is shaped; sections of one page should not repeat a shape (PAGE-TYPES 20). */
const headLayoutField = (extra: { title: string; value: string }[] = []) =>
  str("headLayout", {
    list: [
      { title: "Title and lede side by side", value: "split" },
      { title: "Stacked at the start", value: "stack" },
      { title: "Centred", value: "center" },
      ...extra,
    ],
    radio: true,
  });

export const moduleOverview = defineSection(
  "moduleOverview",
  "Capability overview (framed screens)",
  [
    headLayoutField(),
    str("layout", {
      list: [
        { title: "Three", value: "three" },
        { title: "Two (7 to 5)", value: "two" },
        { title: "One wide, then two", value: "wideTwo" },
      ],
      radio: true,
    }),
    bool("panel", {
      description: "Put the screens on one white panel with its shadow on the page ground.",
    }),
    typed("link", "linkRef"),
    status("A chip after the lede."),
    str("statusNote"),
    figure,
    text("footnote", { rows: 2 }),
    guides(),
    look(),
    ...phoneWords(),
  ],
  { description: "Two or three framed screens with a caption under each." },
);

export const moduleCards = defineSection(
  "moduleCards",
  "Capability cards (points)",
  [
    headLayoutField([
      { title: "Head at the start, cards stacked beside it (5 to 7)", value: "duo" },
    ]),
    objList("cards", "moduleCard3", [str("title", req), checks("items")], {
      required: true,
      max: 3,
    }),
    guides(),
    look(),
    ...phoneWords(),
  ],
  { description: "Three cards, each a title and its points." },
);

export const moduleSplit = defineSection(
  "moduleSplit",
  "Capability split (words beside a scene)",
  [
    text("quote", { rows: 2 }),
    str("quoteStyle", {
      list: [
        { title: "Problem line (red edge)", value: "pain" },
        { title: "Quote", value: "quote" },
      ],
      radio: true,
    }),
    text("body"),
    text("phoneBody", { rows: 2, description: "The body the phone board uses, if shorter." }),
    objList("points", "modulePoint", [
      iconField("icon"),
      str("title", req),
      text("body", { required: true, rows: 2 }),
    ]),
    strList("checks", { title: "Points" }),
    objList("groups", "moduleSplitGroup", [str("title", req), checks("items")], {
      description: "Groups of points under a small uppercase title each.",
    }),
    typed("link", "linkRef"),
    str("scene", {
      list: [
        { title: "Bleeds off the edge", value: "bleed" },
        { title: "In a tray", value: "tray" },
        { title: "Plain, in its column", value: "plain" },
        { title: "On a tablet", value: "tablet" },
      ],
      radio: true,
    }),
    num("sceneWidth", {
      description: "A tray scene narrower than its column: its board width (px).",
    }),
    shot(),
    shot("phoneShot"),
    holoCards("moduleSplit"),
    obj("card", [
      pictogramField(),
      iconField("icon"),
      str("title", req),
      status(),
      text("body", { required: true, rows: 2 }),
      typed("link", "linkRef"),
    ]),
    bool("flip", { description: "Put the scene on the reading-start side." }),
    guides(),
    look(),
    ...phoneWords(),
  ],
  { description: "Words beside a cropped screen that bleeds off its band." },
);

export const moduleSays = defineSection(
  "moduleSays",
  "Capability statements",
  [
    str("note", { description: "A sample-data line above." }),
    objList("items", "moduleSay", [str("title", req), text("body", { required: true, rows: 2 })], {
      required: true,
    }),
  ],
  { description: "Three statements under hairlines." },
);

export const modulePlans = defineSection(
  "modulePlans",
  "Capability plans",
  [
    objList(
      "plans",
      "modulePlan",
      [
        str("name", req),
        str("count", req),
        str("body", req),
        str("price", { required: true, description: "Written from the price book." }),
        bool("highlight"),
      ],
      { required: true },
    ),
    obj("extra", [
      str("title", req),
      status(),
      text("body", { required: true }),
      typed("link", "linkRef"),
      shot(),
    ]),
  ],
  { description: "Plan cards and an add-on row." },
);

export const moduleChecklist = defineSection(
  "moduleChecklist",
  "Capability checklist",
  [
    str("layout", {
      list: [
        { title: "Columns", value: "columns" },
        { title: "Rows", value: "rows" },
      ],
      radio: true,
    }),
    str("marker", {
      list: [
        { title: "Slash", value: "slash" },
        { title: "Check", value: "check" },
      ],
      radio: true,
    }),
    objList(
      "groups",
      "moduleCheckGroup",
      [
        str("title", req),
        str("note"),
        iconField("icon", { description: "The icon in the card's tile; without one, its number." }),
        checks("items"),
      ],
      { required: true },
    ),
    guides(),
    look(),
    ...phoneWords(),
  ],
  { description: "Everything the capability does, in groups." },
);

export const moduleCase = defineSection(
  "moduleCase",
  "Capability sample case",
  [
    str("eyebrowNote"),
    str("sample", { required: true, description: 'The chip on the card: "Sample".' }),
    str("kicker", req),
    str("kickerNote"),
    str("caseTitle", req),
    str("caseStyle", {
      list: [
        { title: "Plain", value: "plain" },
        { title: "Display", value: "display" },
      ],
      radio: true,
    }),
    text("body", { rows: 2 }),
    objList(
      "steps",
      "moduleStep",
      [str("time"), str("lead", req), text("text", { required: true, rows: 2 })],
      { required: true },
    ),
    shot("shot", { required: true }),
    shot("phoneShot", { description: "The phone board's crop of the screen (below 768 px)." }),
    text("footnote", { rows: 2 }),
    guides(),
    look(),
    ...phoneWords(),
  ],
  { description: "A sample case: the story beside a screen." },
);

export const moduleFaq = defineSection(
  "moduleFaq",
  "Capability questions",
  [
    objList(
      "items",
      "moduleQa",
      [str("q", req), text("a", { description: PRICE_TOKEN_NOTE, required: true })],
      {
        required: true,
      },
    ),
    ...phoneWords(),
  ],
  { description: "Questions beside their head." },
);

export const moduleRelated = defineSection(
  "moduleRelated",
  "Capability related pages",
  [
    str("linkLabel", req),
    str("previousLabel", {
      description:
        'The row\'s arrow words, e.g. "Previous pages". With both, the cards sit on the sideways row.',
    }),
    str("nextLabel", { description: 'E.g. "Next pages".' }),
    objList("items", "moduleRelatedItem", [str("title", req), str("body", req), str("href", req)], {
      required: true,
    }),
  ],
  { description: "A row of link cards." },
);

const sibling = (name: string) =>
  obj(name, [str("name", req), str("href", req), str("brief", req)], { required: true });

export const moduleSiblings = defineSection(
  "moduleSiblings",
  "Capability previous / next",
  [
    typed("all", "linkRef", { required: true }),
    str("prevLabel", req),
    str("nextLabel", req),
    sibling("prev"),
    sibling("next"),
  ],
  { requireTitle: true, description: "Previous / next cards for the sibling pages." },
);

export const moduleClosing = defineSection(
  "moduleClosing",
  "Capability closing band",
  [typed("primary", "ctaLink", { required: true }), typed("secondary", "ctaLink"), str("fine")],
  { requireTitle: true, description: "The light closing band with the one lime action." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  moduleHero,
  moduleOverview,
  moduleCards,
  moduleSplit,
  moduleSays,
  modulePlans,
  moduleChecklist,
  moduleCase,
  moduleFaq,
  moduleRelated,
  moduleSiblings,
  moduleClosing,
];
