/**
 * New section types of the "tours-run" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/tours-run.ts` field for field.
 */
import {
  bool,
  defineSection,
  iconField,
  num,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
} from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

const status = (description = "Leave empty for a shipped part.") =>
  str("status", { list: SHIP_STATUSES, description });

export const tourRow = defineSection(
  "tourRow",
  "Tour row",
  [
    text("body"),
    objList(
      "points",
      "tourPoint",
      [
        str("text", { required: true }),
        status("Only for a point that is not shipped: it gets its own chip."),
      ],
      { title: "Points", preview: { select: { title: "text", subtitle: "status" } } },
    ),
    typed("shot", "productShot"),
    typed("photo", "photoRef", { description: "With a shot too, the photo sits behind it." }),
    bool("flip", { description: "Put the picture on the reading-start side." }),
    status(),
    bool("sub", {
      description: "A smaller row that belongs to the row above it (its title is an h3).",
    }),
    typed("link", "linkRef"),
  ],
  {
    requireTitle: true,
    description:
      "A part of a product tour: words beside a picture, where a single point can carry its own status.",
  },
);

export const tourIntro = defineSection(
  "tourIntro",
  "Tour statement",
  [
    text("body", { rows: 3, description: "The statement, drawn large." }),
    bool("center", { description: "Centre the words (a statement band)." }),
  ],
  {
    description:
      'Words without a picture: a statement band ("The problem") or the head of the rows that follow.',
  },
);

export const tourSplit = defineSection(
  "tourSplit",
  "Tour band (title beside words)",
  [
    text("body", { rows: 3, description: "The sentence beside the title." }),
    strList("points", { required: true, title: "Points" }),
    str("kind", {
      list: [
        { title: "Lime tick", value: "check" },
        { title: "Cross (rules we never break)", value: "never" },
      ],
      radio: true,
    }),
    num("columns", { list: [1, 2] }),
  ],
  {
    requireTitle: true,
    description: "A band with its title on one side and its words on the other.",
  },
);

export const tourGrid = defineSection(
  "tourGrid",
  "Tour cards",
  [
    objList(
      "items",
      "tourCard",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        iconField(),
        pictogramField(),
        status("Only for a card that is not shipped: it gets its own chip."),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "status" } } },
    ),
    num("columns", { list: [2, 3, 4] }),
  ],
  { description: "Cards where a single card can carry its own status chip." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  tourRow,
  tourIntro,
  tourSplit,
  tourGrid,
];
