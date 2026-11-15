/**
 * New section types of the "coach-studio" area (the layered Coach Studio page, boards
 * LandCoachStudioLayers*) — mirrors `apps/web/lib/marketing/content/schema/land/coach-studio.ts`
 * field for field.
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
} from "../../helpers";

const LAYER_KEYS = ["surface", "zones", "players", "runs", "setPieces", "comments", "ai"];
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

export const studioLayersHero = defineSection(
  "studioLayersHero",
  "Coach Studio hero (the board in layers)",
  [
    text("ledeShort", { rows: 2, description: "The lede on a phone (shorter)." }),
    ctaList("ctas"),
    strList("steps", {
      required: true,
      max: 3,
      description: 'The three scroll states, in order ("Lift the layers" …).',
    }),
    str("stepsLabel", {
      required: true,
      description: 'Accessible name of the state chips ("Scroll states").',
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
        strList("pills", { description: "Words painted on the layer's own drawing, in order." }),
      ],
      {
        required: true,
        max: 7,
        description: "Bottom to top. The number shown (01 …) is the place in this list.",
        preview: { select: { title: "title", subtitle: "note" } },
      },
    ),
    obj(
      "words",
      [
        str("lifted", { required: true, description: '"Lifted".' }),
        str("hidden", { required: true, description: '"Hidden".' }),
        str("shown", { required: true, description: 'Read out on a chip that is on ("Shown").' }),
      ],
      { required: true, title: "Layer state words" },
    ),
    text("stackLabel", {
      required: true,
      rows: 2,
      description: "What the stack shows (alt text).",
    }),
    str("legendLabel", {
      required: true,
      description: "Accessible name of the phone's layer list.",
    }),
    obj("note", [str("label", { required: true }), text("body", { required: true, rows: 2 })], {
      description: "The bracketed note beside the stack.",
    }),
    typed("editor", "productShot", {
      required: true,
      description: "The flat editor the layers settle into (a window shot with an empty board).",
    }),
    chips("flatChips"),
    str("flatChipsLabel", {
      required: true,
      description: "Accessible name of the chips under the still editor (reduced motion).",
    }),
  ],
  {
    requireTitle: true,
    description:
      "The board pulled apart into its layers; the state chips settle it into the flat editor.",
  },
);

export const studioScrollStates = defineSection(
  "studioScrollStates",
  "Coach Studio scroll states",
  [
    strList("rail", {
      required: true,
      max: 3,
      description: 'The rail\'s marks ("0% scrolled" …).',
    }),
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
      ],
      { required: true, max: 3, preview: { select: { title: "title", subtitle: "body" } } },
    ),
    typed("editor", "productShot", {
      required: true,
      description: "The flat editor of the third state.",
    }),
  ],
  { requireTitle: true, description: "The hero's three states side by side." },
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

export const studioLayerRow = defineSection(
  "studioLayerRow",
  "Coach Studio lifted layer",
  [
    text("ledeShort", { rows: 2, description: "The lede on a phone (shorter)." }),
    str("layer", { required: true, list: LAYER_KEYS, description: "The lifted layer." }),
    strList("hidden", { list: LAYER_KEYS, description: "Layers switched off in this view." }),
    str("liftNote", {
      description: "The lifted label's line, when it differs from the layer's own.",
    }),
    bool("flip", { description: "The stack on the end side." }),
    str("layout", {
      list: [
        { title: "Stack beside the words", value: "row" },
        { title: "Head on one line, stack beside a shot", value: "wide" },
      ],
      radio: true,
    }),
    text("stackLabel", {
      required: true,
      rows: 2,
      description: "What the stack shows (alt text).",
    }),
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
        str("icon", { list: ["zone", "steps", "share", "ai"] }),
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
        strList("runs", { description: "{n} paints a shirt number." }),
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
          str("label", { required: true }),
          str("meta"),
          num("done", { required: true, integer: true, min: 0 }),
          num("total", { required: true, integer: true, min: 1 }),
        ]),
        text("body", { rows: 2 }),
        strList("actions", { description: "Drawn buttons; the last one is the main one." }),
        str("cap"),
        str("note"),
      ],
      { preview: { select: { title: "title", subtitle: "kind" } } },
    ),
    typed("shot", "productShot", {
      description: "A product shot beside the stack (wide screens).",
    }),
    str("note"),
  ],
  { requireTitle: true, description: "The stack with one layer lifted, beside what it does." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  studioLayersHero,
  studioScrollStates,
  studioRules,
  studioLayerRow,
];
