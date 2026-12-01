/**
 * New section types of the "tours-grow" area (what the Websites, Marketing, Reports, Apps and
 * Setup capability pages draw beyond the capability template) — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/tours-grow.constant.ts` field for field (the field guide is
 * the comment at the top of that file). Prices, plan names and allowances in the words are written
 * from the price book when the seed is built: edit them there, not here.
 */
import {
  bool,
  ctaList,
  defineSection,
  iconField,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../../helpers.constant";
import { SHIP_STATUSES } from "../../lists.constant";

const req = { required: true };
const status = (name = "status", description = "Leave empty for a shipped part.") =>
  str(name, { list: SHIP_STATUSES, description });
const shot = (name = "shot", o: { required?: boolean; description?: string } = {}) =>
  typed(name, "productShot", o);

/** A provider tile: its name, and whether the connection is still coming. */
const tiles = (name: string, required = true) =>
  objList(
    name,
    "growTile",
    [
      str("name", { required: true, description: "As the product code lists the provider." }),
      bool("coming", { description: "Draw the Coming chip." }),
    ],
    { required, preview: { select: { title: "name" } } },
  );

/** A channel a campaign is sent on today (`MARKETING_CHANNELS`); a Coming one is never listed. */
const REACH_KINDS = [
  { title: "Email", value: "email" },
  { title: "Push", value: "push" },
  { title: "In the app", value: "inApp" },
  { title: "Text", value: "sms" },
] as const;

/**
 * The Marketing hero's reach stage (ACA-2940, hero A "One yes, every channel"): every word of the
 * stage; the drawing and the places are the landing's.
 */
const reach = obj(
  "reach",
  [
    text("label", {
      required: true,
      rows: 3,
      description: "The whole stage described for a screen reader (it is one picture).",
    }),
    str("academy", req),
    str("now", { required: true, description: 'The short time on the channel tiles ("now").' }),
    str("draft", { required: true, description: 'The composer\'s status chip ("Draft").' }),
    str("campaign", {
      required: true,
      description: "The campaign's title; also the push, in-app and website banner title.",
    }),
    str("when", req),
    str("yesCount", { required: true, description: 'How many said yes ("412").' }),
    str("yesLabel", { required: true, description: '"guardians said yes"' }),
    objList(
      "checks",
      "growReachCheck",
      [
        str("kind", {
          required: true,
          list: [
            { title: "Done", value: "ok" },
            { title: "Left out", value: "out" },
            { title: "Under-18 guard", value: "guard" },
          ],
        }),
        str("text", req),
      ],
      { required: true, preview: { select: { title: "text" } } },
    ),
    str("approve", {
      required: true,
      description: "The composer's own button, part of the frame.",
    }),
    obj("push", [str("label", req), str("clock", req), str("date", req), str("body", req)]),
    obj("email", [
      str("label", req),
      str("folder", req),
      objList(
        "rows",
        "growReachMail",
        [str("from", req), str("time", req), str("subject", req), bool("unread")],
        { required: true, preview: { select: { title: "subject" } } },
      ),
    ]),
    obj("sms", [str("label", req), text("body", { required: true, rows: 2 })]),
    obj("inApp", [str("label", req), str("body", req), str("link", req)]),
    obj("record", [
      str("label", req),
      objList(
        "rows",
        "growReachRecordRow",
        [
          str("kind", { required: true, list: REACH_KINDS }),
          str("label", req),
          str("value", { required: true, description: '"Yes · 14 Nov"' }),
          bool("yes", { description: "A yes (a check) or a no (a minus)." }),
        ],
        { required: true, preview: { select: { title: "label", subtitle: "value" } } },
      ),
      str("note", req),
    ]),
    obj("unsubscribe", [str("label", req), str("body", req), str("chip", req)]),
    obj("site", [str("label", req), str("host", req), str("link", req)]),
    obj("results", [
      str("label", req),
      str("count", req),
      str("countLabel", req),
      str("amount", { required: true, description: "An invented sample figure, never a price." }),
      str("note", req),
    ]),
    str("leftOut", req),
    str("child", req),
    str("more", {
      required: true,
      description: 'The phone\'s label over the parts it shows as chips ("Also").',
    }),
  ],
  {
    description:
      "The reach stage in place of the scene (Marketing). Only channels a campaign is sent on today; a Coming one stays in the works rows.",
  },
);

export const growHero = defineSection(
  "growHero",
  "Capability hero (words beside the scene)",
  [
    str("eyebrowNote", { description: "Words after the label, behind a dot." }),
    str("lockup", {
      list: [
        { title: "Sites by Academorix", value: "sites" },
        { title: "Shop by Academorix", value: "shop" },
      ],
      description: "The product's lockup in place of the label.",
    }),
    str("lockupLabel", { description: 'The lockup\'s accessible name ("Sites by Academorix").' }),
    status("lockupStatus", "A chip after the lockup."),
    str("markStyle", {
      list: [
        { title: "Mark-coloured letters", value: "ink" },
        { title: "Lime slab", value: "slab" },
      ],
      radio: true,
    }),
    text("body", req),
    ctaList("ctas"),
    str("note", { description: "A fine line under the actions." }),
    str("noteLead", {
      description: 'Strong words that open the fine line ("An add-on after launch.").',
    }),
    iconField("noteIcon"),
    status("noteStatus", "A chip before the fine line."),
    objList("works", "growWorksRow", [str("label", req), tiles("tiles")], {
      description: 'Rows of provider tiles ("Works with", "Coming").',
    }),
    objList("chips", "growHeroChip", [str("label", req), str("href", req), iconField()], {
      description: "Chips naming what the page covers, each a link to its part.",
      preview: { select: { title: "label" } },
    }),
    shot("shot", { required: true, description: "The scene beside the words." }),
    shot("phoneShot", { description: "The phone composition of the scene." }),
    reach,
    shot("wide", { description: "A wide screen under the words, cut by the hero's bottom edge." }),
    status("wideStatus"),
  ],
  { requireTitle: true, description: "A capability page's own hero." },
);

export const growSplit = defineSection(
  "growSplit",
  "Words beside a scene",
  [
    status("status", "A chip under the title."),
    obj("pain", [str("label"), str("title"), text("text", { required: true, rows: 2 })], {
      description: 'The problem: a labelled block ("The pain") or a titled note.',
    }),
    obj("provides", [str("label", req), text("text", { required: true, rows: 2 })], {
      description: "What Academorix does about it, under its own label.",
    }),
    text("body", { rows: 3 }),
    strList("checks", { title: "Points" }),
    obj("files", [str("label", req), strList("items", { required: true })], {
      description: 'File-type tiles under a small label ("Start from the files they all export").',
    }),
    objList(
      "steps",
      "growSplitStep",
      [str("title", req), text("body", { required: true, rows: 2 })],
      {
        description: "Numbered steps (in place of points).",
        preview: { select: { title: "title" } },
      },
    ),
    typedList("links", "linkRef"),
    str("layout", {
      list: [
        { title: "Words beside the scene", value: "split" },
        { title: "Words in a row, the scene under them", value: "stack" },
      ],
      radio: true,
    }),
    str("scene", {
      list: [
        { title: "Bleeds off the edge", value: "bleed" },
        { title: "In a tray", value: "tray" },
      ],
      radio: true,
    }),
    shot("shot", { required: true }),
    shot("phoneShot"),
    bool("flip", { description: "Put the scene on the reading-start side." }),
    objList(
      "figures",
      "growSplitFigure",
      [
        str("anchor"),
        str("title"),
        text("body", { rows: 2 }),
        status(),
        str("plan"),
        shot("shot", { required: true }),
        bool("phoneHide"),
      ],
      { description: "Stack layout only: framed screens with captions under the wide scene." },
    ),
  ],
  { description: "Words beside a cropped screen, or in a row above a wide one." },
);

export const growList = defineSection(
  "growList",
  "Words beside a list",
  [
    status("status", "A chip after the label."),
    objList(
      "rows",
      "growListRow",
      [
        str("title", req),
        str("body"),
        str("tag", { description: 'A quiet tag on the far side ("Lead", "Embed").' }),
        status(),
        iconField(),
        shot("thumb", { description: "A small preview on the start side." }),
      ],
      { required: true, preview: { select: { title: "title" } } },
    ),
  ],
  {
    description: "Words on the start side, a list of rows in a tray that bleeds off the far edge.",
  },
);

export const growWorks = defineSection("growWorks", "Works-with strip", [tiles("tiles")], {
  requireTitle: true,
  description: "A strip of provider tiles under a short head.",
});

export const growCase = defineSection(
  "growCase",
  "Sample case (rows)",
  [
    str("eyebrowNote", { description: "Words after the label, behind a dot." }),
    str("sample", { description: 'The chip on the card ("Sample").' }),
    str("cardLabel", { description: 'A label inside the card ("Sample · Elite Sports Academy").' }),
    str("caseTitle", req),
    str("caseStyle", {
      list: [
        { title: "Plain", value: "plain" },
        { title: "Display", value: "display" },
      ],
      radio: true,
    }),
    text("body", { rows: 3 }),
    objList("rows", "growCaseRow", [str("term", req), text("text", { required: true, rows: 2 })], {
      required: true,
      preview: { select: { title: "term", subtitle: "text" } },
    }),
    objList("stats", "growCaseStat", [str("label", req), str("value", req), str("note")], {
      description:
        "Optional sample figures shown as cards above the screen (invented data). Without them the card keeps the story beside the screen.",
      preview: { select: { title: "label", subtitle: "value" } },
    }),
    shot("shot", { required: true }),
  ],
  { description: "A card with the story beside a screen." },
);

export const growSteps = defineSection(
  "growSteps",
  "Numbered steps",
  [
    objList("items", "growStep", [str("title", req), text("body", { required: true, rows: 2 })], {
      required: true,
      preview: { select: { title: "title" } },
    }),
  ],
  { description: "Numbered steps in a row under the head." },
);

export const growPrices = defineSection(
  "growPrices",
  "Add-on price table",
  [
    strList("columns", {
      required: true,
      description: "The column heads: the add-on, each plan, the status.",
    }),
    objList(
      "groups",
      "growPriceGroup",
      [
        str("title", req),
        objList(
          "rows",
          "growPriceRow",
          [
            str("name", req),
            str("note"),
            objList(
              "cells",
              "growPriceCell",
              [
                str("text", req),
                str("sub"),
                str("kind", {
                  list: [
                    { title: "Included", value: "included" },
                    { title: "Not sold", value: "not_sold" },
                    { title: "Price", value: "price" },
                  ],
                  radio: true,
                }),
              ],
              { required: true, preview: { select: { title: "text", subtitle: "sub" } } },
            ),
            obj("status", [
              str("kind", {
                required: true,
                list: [
                  { title: "Live", value: "live" },
                  { title: "Coming", value: "coming" },
                  { title: "Beta", value: "beta" },
                ],
                radio: true,
              }),
              str("label", req),
            ]),
            str("statusNote"),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "note" } } },
        ),
      ],
      { required: true, preview: { select: { title: "title" } } },
    ),
    strList("notes"),
  ],
  { description: "The add-on price book: rows per group, a cell per plan, a status." },
);

export const growProviders = defineSection(
  "growProviders",
  "Apps and their services",
  [
    objList(
      "rows",
      "growProviderRow",
      [iconField(), str("title", req), str("body", req), tiles("providers")],
      { required: true, preview: { select: { title: "title", subtitle: "body" } } },
    ),
    typed("link", "linkRef"),
  ],
  { description: "Rows of apps, each with the services it works with." },
);

export const growCards = defineSection(
  "growCards",
  "Capability cards",
  [
    str("variant", {
      required: true,
      list: [
        { title: "A screen on top", value: "shots" },
        { title: "Pictogram cards", value: "features" },
        { title: "Developer boxes", value: "dev" },
        { title: "Hairline grid of points", value: "grid" },
      ],
      radio: true,
    }),
    objList(
      "items",
      "growCard",
      [
        str("title", req),
        text("body", { required: true, rows: 2 }),
        iconField(),
        status(),
        shot("shot"),
        text("code", { rows: 6, description: "A code sample (a signed webhook delivery)." }),
        str("codeLabel", { description: "What the code sample is, for people who cannot see it." }),
        strList("checks", { title: "Points" }),
      ],
      { required: true, preview: { select: { title: "title" } } },
    ),
    obj("rail", [str("region", req), str("previous", req), str("next", req)], {
      description:
        "The sideways row's words (\"A screen on top\" only): its name and its two arrows' labels.",
    }),
  ],
  { description: "Cards: a screen on top, a pictogram, a developer box, or a grid of points." },
);

export const growPlans = defineSection(
  "growPlans",
  "Plan by plan row",
  [
    objList(
      "plans",
      "growPlanCell",
      [
        str("name", req),
        str("value", { required: true, description: "Written from the price book." }),
        str("unit", { description: 'Small words after the value ("a month").' }),
        str("sub", { description: 'A quiet line under it ("Add-on").' }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "value" } } },
    ),
    objList("notes", "growPlanNote", [iconField(), str("title", req), text("body", req)], {
      preview: { select: { title: "title" } },
    }),
  ],
  { description: "A cell per plan, and notes under them." },
);

export const growNext = defineSection("growNext", "Previous and next pages", [], {
  description: "The previous / next cards of the page's sibling group, from the product bar.",
});

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  growHero,
  growSplit,
  growList,
  growWorks,
  growCase,
  growSteps,
  growPrices,
  growProviders,
  growCards,
  growPlans,
  growNext,
];
