/** Solution-page sections (roles and organisation types) — mirrors `content/schema/solutions.ts`. */
import {
  bool,
  ctaList,
  defineSection,
  iconField,
  obj,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
} from "../helpers.constant";
import { INTEGRATION_STATUSES, SOLUTION_KINDS, SOLUTION_MOCKUPS } from "../lists.constant";

export const solutionHero = defineSection(
  "solutionHero",
  "Solution hero",
  [
    text("body", { required: true }),
    ctaList("ctas", { required: true }),
    pictogramField("pictogram", { required: true }),
    str("cardLabel", {
      required: true,
      description: 'Label on the pictogram card, e.g. "For coaches".',
    }),
    objList(
      "highlights",
      "highlight",
      [iconField("icon", { required: true }), str("text", { required: true })],
      {
        required: true,
        min: 3,
        max: 4,
        preview: { select: { title: "text", subtitle: "icon" } },
      },
    ),
    str("note", { description: 'Small print under the actions, e.g. "Free for families".' }),
    typed("shot", "productShot", {
      description:
        "The screen this person works in, beside the words (replaces the pictogram card).",
    }),
  ],
  { requireTitle: true },
);

export const painOutcome = defineSection("painOutcome", "Pain → outcome", [
  str("beforeLabel", { required: true }),
  str("afterLabel", { required: true }),
  objList(
    "pairs",
    "painOutcomePair",
    [text("pain", { required: true }), text("outcome", { required: true })],
    {
      required: true,
      preview: { select: { title: "pain", subtitle: "outcome" } },
    },
  ),
]);

export const jobs = defineSection("jobs", "Jobs", [
  objList(
    "items",
    "job",
    [
      str("title", { required: true }),
      text("body", { required: true }),
      strList("bullets", { required: true }),
      str("mockup", {
        required: true,
        list: SOLUTION_MOCKUPS,
        description: "Coded mockup. Each key is used on exactly one page.",
      }),
      str("mockupLabel", { required: true, description: "Accessible description of the mockup." }),
      str("badge"),
    ],
    { required: true, preview: { select: { title: "title", subtitle: "mockup" } } },
  ),
]);

export const solutionSteps = defineSection("solutionSteps", "Getting-started steps", [
  objList(
    "items",
    "solutionStep",
    [str("title", { required: true }), text("body", { required: true })],
    {
      required: true,
    },
  ),
  text("note"),
]);

export const procurement = defineSection("procurement", "Procurement", [
  objList(
    "items",
    "procurementItem",
    [
      str("title", { required: true }),
      text("body", { required: true }),
      iconField("icon", { required: true }),
    ],
    { required: true },
  ),
  obj(
    "checklist",
    [
      str("heading", { required: true }),
      strList("items", { required: true }),
      text("note", { description: "Small print under the list." }),
      typed("link", "linkRef", { description: 'A link under the list, e.g. "See pricing".' }),
    ],
    { description: "What to have ready." },
  ),
]);

export const solutionIntegrations = defineSection("solutionIntegrations", "Integrations", [
  objList(
    "items",
    "integration",
    [
      str("name", { required: true }),
      text("body", { required: true }),
      iconField("icon", { required: true }),
      str("status", { required: true, list: INTEGRATION_STATUSES, radio: true }),
    ],
    { required: true, preview: { select: { title: "name", subtitle: "status" } } },
  ),
  text("note"),
]);

export const solutionIndex = defineSection(
  "solutionIndex",
  "Solution index",
  [
    str("kind", {
      required: true,
      list: SOLUTION_KINDS,
      radio: true,
      description: "Which solution pages to list.",
    }),
    bool("large", { description: "Large cards (the roles grid)." }),
    str("exploreLabel", { required: true, description: 'Visible "more" label on each card.' }),
    str("label", { description: 'A small label over the cards ("By role").' }),
    bool("compact", {
      description: "Draw the title as a small label, close under the section before.",
    }),
    objList(
      "cards",
      "solutionIndexCard",
      [
        str("slug", { required: true, description: "The solution page's slug." }),
        str("line", { description: "A short line under the title (else the page's summary)." }),
        str("linkLabel", { description: 'The link\'s words, e.g. "For coaches".' }),
        str("status", { list: ["beta", "coming"] }),
      ],
      {
        description: "Which pages, in this order. Pages not listed follow.",
        preview: { select: { title: "slug", subtitle: "line" } },
      },
    ),
  ],
  {
    requireTitle: true,
    description: "Grid of every solution page of one kind (the /solutions index).",
  },
);

export const SOLUTION_SECTIONS = [
  solutionIndex,
  solutionHero,
  painOutcome,
  jobs,
  solutionSteps,
  procurement,
  solutionIntegrations,
];
