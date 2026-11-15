/**
 * New section types of the "sports" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/sports.ts` field for field. A sport's words, card,
 * attributes, boards and competition formats come from the sport registry in code, never from here.
 */
import {
  bool,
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
const shot = (description?: string) => typed("shot", "productShot", { description });
const photo = (description?: string) => typed("photo", "photoRef", { description });
const sport = str("sport", { required: true, description: "Sport registry key." });

const points = () =>
  objList("points", "sportPoint", [text("text", { required: true, rows: 2 }), status()], {
    preview: { select: { title: "text", subtitle: "status" } },
  });

const features = (required = false) =>
  objList(
    "items",
    "sportFeature",
    [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      pictogramField(),
      iconField(),
      status(),
    ],
    { required, preview: { select: { title: "title", subtitle: "status" } } },
  );

export const sportsHero = defineSection(
  "sportsHero",
  "Sports index hero",
  [
    text("body", { required: true }),
    typed("link", "linkRef", { description: 'A quiet link, e.g. "Your sport isn\'t listed?".' }),
    shot("A wide console shot under the words."),
  ],
  { requireTitle: true, description: "Sports index: the words, one quiet link and a wide shot." },
);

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
        strList("show", {
          description:
            "The registry capabilities shown as chips, in order (only those the sport has). Empty: the first three.",
        }),
      ],
      { required: true, preview: { select: { title: "sport", subtitle: "card" } } },
    ),
    objList(
      "capabilities",
      "sportCapabilityLabel",
      [
        str("key", {
          required: true,
          description: "The registry's capability, e.g. LEAGUE_TABLE.",
        }),
        str("label", { required: true }),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "key" } } },
    ),
    obj("other", [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      typed("link", "linkRef", { required: true }),
    ]),
  ],
  {
    description:
      "Sports index: a tile per registry sport (words, card and capabilities from the registry), then the universal profile.",
  },
);

export const sportStudioModes = defineSection(
  "sportStudioModes",
  "Coach Studio boards (sports)",
  [
    objList(
      "items",
      "sportStudioMode",
      [
        str("mode", {
          required: true,
          list: ["field", "sets", "sequence"],
          description: "The registry's studio mode; the sports under it come from the registry.",
        }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        pictogramField(),
        iconField(),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "mode" } } },
    ),
  ],
  { description: "Sports index: the three kinds of Coach Studio board." },
);

export const sportRegistry = defineSection(
  "sportRegistry",
  "One registry (sports)",
  [
    text("body", { required: true }),
    strList("points"),
    obj(
      "aside",
      [
        str("eyebrow"),
        str("title", { required: true }),
        strList("points", { required: true }),
        typed("link", "linkRef"),
      ],
      { required: true, description: "The card for a sport that is not built in." },
    ),
  ],
  { description: "Sports index: one registry for every academy, and the universal profile." },
);

export const sportGroups = defineSection(
  "sportGroups",
  "Sport groups",
  [
    text("body", { required: true }),
    points(),
    shot(),
    photo("With a shot too, the photo sits behind it."),
    bool("flip", { description: "Put the picture on the reading-start side." }),
  ],
  { requireTitle: true, description: "Sport page: how squads or classes are run, beside a shot." },
);

export const sportCompetition = defineSection(
  "sportCompetition",
  "Sport competition",
  [
    sport,
    obj(
      "belts",
      [
        str("stripes", { required: true, description: 'Under each belt, e.g. "{count} stripes".' }),
        str("top", { required: true, description: 'Under the top belt, e.g. "Top belt".' }),
      ],
      { description: "Draws the sport's belt order from the registry, with these words." },
    ),
    objList(
      "steps",
      "sportStep",
      [str("title", { required: true }), text("body", { required: true, rows: 2 })],
      { preview: { select: { title: "title" } } },
    ),
    points(),
    typedList("shots", "productShot", { max: 2 }),
    obj("aside", [str("title", { required: true }), text("body", { required: true, rows: 2 })], {
      description: "Words under the last shot (formats, tie-breaks).",
    }),
    features(),
  ],
  { description: "Sport page: match day, ladders or gradings." },
);

export const sportStudio = defineSection(
  "sportStudio",
  "Sport Coach Studio",
  [
    text("body", { required: true }),
    points(),
    shot("The board: field board, set builder or sequence."),
    photo(),
    bool("flip", { description: "Put the picture on the reading-start side." }),
  ],
  { requireTitle: true, description: "Sport page: the sport's Coach Studio board." },
);

export const sportFeatures = defineSection(
  "sportFeatures",
  "Sport features",
  [features(true), num("columns", { list: [2, 3, 4] })],
  { description: "Sport page: cards with a status each (apps, tournaments)." },
);

export const sportLinks = defineSection(
  "sportLinks",
  "Sport links",
  [
    objList(
      "items",
      "sportLink",
      [
        str("eyebrow"),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        str("href", { required: true }),
        str("linkLabel", { required: true }),
        pictogramField(),
        iconField(),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "href" } } },
    ),
  ],
  { description: "Sport page: the solution pages for this sport, as wide link cards." },
);

export const sportFacts = defineSection(
  "sportFacts",
  "Sport facts (cards)",
  [
    objList(
      "items",
      "sportFact",
      [
        str("value", { required: true, description: "A count from the sport registry." }),
        str("label", { required: true }),
      ],
      { required: true, preview: { select: { title: "value", subtitle: "label" } } },
    ),
  ],
  {
    description: "A sport's facts at a glance, with a visible head and each fact on its own card.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  sportsHero,
  sportFacts,
  sportDirectory,
  sportStudioModes,
  sportRegistry,
  sportGroups,
  sportCompetition,
  sportStudio,
  sportFeatures,
  sportLinks,
];
