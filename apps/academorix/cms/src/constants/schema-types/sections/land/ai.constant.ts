/**
 * New section types of the "ai" area (`/ai`, Academorix AI, boards LandAIPageP1 to P3, with the AI
 * journey's hero carousel and scroll journey restored in place of the static hero and phases) — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/ai.constant.ts` field for field.
 *
 * Numbers are never typed: credits, video hours, prices, packs and trial days are built from the
 * price book in `@academorix/domain` by the site's document; the journey's words carry
 * `{credits.<plan>}` / `{video.<plan>}` tokens the site fills from the same book.
 */
import { SHIP_STATUSES } from "../../lists.constant";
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
} from "../../helpers.constant";

const TOKENS =
  "Numbers are tokens the site fills from the price book: {credits.starter}, {credits.pro}, {credits.business}, {credits.enterprise}, {credits.trial}, {video.starter} … {video.enterprise}.";

/** The stage pictures, one per step (`components/land/sections/ai/stage`). */
const SCENES = [
  "engine-in",
  "engine-asker",
  "engine-removed",
  "engine-gate",
  "engine-checks",
  "engine-out",
  "assistant-brief",
  "assistant-attention",
  "assistant-prepared",
  "assistant-blocks",
  "agents-steps",
  "agents-schedule",
  "agents-decision",
  "vision-detect",
  "vision-metrics",
  "vision-highlights",
  "vision-suggest",
  "controls-credits",
  "controls-switches",
  "controls-people",
  "safety-where",
  "safety-never",
  "safety-kept",
].map((v) => ({ title: v, value: v }));

const shipStatus = (name = "status") =>
  str(name, {
    list: SHIP_STATUSES.map((v) => ({ title: v, value: v })),
    description: "A chip beside it; shipped shows none.",
  });

export const aiJourneyHero = defineSection(
  "aiJourneyHero",
  "AI journey (hero)",
  [
    text("body", { required: true, rows: 3 }),
    strList("chips", { description: "Short facts beside the eyebrow, each a chip with a tick." }),
    ctaList("ctas", { max: 2 }),
    objList(
      "slides",
      "aiHeroSlide",
      [
        str("sport", { required: true, description: "Sport registry key (football, swimming …)." }),
        str("character", {
          description:
            'The athlete\'s drawn 3D character in /cast ("char-zayd"). Wins over the photo: a child is never a realistic photo (ACA-2814).',
        }),
        typed("photo", "photoRef", {
          description: "A library photo of that sport with no child in it.",
        }),
        str("focus", {
          description: 'Crop, e.g. "16% 32%": people on the far side, clear of the dissolve.',
        }),
        obj("subject", [num("x"), num("y"), num("w"), num("h")], {
          description:
            "Where the athlete stands in the photo (0 to 1): the AI tracking frame locks onto it.",
        }),
        str("moment", {
          required: true,
          description: 'The moment on the photo ("Tuesday, 18:40. …").',
        }),
        str("aiTitle", {
          required: true,
          description: "What Academorix AI prepared, in a few words.",
        }),
        text("aiBody", { required: true, rows: 2, description: "One line of it." }),
        str("aiLabel", { required: true, description: '"AI draft · check before sending".' }),
      ],
      {
        required: true,
        max: 6,
        description:
          "The sport carousel: at most six slides (apps/academorix/docs/src/internal/standards/ui.md, Carousels).",
        preview: { select: { title: "aiTitle", subtitle: "sport" } },
      },
    ),
    str("aiName", {
      description: 'The sender named on each AI card ("Academorix AI"); the brand name when empty.',
    }),
    str("carouselLabel", { required: true, description: "Accessible name of the sport tabs." }),
    str("pauseLabel", { required: true }),
    str("playLabel", { required: true }),
    obj(
      "follow",
      [
        str("label", { required: true }),
        str("href", {
          required: true,
          description: "The first chapter's anchor, e.g. #how-it-works.",
        }),
      ],
      { title: "Link into the journey" },
    ),
  ],
  { requireTitle: true },
);

export const aiJourney = defineSection(
  "aiJourney",
  "AI at work (cases)",
  [
    str("railLabel", { required: true, description: "Accessible name of the case tabs." }),
    str("pauseLabel", { required: true }),
    str("playLabel", { required: true }),
    str("stepLabel", { required: true, description: '"Step", before a step number.' }),
    str("chapterLabel", { required: true, description: '"Chapter", for screen readers.' }),
    str("specsLabel", { required: true, description: "Heading of a step's numbered lines." }),
    obj("statusWords", [str("beta", { required: true }), str("coming", { required: true })], {
      title: "Status chip words",
    }),
    objList(
      "chapters",
      "aiJourneyChapter",
      [
        str("anchor", {
          required: true,
          regex: { pattern: /^[a-z0-9-]+$/, name: "kebab-case" },
          description:
            "The first chapter keeps how-it-works (older links point at it); the second is sidekick (the product bar links to it).",
        }),
        str("number", { required: true, description: '"01" …' }),
        str("label", { required: true, description: "Short name in the rail." }),
        str("time", { required: true, description: "When it happens in the story." }),
        str("title", { required: true }),
        str("titleMark", { description: "The word on the lime slab (part of the title)." }),
        text("lede", { required: true, rows: 3 }),
        shipStatus(),
        objList(
          "steps",
          "aiJourneyStep",
          [
            str("label", { required: true, description: "Short name in the rail." }),
            str("title", { required: true }),
            text("body", { required: true, rows: 4, description: TOKENS }),
            str("scene", {
              required: true,
              list: SCENES,
              description: "The picture on the stage.",
            }),
            strList("specs", {
              description: `The step's numbered lines (the page numbers them 01, 02 …). ${TOKENS}`,
            }),
            shipStatus(),
          ],
          { required: true, preview: { select: { title: "title", subtitle: "label" } } },
        ),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "label" } } },
    ),
    objList(
      "stage",
      "aiJourneyStageText",
      [
        str("key", { required: true, description: "Which label on the stage (used by the site)." }),
        str("text", { required: true, description: TOKENS }),
      ],
      {
        required: true,
        description:
          "The short words drawn on the stage (lane names, chips, the draft card). The stage is decorative; every step's meaning is in its card.",
        preview: { select: { title: "text", subtitle: "key" } },
      },
    ),
  ],
  { requireTitle: false },
);

/**
 * `aiHeart`: the Assistant at the heart of the console (WEB-AI, owner 19 Nov): the words and three
 * points on the start side, a working frame of the Assistant answering on the end side, a Beta chip,
 * and the line that says what it never does.
 */
export const aiHeart = defineSection(
  "aiHeart",
  "AI at the heart of the console",
  [
    typed("shot", "productShot", {
      required: true,
      description: "The working frame of the Assistant answering, on the end side.",
    }),
    shipStatus(),
    objList(
      "points",
      "aiHeartPoint",
      [str("title", { required: true }), text("body", { required: true, rows: 2 })],
      { required: true, max: 3, preview: { select: { title: "title" } } },
    ),
    text("never", {
      required: true,
      rows: 2,
      description: "What it never does (the plan's guards, unchanged).",
    }),
  ],
  { requireTitle: true },
);

export const aiOutputs = defineSection(
  "aiOutputs",
  "AI outputs by person",
  [
    typed("shot", "productShot", { required: true }),
    objList(
      "groups",
      "aiOutputGroup",
      [
        iconField("icon"),
        str("title", { required: true }),
        objList(
          "outputs",
          "aiOutput",
          [str("title", { required: true }), text("body", { required: true, rows: 2 })],
          { required: true },
        ),
      ],
      { required: true, preview: { select: { title: "title" } } },
    ),
  ],
  { requireTitle: true },
);

export const aiChecks = defineSection(
  "aiChecks",
  "AI words and ticks",
  [strList("checks", { required: true })],
  { requireTitle: true },
);

export const aiAllowance = defineSection(
  "aiAllowance",
  "AI credits by plan",
  [
    strList("checks", { required: true }),
    typed("link", "linkRef"),
    str("rowsLabel", { required: true, description: "Accessible name of the first column." }),
    strList("columns", { required: true, description: "The plans." }),
    objList(
      "rows",
      "aiAllowanceRow",
      [
        str("label", { required: true }),
        shipStatus(),
        strList("values", { required: true, description: "One per plan, from the price book." }),
        bool("strong", { description: "Large figures (allowances)." }),
      ],
      { required: true, preview: { select: { title: "label" } } },
    ),
  ],
  { requireTitle: true },
);

export const aiConsent = defineSection(
  "aiConsent",
  "AI consent and data use",
  [
    objList(
      "cards",
      "aiConsentCard",
      [iconField("icon"), str("title", { required: true }), text("body", { required: true })],
      { required: true, max: 3 },
    ),
    str("whereLabel", { required: true }),
    objList(
      "regions",
      "aiRegion",
      [
        str("flag", {
          required: true,
          list: ["it", "qa", "ae", "us", "eu"].map((v) => ({ title: v, value: v })),
        }),
        str("name", { required: true }),
        text("body", { required: true, rows: 2 }),
        str("kind", {
          required: true,
          list: ["stored", "processed"].map((v) => ({ title: v, value: v })),
        }),
        str("chip", { required: true }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "chip" } } },
    ),
    text("whereNote", { rows: 2 }),
    str("neverLabel", { required: true }),
    strList("never", { required: true }),
    typed("link", "linkRef"),
  ],
  { requireTitle: true },
);

export const aiQuestions = defineSection(
  "aiQuestions",
  "AI questions (two columns)",
  [
    objList(
      "items",
      "aiQuestionItem",
      [str("q", { required: true }), text("a", { description: PRICE_TOKEN_NOTE, required: true })],
      { required: true, preview: { select: { title: "q" } } },
    ),
    bool("structuredData", { description: "Emit FAQPage JSON-LD (one per page)." }),
  ],
  { requireTitle: true },
);

export const aiNext = defineSection("aiNext", "AI previous and next", [], {
  description: "The sibling group's previous / next cards, from the navigation document.",
});

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  aiJourneyHero,
  aiJourney,
  aiHeart,
  aiOutputs,
  aiChecks,
  aiAllowance,
  aiConsent,
  aiQuestions,
  aiNext,
];
