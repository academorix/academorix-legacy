/**
 * New section types of the "ai" area (`/ai`, Academorix AI, boards LandAIPageP1 to P3) — mirrors
 * `apps/web/lib/marketing/content/schema/land/ai.ts` field for field.
 *
 * Numbers are never typed: credits, video hours, prices, packs and trial days are built from the
 * price book in `@academorix/domain` by the site's document.
 */
import { SHIP_STATUSES } from "../../lists";
import {
  bool,
  ctaList,
  defineSection,
  iconField,
  num,
  objList,
  str,
  strList,
  text,
  typed,
} from "../../helpers";

const shipStatus = (name = "status") =>
  str(name, {
    list: SHIP_STATUSES.map((v) => ({ title: v, value: v })),
    description: "A chip beside it; shipped shows none.",
  });

export const aiHero = defineSection(
  "aiHero",
  "AI hero",
  [
    text("body", { required: true, rows: 3 }),
    str("badge", { description: "The badge beside the AI mark (Academorix AI · On every plan)." }),
    shipStatus(),
    ctaList("ctas", { max: 2 }),
    typed("shot", "productShot", { required: true, description: "The Assistant's answer." }),
    typed("lift", "productShot", { description: "The sources card lifted in front of it." }),
    num("liftWidth", { description: "How wide the lifted card is drawn on desktop, in px." }),
  ],
  { requireTitle: true, description: "The night hero of /ai." },
);

export const aiPhases = defineSection(
  "aiPhases",
  "AI engine phases",
  [
    str("indexLabel", { required: true, description: "Accessible name of the index." }),
    str("phaseLabel", { required: true, description: 'The word before a number ("Phase").' }),
    str("specsLabel", {
      required: true,
      description: 'The heading of the lines ("Specification").',
    }),
    str("dataIn", { required: true }),
    str("dataOut", { required: true }),
    text("stackAlt", { required: true, rows: 2, description: "What the stack drawing shows." }),
    num("highlight", { integer: true, min: 1, description: "The phase drawn lit (1-based)." }),
    objList(
      "phases",
      "aiPhase",
      [
        str("label", { required: true, description: "Short name in the index." }),
        str("title", { required: true }),
        text("body", { required: true, rows: 3 }),
        strList("specs", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "label" } } },
    ),
    typed("more", "linkRef", { description: "A last index entry (Questions)." }),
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
          list: ["ae", "us", "eu"].map((v) => ({ title: v, value: v })),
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
      [str("q", { required: true }), text("a", { required: true })],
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
  aiHero,
  aiPhases,
  aiOutputs,
  aiChecks,
  aiAllowance,
  aiConsent,
  aiQuestions,
  aiNext,
];
