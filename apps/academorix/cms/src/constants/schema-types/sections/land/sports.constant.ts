/**
 * Section types of the "sports" area — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/sports.constant.ts` field for field. A sport's words, card,
 * attributes, boards and competition formats come from the sport registry in code, never from here.
 */
import {
  bool,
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
import { SHIP_STATUSES } from "#constants/schema-types/lists.constant";

const status = (name = "status", description = "Leave empty for a shipped part.") =>
  str(name, { list: SHIP_STATUSES, description });
const shot = (name: string, description?: string) => typed(name, "productShot", { description });

const points = () =>
  objList("points", "sportPoint", [text("text", { required: true, rows: 2 }), status()], {
    preview: { select: { title: "text", subtitle: "status" } },
  });

export const sportPageHero = defineSection(
  "sportPageHero",
  "Sport page hero",
  [
    text("body", { required: true }),
    ctaList("ctas", {
      description: "The page's one lime action first (Book a demo), then the secondary.",
    }),
    shot("stage", "The board's composition under the words, full width."),
    shot("stagePhone", "The same at phone width (the board's phone composition)."),
  ],
  {
    requireTitle: true,
    description: "Top of a sport page or the sports index: words, actions and the board's scene.",
  },
);

export const sportTopic = defineSection(
  "sportTopic",
  "Sport topic row",
  [
    str("label", { required: true, description: 'The slashed label, e.g. "For coaches".' }),
    status("labelStatus", "A status chip beside the label (AI and analysis: Coming)."),
    text("body", { required: true }),
    points(),
    obj("worksWith", [
      str("label", { required: true, description: '"Works with".' }),
      objList(
        "providers",
        "sportProvider",
        [
          str("key", { required: true, description: "The provider's key in the provider marks." }),
          str("name", { required: true }),
        ],
        { preview: { select: { title: "name", subtitle: "key" } } },
      ),
    ]),
    bool("flip", { description: "Put the words on the inline end." }),
    shot("shot", "The board's cropped screen, or the phone screen when a lift is set."),
    shot("shotPhone", "The cropped screen at phone width."),
    obj("lift", [str("lead", { required: true }), str("value", { required: true }), str("note")]),
  ],
  {
    requireTitle: true,
    description: "One row of a sport page: label, title, lead, points and the screen beside them.",
  },
);

export const sportFaq = defineSection(
  "sportFaq",
  "Sport questions",
  [
    objList(
      "items",
      "sportFaqItem",
      [
        str("q", { required: true }),
        text("a", { description: PRICE_TOKEN_NOTE, required: true, rows: 3 }),
      ],
      { required: true, preview: { select: { title: "q" } } },
    ),
    bool("structuredData", { description: "Emit FAQPage data (one per page)." }),
  ],
  { requireTitle: true, description: "The head beside the questions." },
);

export const sportNext = defineSection("sportNext", "Previous and next sport", [], {
  description: "The previous / next sport cards, from the product bar's data.",
});

export const sportDirectory = defineSection(
  "sportDirectory",
  "Sport directory",
  [
    objList(
      "items",
      "sportDirectoryItem",
      [
        str("sport", { required: true, description: "Sport registry key." }),
        str("card", { required: true, description: 'e.g. "Rating card: six ratings and a tier".' }),
        str("linkLabel", { required: true, description: 'e.g. "See football".' }),
        strList("tags", { description: "The chips on the card." }),
        shot("shot", "The sport's surface drawing."),
      ],
      { required: true, preview: { select: { title: "sport", subtitle: "card" } } },
    ),
    obj("other", [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      strList("tags"),
      typed("link", "linkRef", { required: true }),
    ]),
  ],
  { description: "Every registry sport as a link card, then the universal profile." },
);

export const sportCardRow = defineSection(
  "sportCardRow",
  "Sport card row",
  [
    shot("shot", "The cards side by side."),
    shot("shotPhone", "The same at phone width."),
    strList("points"),
  ],
  { requireTitle: true, description: "The cards of several sports under a head, then points." },
);

export const sportSplit = defineSection(
  "sportSplit",
  "Sport split",
  [
    text("body", { required: true }),
    strList("chips"),
    typed("link", "linkRef", { description: "One quiet link." }),
  ],
  { requireTitle: true, description: "Label and title beside a lead, chips and a link." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  sportPageHero,
  sportTopic,
  sportFaq,
  sportNext,
  sportDirectory,
  sportCardRow,
  sportSplit,
];
