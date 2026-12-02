/** Sport-page sections — mirrors `content/schema/sports.ts`. */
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
  typedList,
} from "../helpers.constant";
import { PERSONAS } from "../lists.constant";

const sport = str("sport", { required: true, description: "Sport registry key / card slug." });

export const cardGallery = defineSection("cardGallery", "Card gallery", [
  strList("sports", { required: true, description: "Card slugs in display order." }),
  typed("shot", "productShot", { description: "Several cards side by side, as one shot." }),
  objList(
    "points",
    "cardGalleryPoint",
    [str("title", { required: true }), text("body", { required: true, rows: 2 })],
    { description: "Short points under the shot.", preview: { select: { title: "title" } } },
  ),
  str("cardAlt", {
    description: "Alt text of each sport's sample card; {sport} is the sport's name.",
  }),
]);

export const sportHero = defineSection(
  "sportHero",
  "Sport hero",
  [
    sport,
    text("body", { required: true }),
    ctaList("ctas", { required: true }),
    strList("bullets", { required: true }),
    typedList("links", "linkRef", {
      max: 2,
      description:
        "Two quiet text links shown in place of the actions (the header's Book a demo stays the one lime action).",
    }),
    typed("shot", "productShot", {
      description:
        "A console shot beside the words, or a card (frame detail or stage) over the sport's illustration.",
    }),
    typed("parent", "linkRef", { description: 'The breadcrumb\'s parent page, e.g. "Sports".' }),
  ],
  { requireTitle: true },
);

export const sportRoles = defineSection("sportRoles", "Sport roles", [
  sport,
  objList(
    "items",
    "sportRole",
    [
      str("role", { required: true, list: PERSONAS }),
      str("label", { description: 'Renames the role on this page, e.g. "Instructors".' }),
      str("headline", { required: true }),
      strList("points", { required: true }),
      str("linkLabel", {
        description: 'The words of the link to the role\'s page, e.g. "For coaches".',
      }),
    ],
    { required: true, preview: { select: { title: "role", subtitle: "headline" } } },
  ),
  bool("compact", {
    description: "Short cards: each role's points read as one sentence, with no link.",
  }),
]);

export const sportTerminology = defineSection("sportTerminology", "Sport terminology", [
  sport,
  str("example", {
    required: true,
    description:
      "Example sentence using the sport's words, e.g. \"Saturday's {event} on {venue} 2\".",
  }),
  str("exampleCaption", {
    description: 'The line under the example, e.g. "How a match reminder reads for football".',
  }),
  str("columnLabel", { description: 'The heading of the sport\'s column, e.g. "In football".' }),
  str("generalLabel", { description: 'The heading of the general column, e.g. "In general".' }),
  obj(
    "terms",
    ["event", "events", "training", "venue", "score", "mvp", "squad", "position"].map((k) =>
      str(k, { required: true }),
    ),
    { description: "The general word for each term, in the order of the table." },
  ),
  strList("rows", {
    list: ["event", "events", "training", "venue", "score", "mvp", "squad", "position"],
    description: "The rows of the table, in order. Empty: all eight.",
  }),
  str("layout", {
    list: ["table", "chips"],
    description: "Table (default), or the sport's words as chips beside the example as a message.",
  }),
  str("messageFrom", { description: "Chips layout: who the example message is from." }),
  str("messageTime", { description: 'Chips layout: the time on the message, e.g. "16:40".' }),
]);

export const sportAttributes = defineSection("sportAttributes", "Sport attributes", [
  sport,
  strList("howAssessed", { description: "How an assessment is taken, numbered. May be empty." }),
  objList(
    "cards",
    "sportAttributeCard",
    [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      iconField(),
      pictogramField(),
    ],
    {
      description:
        "What is measured, as cards (no icon: a short tile). Empty: the registry's attribute list.",
      preview: { select: { title: "title" } },
    },
  ),
  obj("note", [str("title", { required: true }), text("body", { required: true, rows: 2 })], {
    description: 'One line under the cards with a bold lead-in, e.g. "Fitness tests."',
  }),
]);

export const playerCard = defineSection("playerCard", "Player card", [
  sport,
  strList("points", { required: true }),
  text("body", { rows: 2 }),
  text("ageRule", { rows: 2, description: "The line after the points: who sees numbers by age." }),
  typed("shot", "productShot", { description: "The card as staff or a family see it." }),
  bool("cardEnd", { description: "Put the card on the reading-end side (default: first)." }),
  str("list", { list: ["numbered", "checks"], description: "How the points are listed." }),
]);

export const SPORT_SECTIONS = [
  cardGallery,
  sportHero,
  sportRoles,
  sportTerminology,
  sportAttributes,
  playerCard,
];
