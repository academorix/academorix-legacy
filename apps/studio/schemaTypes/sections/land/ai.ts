/**
 * New section types of the "ai" area (`/ai`, the Academorix AI journey) — mirrors
 * `apps/web/lib/marketing/content/schema/land/ai.ts` field for field.
 *
 * Numbers are never typed: words may carry `{tokens}` the site fills from the price book
 * (`{credits.starter}`, `{credits.pro}`, `{credits.business}`, `{credits.enterprise}`,
 * `{credits.trial}`, `{video.starter}` … `{video.enterprise}`).
 */
import { SHIP_STATUSES } from "../../lists";
import {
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
    objList(
      "slides",
      "aiHeroSlide",
      [
        str("sport", { required: true, description: "Sport registry key (football, swimming …)." }),
        typed("photo", "photoRef", {
          required: true,
          description: "A library photo of that sport.",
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
        description: "The sport carousel: at most six slides (docs/standards/ui.md, Carousels).",
        preview: { select: { title: "aiTitle", subtitle: "sport" } },
      },
    ),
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
