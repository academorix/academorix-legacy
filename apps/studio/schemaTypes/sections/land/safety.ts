/**
 * New section types of the "safety" area (`/safety`, boards LandSafetyPageP1 to P4) — mirrors
 * `apps/web/lib/marketing/content/schema/land/safety.ts` field for field.
 */
import {
  bool,
  ctaList,
  defineSection,
  num,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
  PRICE_TOKEN_NOTE,
} from "../../helpers";

const lift = () => [
  typed("lift", "productShot", {
    description: "The element lifted in front of the zoomed phone (a stage capture).",
  }),
  num("liftWidth", { description: "How wide the lifted element is drawn on desktop, in px." }),
];

export const safetyHero = defineSection(
  "safetyHero",
  "Safety hero",
  [
    text("body", { required: true, rows: 3 }),
    str("badge", { description: "The chip beside the eyebrow." }),
    ctaList("ctas", { max: 2 }),
    text("note", { rows: 2, description: "One line under the actions (In every plan …)." }),
    typed("shot", "productShot", { required: true, description: "The zoomed phone." }),
    ...lift(),
    str("stepsLabel", { description: "The small heading over the steps." }),
    objList(
      "steps",
      "safetyHeroStep",
      [
        str("time", { required: true, description: 'Example clock time, e.g. "17:04".' }),
        str("label", { required: true }),
        str("detail", { required: true }),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "time" } } },
    ),
    str("caption", { description: "Honesty line under the steps." }),
  ],
  { requireTitle: true, description: "The night hero of /safety." },
);

export const safetyRow = defineSection(
  "safetyRow",
  "Safety feature row",
  [
    typedList("points", "safetyPoint", { required: true }),
    typed("shot", "productShot", { required: true }),
    typed("phoneShot", "productShot", {
      description: "The same screen composed for a phone (one column), drawn below 768 px.",
    }),
    num("shotWidth", { description: "How wide the screen is drawn on desktop, in px." }),
    typed("phoneShot", "productShot", {
      description:
        "The same screen composed for a phone, shown below 768 px instead of the screen.",
    }),
    ...lift(),
    bool("flip", { description: "The screen on the reading-start side on wide screens." }),
    objList("flow", "safetyFlowStep", [str("title", { required: true }), text("body")], {
      description: "A numbered flow under the points (raised, routed, opened).",
    }),
  ],
  { requireTitle: true },
);

export const safetyChecks = defineSection(
  "safetyChecks",
  "Safety words and ticks",
  [strList("checks", { required: true })],
  { requireTitle: true },
);

export const safetyQuestions = defineSection(
  "safetyQuestions",
  "Safety questions (two columns)",
  [
    objList(
      "items",
      "safetyQuestion",
      [str("q", { required: true }), text("a", { description: PRICE_TOKEN_NOTE, required: true })],
      {
        required: true,
        preview: { select: { title: "q" } },
      },
    ),
    bool("structuredData", { description: "Emit FAQPage JSON-LD (one per page)." }),
  ],
  { requireTitle: true },
);

export const safetyNext = defineSection("safetyNext", "Safety previous and next", [], {
  description: "The sibling group's previous / next cards, from the navigation document.",
});

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  safetyHero,
  safetyRow,
  safetyChecks,
  safetyQuestions,
  safetyNext,
];
