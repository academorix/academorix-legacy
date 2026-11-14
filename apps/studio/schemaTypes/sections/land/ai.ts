/**
 * New section types of the "ai" area (`/ai`, the Academorix AI journey) — mirrors
 * `apps/web/lib/marketing/content/schema/land/ai.ts` field for field.
 *
 * Numbers are never typed: words may carry `{tokens}` the site fills from the price book
 * (`{credits.starter}`, `{credits.pro}`, `{credits.business}`, `{credits.enterprise}`,
 * `{credits.trial}`, `{video.starter}` … `{video.enterprise}`).
 */
import { SHIP_STATUSES } from "../../lists";
import { ctaList, defineSection, obj, objList, str, strList, text, typed } from "../../helpers";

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

const shipStatus = () =>
  str("status", {
    list: SHIP_STATUSES.map((v) => ({ title: v, value: v })),
    description: "A chip beside the title when this part is not on sale yet; shipped shows none.",
  });

export const aiJourneyHero = defineSection(
  "aiJourneyHero",
  "AI journey (hero)",
  [
    text("body", { required: true, rows: 3 }),
    strList("chips", { description: "Short facts beside the eyebrow, each a chip with a tick." }),
    ctaList("ctas", { max: 2 }),
    typed("photo", "photoRef", {
      required: true,
      description: "A library photo of a session; it dissolves into the brand's bars.",
    }),
    str("moment", {
      required: true,
      description: 'The moment the page follows, on the photo ("Tuesday, 18:40. …").',
    }),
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
  "AI journey (chapters)",
  [
    str("railLabel", { required: true, description: "Accessible name of the chapter rail." }),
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
          description: "The first chapter keeps how-it-works (older links point at it).",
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

export const SECTIONS = [aiJourneyHero, aiJourney];
