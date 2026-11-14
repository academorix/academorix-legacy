/**
 * New section types of the "tours-grow" area (the product tours for families, marketing,
 * academy websites, apps and AI) — mirrors
 * `apps/web/lib/marketing/content/schema/land/tours-grow.ts` field for field.
 */
import {
  bool,
  ctaList,
  defineSection,
  iconField,
  num,
  obj,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

const status = (description = "Leave empty for a shipped part.") =>
  str("status", { list: SHIP_STATUSES, description });

const notice = () =>
  obj(
    "notice",
    [
      str("label", { required: true, description: 'The warning chip, e.g. "Proposed prices".' }),
      text("body", { rows: 2, description: "One quiet line beside the chip." }),
    ],
    { description: "A caution beside the picture or the actions.", collapsed: true },
  );

const SHOT_SPANS = [
  { title: "A third", value: "third" },
  { title: "Half", value: "half" },
  { title: "Two thirds", value: "twoThirds" },
  { title: "Full width", value: "full" },
];

export const growHero = defineSection(
  "growHero",
  "Tour hero",
  [
    text("body", { required: true }),
    str("badge", {
      description: 'A chip above the title, e.g. "Academorix AI · Beta · On every plan".',
    }),
    bool("ai", { description: "Draw the brand AI mark in the badge." }),
    objList("highlights", "growHighlight", [str("text", { required: true }), iconField()], {
      preview: { select: { title: "text" } },
    }),
    ctaList("ctas"),
    typed("link", "linkRef", {
      description: 'A quiet text link under the actions ("See how it works").',
    }),
    str("note", { description: "One quiet line under the actions." }),
    iconField("noteIcon"),
    notice(),
    typedList("shots", "productShot", {
      required: true,
      max: 2,
      description: "One shot, or two phones side by side.",
    }),
  ],
  { requireTitle: true, description: "The top of a product tour: words, actions and the shots." },
);

export const growGroup = defineSection(
  "growGroup",
  "Tour part",
  [
    status("A part that is not shipped: the chip sits above the title."),
    objList(
      "rows",
      "growRow",
      [
        str("anchor", {
          description: "In-page anchor (#anchor).",
          regex: { pattern: /^[a-z0-9-]+$/, name: "kebab-case" },
        }),
        str("eyebrow"),
        str("title", { required: true }),
        str("titleMark", { description: "A substring of the title painted in the mark colour." }),
        text("body"),
        strList("checks", { title: "Points" }),
        typed("shot", "productShot"),
        typed("photo", "photoRef", { description: "With a shot too, the photo sits behind it." }),
        bool("flip", { description: "Put the picture on the reading-start side." }),
        status(),
        notice(),
        typed("link", "linkRef"),
      ],
      { preview: { select: { title: "title", subtitle: "eyebrow" } } },
    ),
    objList(
      "shots",
      "growShot",
      [
        typed("shot", "productShot", { required: true }),
        str("variant", { list: SHOT_SPANS, description: "How wide the shot sits in the strip." }),
      ],
      { preview: { select: { title: "shot.alt", subtitle: "variant" } } },
    ),
    text("note", { rows: 2, description: "A footnote under the part." }),
    typed("link", "linkRef"),
  ],
  { description: "One part of a tour: a head, rows of words beside a shot, a strip of shots." },
);

export const growCards = defineSection(
  "growCards",
  "Tour cards",
  [
    objList(
      "items",
      "growCard",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        iconField(),
        pictogramField(),
        str("step", { description: 'A phase number ("1"), shown instead of the icon tile.' }),
        str("kicker", { description: "A short label beside the phase number." }),
        str("tag", { description: 'Who the card is for, e.g. "Coaches".' }),
        strList("checks", { title: "Points" }),
        objList(
          "specs",
          "growSpec",
          [
            str("key", { required: true, description: 'The detail\'s number, e.g. "1.2".' }),
            str("text", { required: true }),
          ],
          { preview: { select: { title: "text", subtitle: "key" } } },
        ),
        status(),
        str("chip", {
          description: 'A green chip for something that works today ("Connects today").',
        }),
        str("note", { description: "A fine line at the foot of the card." }),
        typed("link", "linkRef"),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "tag" } } },
    ),
    num("columns", { list: [2, 3, 4] }),
    text("note", { rows: 2, description: "A footnote under the cards." }),
    iconField("noteIcon"),
    typed("link", "linkRef"),
  ],
  { description: "A grid of cards: an icon, words, points and a chip; or numbered phases." },
);

export const growPairs = defineSection(
  "growPairs",
  "Today and with Academorix",
  [
    str("beforeLabel", { required: true, description: 'e.g. "Today".' }),
    str("afterLabel", { required: true, description: 'e.g. "With Academorix".' }),
    objList(
      "pairs",
      "growPair",
      [text("before", { required: true, rows: 2 }), text("after", { required: true, rows: 2 })],
      { required: true, preview: { select: { title: "after", subtitle: "before" } } },
    ),
  ],
  { description: "What happens today beside what changes, line by line." },
);

export const growSteps = defineSection(
  "growSteps",
  "Steps",
  [
    objList(
      "items",
      "growStep",
      [str("title", { required: true }), text("body", { required: true, rows: 2 })],
      { required: true, preview: { select: { title: "title" } } },
    ),
    text("note", { rows: 2 }),
  ],
  { description: "Numbered steps to get started." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  growHero,
  growGroup,
  growCards,
  growPairs,
  growSteps,
];
