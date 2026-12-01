/**
 * New section types of the "oversight" area (`/oversight`, the Academorix Oversight page) —
 * mirrors `apps/academorix/landing/src/constants/marketing/content/schema/land/oversight.constant.ts` field for field.
 *
 * The authority in the pictures is invented and every figure in them is sample data; no real
 * authority, emblem, flag or seal. `anchor` is the section's in-page id from the product bar.
 */
import {
  ctaList,
  defineSection,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  PRICE_TOKEN_NOTE,
} from "#constants/schema-types/helpers.constant";

const ICONS = [
  { title: "Layers (standards)", value: "layers" },
  { title: "Checklist (inspections)", value: "checklist" },
  { title: "Building (offices)", value: "building" },
  { title: "People (federations)", value: "persons" },
  { title: "Shield (safeguarding)", value: "shield" },
  { title: "Lock (privacy)", value: "lock" },
  { title: "Bell (alerts)", value: "bell" },
] as const;

const STATUS = [
  { title: "Beta", value: "beta" },
  { title: "Coming", value: "coming" },
] as const;

const icon = (required = true) => str("icon", { required, list: ICONS });

const label = () =>
  obj(
    "label",
    [
      str("lead", { required: true, description: 'The strong words, e.g. "Know".' }),
      str("rest", { description: "Muted words after a middle dot." }),
    ],
    { required: true, description: "The small label over the title." },
  );

const statement = (name: string, description: string) =>
  obj(
    name,
    [
      str("kicker", { required: true, description: 'Small capitals, e.g. "Today".' }),
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
    ],
    { required: true, description },
  );

const shot = (name: string, required: boolean, description?: string) =>
  typed(name, "productShot", { required, description });

export const ovsHero = defineSection(
  "ovsHero",
  "Oversight (hero)",
  [
    text("body", { required: true }),
    ctaList("ctas", {
      max: 2,
      description:
        "The first is the page's lime action (to the briefing form), the second a quiet one.",
    }),
    str("stickyLabel", {
      required: true,
      description: "Accessible name of the phone's sticky bar that repeats the lime action.",
    }),
    str("audienceLabel", { required: true, description: "Accessible name of the audience list." }),
    objList(
      "audience",
      "ovsAudience",
      [str("title", { required: true }), text("text", { required: true, rows: 2 }), icon()],
      { required: true, preview: { select: { title: "title", subtitle: "text" } } },
    ),
    shot(
      "shot",
      true,
      "The command centre on wide screens: bare, in its tray, cut by the section's bottom edge.",
    ),
    shot("phoneShot", false, "The same screen as the phone board crops it."),
  ],
  { requireTitle: true },
);

export const ovsPain = defineSection(
  "ovsPain",
  "Oversight (today)",
  [
    text("note", {
      rows: 2,
      description: "One line about the sample data, under the hero picture.",
    }),
    objList(
      "items",
      "ovsStatement",
      [
        str("kicker", { required: true }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
      ],
      { required: true, max: 3, preview: { select: { title: "title", subtitle: "kicker" } } },
    ),
  ],
  { requireTitle: true },
);

export const ovsCards = defineSection(
  "ovsCards",
  "Oversight (three framed crops)",
  [
    label(),
    str("shape", {
      list: [
        { title: "Row: a centred head over three cards", value: "row" },
        { title: "Shelf: a full-bleed shelf to the window's end edge", value: "shelf" },
        { title: "Stack: head on the start side, cards stacked on the end side", value: "stack" },
        { title: "Stage: a Paper panel, a list beside one light frame", value: "stage" },
      ],
      description: "How the section is shaped. Sections of one page should not repeat a shape.",
    }),
    objList(
      "cards",
      "ovsCard",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        shot("shot", true, "A part of a screen in its tray, as the board crops it."),
        icon(false),
      ],
      { required: true, max: 3, preview: { select: { title: "title", subtitle: "body" } } },
    ),
    shot(
      "stageShot",
      false,
      "The stage shape's one light frame (the command centre with its lifted scorecard).",
    ),
    obj(
      "rail",
      [
        str("region", {
          required: true,
          description: 'The shelf\'s accessible name, e.g. "Inspections".',
        }),
        str("previous", { required: true }),
        str("next", { required: true }),
      ],
      { description: "The shelf shape's previous / next buttons." },
    ),
  ],
  { requireTitle: true },
);

export const ovsCases = defineSection(
  "ovsCases",
  "Oversight (findings become cases)",
  [strList("items", { required: true, description: "The checks beside the words." })],
  { requireTitle: true },
);

export const ovsPrivacy = defineSection(
  "ovsPrivacy",
  "Oversight (privacy by levels)",
  [
    label(),
    statement("worry", "The worry the section answers."),
    strList("checks", { required: true }),
    shot("shot", true),
    shot("phoneShot", false),
    obj(
      "never",
      [
        str("title", { required: true }),
        str("note", { required: true }),
        strList("items", { required: true }),
        text("footnote", { rows: 2 }),
      ],
      { required: true, description: "What an authority never sees, at any level." },
    ),
  ],
  { requireTitle: true },
);

export const ovsBuilt = defineSection(
  "ovsBuilt",
  "Oversight (in the beta)",
  [
    label(),
    text("note", { rows: 2 }),
    objList(
      "columns",
      "ovsColumn",
      [str("title", { required: true }), icon(), strList("items", { required: true })],
      { required: true, max: 3, preview: { select: { title: "title" } } },
    ),
    obj("also", [str("label", { required: true }), strList("items", { required: true })], {
      required: true,
    }),
    obj("providers", [str("label", { required: true }), strList("items", { required: true })], {
      required: true,
      description: "Sign-in and map providers, as the product's code lists them.",
    }),
  ],
  { requireTitle: true },
);

export const ovsCase = defineSection(
  "ovsCase",
  "Oversight (sample story)",
  [
    label(),
    shot("shot", true),
    shot("phoneShot", false),
    str("meta", { required: true, description: "The sample academy in one line." }),
    str("caseTitle", { required: true }),
    text("body", { required: true, rows: 2 }),
    objList(
      "timeline",
      "ovsMoment",
      [str("when", { required: true }), text("text", { required: true, rows: 2 })],
      { required: true, preview: { select: { title: "when", subtitle: "text" } } },
    ),
  ],
  { requireTitle: true },
);

export const ovsStart = defineSection(
  "ovsStart",
  "Oversight (how it starts)",
  [
    label(),
    objList(
      "steps",
      "ovsStep",
      [
        str("number", { required: true }),
        str("status", { required: true, list: STATUS, radio: true }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "status" } } },
    ),
    str("askedTitle", { required: true }),
    obj(
      "plan",
      [
        str("title", { required: true }),
        str("status", { list: STATUS, radio: true }),
        objList(
          "rows",
          "ovsPlanRow",
          [str("term", { required: true }), str("value", { required: true })],
          { required: true, preview: { select: { title: "term", subtitle: "value" } } },
        ),
      ],
      { required: true },
    ),
    objList(
      "faq",
      "ovsQuestion",
      [
        str("q", { required: true }),
        text("a", { description: PRICE_TOKEN_NOTE, required: true, rows: 3 }),
      ],
      { required: true, preview: { select: { title: "q" } } },
    ),
  ],
  { requireTitle: true },
);

const option = (name: string, description: string) =>
  objList(
    name,
    "ovsOption",
    [
      str("id", { required: true, description: "Stable id sent with the form." }),
      str("label", { required: true }),
    ],
    { required: true, description, preview: { select: { title: "label", subtitle: "id" } } },
  );

export const ovsBriefing = defineSection(
  "ovsBriefing",
  "Oversight (request a briefing)",
  [
    label(),
    strList("steps", { required: true }),
    obj(
      "form",
      [
        str("namePlaceholder", { required: true }),
        str("emailPlaceholder", { required: true }),
        str("organization", { required: true }),
        str("organizationPlaceholder", { required: true }),
        str("role", { required: true }),
        str("rolePlaceholder", { required: true }),
        option("roles", "The roles a visitor can choose."),
        str("scope", { required: true }),
        option("scopeOptions", "What the visitor oversees."),
        str("message", { required: true }),
        str("optional", { required: true }),
        str("messagePlaceholder", { required: true }),
        text("consent", { required: true, rows: 2 }),
        str("submit", { required: true }),
        str("note", { required: true }),
        str("successTitle", { required: true }),
        text("successBody", {
          required: true,
          rows: 2,
          description: "{email} is the visitor's address.",
        }),
        obj(
          "errors",
          [
            str("organization", { required: true }),
            str("role", { required: true }),
            str("scope", { required: true }),
            str("consent", { required: true }),
          ],
          { required: true },
        ),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true },
);

export const ovsNext = defineSection("ovsNext", "Oversight (previous and next)", [], {
  description:
    "The previous / next cards of the page's sibling group, from the product bar's data. No words of its own.",
});

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  ovsHero,
  ovsPain,
  ovsCards,
  ovsCases,
  ovsPrivacy,
  ovsBuilt,
  ovsCase,
  ovsStart,
  ovsBriefing,
  ovsNext,
];
