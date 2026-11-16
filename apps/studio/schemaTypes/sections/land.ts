/**
 * The 2026-11 redesign's generic new sections — mirrors
 * `apps/web/lib/marketing/content/schema/land.ts` field for field. Page-specific new sections
 * live in `./land/<area>.ts`.
 */
import {
  bool,
  defineSection,
  iconField,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../helpers";
import { BAND_BADGE_KINDS, ROLE_KEYS, SHIP_STATUSES } from "../lists";

const status = (description = "Leave empty for a shipped part.") =>
  str("status", { list: SHIP_STATUSES, description });
const who = (required = false) =>
  strList("who", { list: ROLE_KEYS, required, title: "Who it is for" });
const shot = (description?: string) => typed("shot", "productShot", { description });
const photo = (description?: string) => typed("photo", "photoRef", { description });

export const featureRow = defineSection(
  "featureRow",
  "Feature row",
  [
    text("body"),
    strList("checks", { title: "Points" }),
    shot(),
    photo("With a shot too, the photo sits behind it."),
    bool("flip", { description: "Put the picture on the reading-start side." }),
    status(),
    str("statusNote", { description: 'Shown beside the status chip, e.g. "Planned for 2027".' }),
    typed("link", "linkRef"),
    who(),
  ],
  { requireTitle: true, description: "Words beside one picture. Rows alternate down a page." },
);

export const moduleGrid = defineSection(
  "moduleGrid",
  "Platform parts (cards)",
  [
    typed("link", "linkRef"),
    objList(
      "items",
      "moduleCard",
      [
        str("module", {
          required: true,
          description: "Stable id of the part: schedule, front-desk, coaching…",
          regex: { pattern: /^[a-z0-9-]+$/, name: "kebab-case" },
        }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        pictogramField(),
        iconField(),
        who(true),
        shot(),
        str("href", { required: true }),
        str("linkLabel", { required: true, description: 'The link\'s words, e.g. "Money tour".' }),
        status(),
        str("comingNote", {
          description: "A part of this card that is not shipped, named beside a Coming chip.",
        }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "module" } } },
    ),
  ],
  { description: "Home: everything an academy runs, one card per part of the platform." },
);

export const moduleTour = defineSection(
  "moduleTour",
  "Platform part (band)",
  [
    str("number", { required: true, description: '"01" to "09".' }),
    status(),
    objList(
      "features",
      "moduleFeature",
      [str("title", { required: true }), text("body", { required: true, rows: 2 }), status()],
      { required: true, preview: { select: { title: "title" } } },
    ),
    who(true),
    typedList("shots", "productShot", { required: true }),
    photo(),
    bool("flip"),
    typed("tourLink", "linkRef"),
  ],
  { requireTitle: true, description: "The platform page: one band per part of the platform." },
);

export const productBand = defineSection(
  "productBand",
  "Product band",
  [
    text("body", { required: true }),
    objList(
      "badges",
      "bandBadge",
      [str("label", { required: true }), str("kind", { required: true, list: BAND_BADGE_KINDS })],
      { preview: { select: { title: "label", subtitle: "kind" } } },
    ),
    objList(
      "points",
      "bandPoint",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        pictogramField(),
        iconField(),
      ],
      { preview: { select: { title: "title" } } },
    ),
    typed("cta", "ctaLink", { description: "Never the page's lime action: draws as an outline." }),
    typed("link", "linkRef"),
    shot(),
    photo(),
  ],
  {
    requireTitle: true,
    description: "A band for a product shown before it is on general sale (Oversight).",
  },
);

export const LAND_CORE_SECTIONS = [featureRow, moduleGrid, moduleTour, productBand];
