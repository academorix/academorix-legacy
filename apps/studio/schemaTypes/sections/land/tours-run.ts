/**
 * New section types of the "tours-run" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/tours-run.ts` field for field (the field guide is the
 * comment at the top of that file). They extend the capability template's hero and split with what
 * the Pay, Finance, Coaching, app and Messaging boards add. Prices and fees in the words are written
 * from the price book when the seed is built: edit them there, not here.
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
} from "../../helpers";
import { SHIP_STATUSES } from "../../lists";
import { holoCards } from "./modules";

const req = { required: true };
const status = (name = "status", description = "Leave empty for a shipped part.") =>
  str(name, { list: SHIP_STATUSES, description });
const shot = (name = "shot", o: { required?: boolean; description?: string } = {}) =>
  typed(name, "productShot", o);

/** `RunStore`: a store tile ("iPhone" + "App Store"). */
const stores = () =>
  objList("stores", "runStore", [
    str("platform", { required: true, description: '"iPhone", "Android".' }),
    str("store", { required: true, description: '"App Store", "Google Play".' }),
    str("href", { description: "The listing, else the download page. Empty: a tile only." }),
    status(),
    str("label", { description: "Accessible name of the link." }),
  ]);

export const runHero = defineSection(
  "runHero",
  "Capability hero with chips or stores",
  [
    str("lockup", {
      list: [{ title: "Pay by Academorix", value: "pay" }],
      description:
        'The product\'s "by Academorix" lockup, drawn above the title in place of the label.',
    }),
    str("lockupLabel", { description: 'The lockup\'s accessible name: "Pay by Academorix".' }),
    str("eyebrowNote", { description: "Words after the label, behind a dot." }),
    str("markStyle", {
      list: [
        { title: "Mark-coloured letters", value: "ink" },
        { title: "Lime slab", value: "slab" },
      ],
      radio: true,
    }),
    text("body", { required: true, rows: 3 }),
    text("phoneBody", { rows: 2, description: "The lead the phone board uses, if shorter." }),
    ctaList("ctas"),
    strList("chips", { title: "Chips under the actions" }),
    stores(),
    str("note", { description: "A fine line under the actions." }),
    str("layout", {
      list: [
        { title: "Centred, scene below", value: "center" },
        { title: "Words beside the scene", value: "split" },
      ],
      radio: true,
    }),
    shot("shot", { required: true, description: "The hero scene." }),
    num("sceneHeight", {
      description: "How much of the scene shows before the hero ends (board px at 1200 wide).",
    }),
    shot("phoneShot", { description: "The phone composition of the scene." }),
    holoCards("runHero"),
  ],
  { requireTitle: true, description: "The page's own hero, with chips or store tiles." },
);

export const runSplit = defineSection(
  "runSplit",
  "Capability split with a chip, a note or rules",
  [
    status("status", "A chip under the label."),
    str("quoteTitle", { description: 'The bold first words of the problem box ("The pain.").' }),
    text("quote", { rows: 2 }),
    str("quoteStyle", {
      list: [
        { title: "Problem box", value: "pain" },
        { title: "Quote", value: "quote" },
      ],
      radio: true,
    }),
    text("body"),
    text("phoneBody", { rows: 2, description: "The body the phone board uses, if shorter." }),
    objList("points", "runPoint", [
      iconField("icon"),
      str("title", req),
      text("body", { required: true, rows: 2 }),
    ]),
    strList("checks", { title: "Points" }),
    text("note", { rows: 2, description: "A fine line under the points." }),
    status("noteStatus", "The note's chip."),
    typed("link", "linkRef"),
    objList(
      "rows",
      "runRow",
      [
        str("title", req),
        text("body", { rows: 2 }),
        iconField("icon"),
        str("photo", {
          description: 'A staff member\'s official photo: library id, e.g. "img-038".',
        }),
        str("photoName", { description: "The staff member's name, read for the photo." }),
        strList("avatars", { title: "Drawn avatars (file names under shots/tours-run/avatars)" }),
        status(),
        str("tag", { description: 'A neutral tag at the row\'s end ("Members only").' }),
      ],
      { description: "Rules drawn as live rows in a tray, in place of a screen." },
    ),
    str("scene", {
      list: [
        { title: "Bleeds off the edge", value: "bleed" },
        { title: "In a tray", value: "tray" },
      ],
      radio: true,
    }),
    num("sceneWidth", {
      description: "A tray scene narrower than its column: its board width (px).",
    }),
    shot(),
    shot("phoneShot"),
    holoCards("runSplit"),
    obj("card", [
      pictogramField(),
      iconField("icon"),
      str("title", req),
      status(),
      text("body", { required: true, rows: 2 }),
      typed("link", "linkRef"),
    ]),
    bool("flip", { description: "Put the scene on the reading-start side." }),
    bool("guides", { description: "Draw the hairline column guides." }),
    str("look", {
      list: [
        { title: "Standard", value: "standard" },
        { title: "Bold", value: "bold" },
      ],
      radio: true,
    }),
    str("phoneTitle", { description: "The title the phone board uses, if shorter." }),
    text("phoneLede", { rows: 2, description: "The lede the phone board uses." }),
  ],
  { description: "Words beside a scene, with a chip, a note with its chip, or rules in a tray." },
);

export const runFees = defineSection(
  "runFees",
  "Card fee by plan",
  [
    objList(
      "items",
      "runFee",
      [
        str("label", { required: true, description: "The plan's name." }),
        str("value", { required: true, description: "Written from the price book." }),
        str("body", req),
      ],
      { required: true },
    ),
  ],
  { description: "A head beside its lede, then one tile per plan." },
);

export const runList = defineSection(
  "runList",
  "Rows under hairlines",
  [
    stores(),
    objList("items", "runListItem", [str("text", req), status()], {
      required: true,
      preview: { select: { title: "text", subtitle: "status" } },
    }),
  ],
  { description: "A head, then full-width rows: a tick, or a clock with the Coming chip." },
);

export const runClosing = defineSection(
  "runClosing",
  "Capability closing band (own button styles)",
  [typed("primary", "ctaLink", { required: true }), typed("secondary", "ctaLink"), str("fine")],
  {
    requireTitle: true,
    description:
      "The light closing band; each action keeps its own style, so the page's one lime action can sit elsewhere.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  runHero,
  runSplit,
  runFees,
  runList,
  runClosing,
];
