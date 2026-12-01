/**
 * New section types of the "coach-studio" area (the layered Coach Studio page for every sport,
 * boards LandCoachStudioLayers*, canvas v43) — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/coach-studio.constant.ts` field for field.
 */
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
} from "#constants/schema-types/helpers.constant";

const LAYER_KEYS = ["surface", "zones", "players", "runs", "setPieces", "comments", "ai"];
const BOARD_KEYS = [
  "basketball",
  "volleyball",
  "football",
  "handball",
  "tennis",
  "padel",
  "pool",
  "track",
  "mat",
];
const CHIP_STATES = [
  { title: "On (tint and its mark)", value: "on" },
  { title: "Off (muted, struck eye)", value: "off" },
];

/** `StudioChip`: a chip, on, off or plain. */
const chips = (name = "chips", member = "studioLayerChip") =>
  objList(
    name,
    member,
    [str("label", { required: true }), str("state", { list: CHIP_STATES, radio: true })],
    { preview: { select: { title: "label", subtitle: "state" } } },
  );

const ledeShort = () =>
  text("ledeShort", { rows: 2, description: "The lede on a phone (shorter)." });

const sport = () =>
  str("sport", {
    required: true,
    description: "The hero sport (its key) whose stack this section shows.",
  });

export const studioLayersHero = defineSection(
  "studioLayersHero",
  "Coach Studio hero (the board in layers)",
  [
    ledeShort(),
    ctaList("ctas"),
    str("badge", { description: 'The chip beside the lockup ("On every plan").' }),
    str("lockupLabel", {
      required: true,
      description: 'Accessible name of the lockup ("Studio by Academorix").',
    }),
    str("sportsLabel", { required: true, description: "Accessible name of the sport switch." }),
    objList(
      "sports",
      "studioSport",
      [
        str("key", { required: true, description: "Unique on the page; sections name it." }),
        str("label", { required: true }),
        str("board", { required: true, list: BOARD_KEYS, description: "Which drawing." }),
        str("drill", { required: true, description: 'On the editor bar ("Horns, 5 v 5").' }),
        str("surface", {
          required: true,
          description: 'On the editor bar ("Basketball · half court").',
        }),
        text("stackLabel", {
          required: true,
          rows: 2,
          description: "What the stack shows (alt text).",
        }),
        objList(
          "layers",
          "studioLayer",
          [
            str("key", {
              required: true,
              list: LAYER_KEYS,
              description: "Which drawing the layer shows.",
            }),
            str("title", { required: true }),
            str("note", { required: true, description: "The line under the name." }),
            strList("pills", {
              description: "Words painted on the layer's own drawing, in order.",
            }),
          ],
          {
            required: true,
            max: 7,
            description: "Bottom to top. The number shown (01 …) is the place in this list.",
            preview: { select: { title: "title", subtitle: "note" } },
          },
        ),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "board" } } },
    ),
    str("sport", { required: true, description: "The sport shown first (its key)." }),
    obj(
      "words",
      [
        str("lifted", { required: true, description: '"Lifted".' }),
        str("hidden", { required: true, description: '"Hidden".' }),
        str("shown", { required: true, description: 'Read out on a chip that is on ("Shown").' }),
      ],
      { required: true, title: "Layer state words" },
    ),
    str("legendLabel", {
      required: true,
      description: "Accessible name of the phone's layer list.",
    }),
  ],
  {
    requireTitle: true,
    description: "The picked sport's board pulled apart into its layers, with the sport switch.",
  },
);

export const studioScrollStates = defineSection(
  "studioScrollStates",
  "Coach Studio states (apart, together, one board)",
  [
    ledeShort(),
    sport(),
    objList(
      "states",
      "studioScrollState",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        text("label", {
          required: true,
          rows: 2,
          description: "What the picture shows (alt text).",
        }),
        bool("phone", { description: "Off: left out on a phone." }),
      ],
      { required: true, max: 3, preview: { select: { title: "title", subtitle: "body" } } },
    ),
    typed("shot", "productShot", {
      required: true,
      description: "The flat board of the third state.",
    }),
  ],
  { requireTitle: true, description: "The stack apart, closed up, and as one flat board." },
);

export const studioRules = defineSection(
  "studioRules",
  "Coach Studio layer rules",
  [
    objList(
      "items",
      "studioRule",
      [str("text", { required: true }), bool("phone", { description: "Kept on a phone too." })],
      { required: true, preview: { select: { title: "text" } } },
    ),
  ],
  { requireTitle: true, description: "A statement beside two columns of checks." },
);

const BLOCK_KINDS = [
  { title: "A row of chips", value: "chips" },
  { title: "A card", value: "card" },
  { title: "The Assistant's draft card", value: "draft" },
];

/** `StudioBlock`: a piece of the product drawn in words. */
const blocks = (o: { required?: boolean } = {}) =>
  objList(
    "blocks",
    "studioBlock",
    [
      str("kind", { required: true, list: BLOCK_KINDS, radio: true }),
      str("only", {
        list: [
          { title: "Wide screens only", value: "desktop" },
          { title: "Phones only", value: "phone" },
        ],
      }),
      str("icon", { list: ["zone", "steps", "share", "ai", "players", "plan", "week"] }),
      str("title", { description: "The card's head, or the label over a row of chips." }),
      str("meta"),
      str("badge", { description: 'A status chip at the end of the head ("Staff only").' }),
      objList(
        "fields",
        "studioBlockField",
        [str("label", { required: true }), str("value", { required: true })],
        { preview: { select: { title: "label", subtitle: "value" } } },
      ),
      str("chipIcon", { list: ["check", "eye"] }),
      chips("chips", "studioBlockChip"),
      strList("steps"),
      num("step", { integer: true, min: 0, description: "The current step (0-based)." }),
      strList("runs", { description: "{n} paints a shirt number, [[words]] an attached chip." }),
      objList(
        "week",
        "studioWeekRow",
        [
          str("day", { required: true }),
          str("title", { required: true }),
          str("meta", { required: true }),
          str("chip", { required: true }),
        ],
        { preview: { select: { title: "title", subtitle: "day" } } },
      ),
      objList(
        "messages",
        "studioMessage",
        [
          str("name", { required: true }),
          str("time", { required: true }),
          str("photo", {
            required: true,
            description: "Library id of the official photo (staff only).",
          }),
          text("text", { required: true, rows: 2 }),
          str("mention"),
        ],
        { preview: { select: { title: "name", subtitle: "text" } } },
      ),
      obj("progress", [
        str("label", { description: "Empty when the title already says it (the bar alone)." }),
        str("meta"),
        num("done", { required: true, integer: true, min: 0 }),
        num("total", { required: true, integer: true, min: 1 }),
      ]),
      text("body", { rows: 2 }),
      strList("actions", { description: "Drawn buttons; the last one is the main one." }),
      str("cap"),
      str("note"),
    ],
    { required: o.required, preview: { select: { title: "title", subtitle: "kind" } } },
  );

export const studioLayerRow = defineSection(
  "studioLayerRow",
  "Coach Studio lifted layer",
  [
    ledeShort(),
    sport(),
    str("layer", { required: true, list: LAYER_KEYS, description: "The lifted layer." }),
    bool("flip", { description: "The stack on the end side." }),
    text("stackLabel", {
      required: true,
      rows: 2,
      description: "What the stack shows (alt text).",
    }),
    blocks(),
    str("note", { description: "A small muted line at the end (wide screens)." }),
  ],
  {
    requireTitle: true,
    description: "A sport's stack with one layer lifted, beside what it does.",
  },
);

export const studioSessionPlans = defineSection(
  "studioSessionPlans",
  "Coach Studio session plans",
  [ledeShort(), blocks({ required: true })],
  { requireTitle: true, description: "Words beside the plan cards." },
);

export const studioPresent = defineSection(
  "studioPresent",
  "Coach Studio Present mode",
  [
    ledeShort(),
    typed("shot", "productShot", { required: true, description: "The tablet's screen." }),
    obj(
      "lift",
      [
        str("title", { required: true }),
        str("body", { required: true }),
        str("bodyShort", { description: "The line on a phone (shorter)." }),
      ],
      { required: true, description: "The step control lifted in front of the tablet." },
    ),
  ],
  { requireTitle: true, description: "The tablet cut by its panel, the step control lifted." },
);

export const studioKinds = defineSection(
  "studioKinds",
  "Coach Studio kinds of board",
  [
    ledeShort(),
    objList(
      "kinds",
      "studioKind",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        typed("shot", "productShot", { required: true }),
      ],
      { required: true, max: 3, preview: { select: { title: "title", subtitle: "body" } } },
    ),
  ],
  { requireTitle: true, description: "The three kinds of board side by side." },
);

export const studioNext = defineSection("studioNext", "Coach Studio previous and next", [], {
  description: "The sibling group's previous / next cards, from the navigation document.",
});

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  studioLayersHero,
  studioScrollStates,
  studioRules,
  studioLayerRow,
  studioSessionPlans,
  studioPresent,
  studioKinds,
  studioNext,
];
