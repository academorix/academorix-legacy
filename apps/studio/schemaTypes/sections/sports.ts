/** Sport-page sections — mirrors `content/schema/sports.ts`. */
import { ctaList, defineSection, objList, str, strList, text } from "../helpers";
import { PERSONAS } from "../lists";

const sport = str("sport", { required: true, description: "Sport registry key / card slug." });

export const cardGallery = defineSection("cardGallery", "Card gallery", [
  strList("sports", { required: true, description: "Card slugs in display order." }),
]);

export const sportHero = defineSection(
  "sportHero",
  "Sport hero",
  [
    sport,
    text("body", { required: true }),
    ctaList("ctas", { required: true }),
    strList("bullets", { required: true }),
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
      str("headline", { required: true }),
      strList("points", { required: true }),
    ],
    { required: true, preview: { select: { title: "role", subtitle: "headline" } } },
  ),
]);

export const sportTerminology = defineSection("sportTerminology", "Sport terminology", [
  sport,
  str("example", {
    required: true,
    description:
      "Example sentence using the sport's words, e.g. \"Saturday's {event} on {venue} 2\".",
  }),
]);

export const sportAttributes = defineSection("sportAttributes", "Sport attributes", [
  sport,
  strList("howAssessed", { required: true }),
]);

export const playerCard = defineSection("playerCard", "Player card", [
  sport,
  strList("points", { required: true }),
]);

export const SPORT_SECTIONS = [
  cardGallery,
  sportHero,
  sportRoles,
  sportTerminology,
  sportAttributes,
  playerCard,
];
