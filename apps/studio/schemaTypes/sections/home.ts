/** Home-page sections — mirrors `content/schema/home.ts`. */
import {
  bool,
  ctaList,
  defineSection,
  num,
  obj,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
} from "../helpers";
import { CURRENCIES, PERSONA_CONSOLES, PERSONA_PHONES, PERSONAS } from "../lists";

export const personaHero = defineSection(
  "personaHero",
  "Persona hero",
  [
    text("body", { required: true }),
    ctaList("ctas", { required: true }),
    strList("bullets"),
    objList(
      "personas",
      "persona",
      [
        str("key", { required: true, list: PERSONAS }),
        str("label", { required: true }),
        str("headline", { required: true }),
        strList("points", { required: true }),
        str("phone", {
          required: true,
          list: PERSONA_PHONES,
          description: "Which phone mockup to show.",
        }),
        str("console", {
          required: true,
          list: PERSONA_CONSOLES,
          description: "Which console mockup to show.",
        }),
        str("href", { required: true }),
        str("linkLabel", {
          description:
            'The link\'s words, written whole for this persona and language ("Academorix for coaches"). Empty: the link shows the label.',
        }),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "headline" } } },
    ),
  ],
  { requireTitle: true },
);

export const dayTimeline = defineSection("dayTimeline", "Day timeline", [
  objList(
    "steps",
    "timelineStep",
    [
      str("key", { required: true }),
      str("time", { required: true }),
      str("title", { required: true }),
      text("body", { required: true }),
      str("who", { required: true }),
      pictogramField("pictogram", { required: true }),
    ],
    { required: true, preview: { select: { title: "title", subtitle: "time" } } },
  ),
]);

export const sportSwitcher = defineSection("sportSwitcher", "Sport switcher", [
  strList("sports", { required: true, description: "Sport slugs in switcher order." }),
  typed("link", "linkRef"),
]);

export const sportGrid = defineSection("sportGrid", "Sport grid", [typed("link", "linkRef")]);

export const academyCharts = defineSection("academyCharts", "Academy charts", [
  text("note", { required: true }),
]);

export const roiCalculator = defineSection("roiCalculator", "ROI calculator", [
  obj(
    "defaults",
    [
      num("athletes", { required: true, min: 0 }),
      num("adminHours", { required: true, min: 0 }),
      num("overduePct", { required: true, min: 0, max: 100 }),
      num("monthlyFee", { required: true, min: 0 }),
    ],
    { required: true },
  ),
  obj(
    "assumptions",
    [
      num("adminSavedPct", { required: true, min: 0, max: 100 }),
      num("overdueRecoveredPct", { required: true, min: 0, max: 100 }),
      num("hourlyCost", { required: true, min: 0 }),
      str("currency", { required: true, list: CURRENCIES }),
    ],
    { required: true, description: "Shown next to the result, so the maths is inspectable." },
  ),
  text("note", { required: true }),
]);

export const rtlDemo = defineSection("rtlDemo", "RTL demo", [
  strList("points", { required: true }),
]);

/**
 * Logos of academies and clubs that use Academorix. Nothing renders until a logo has an image
 * and "Permission confirmed" is ticked.
 */
export const trustLogos = defineSection("trustLogos", "Trust logos", [
  objList(
    "logos",
    "trustLogo",
    [
      str("name", {
        required: true,
        description: "The club or academy (also the logo's alt text).",
      }),
      typed("logo", "accessibleImage"),
      str("href", { description: "Optional link to the club's site (https://…)." }),
      bool("permissionConfirmed", {
        title: "Permission confirmed",
        description:
          "Tick only with the club's written permission to show its name and logo. Unticked logos never render.",
        initialValue: false,
      }),
    ],
    { preview: { select: { title: "name", subtitle: "href", media: "logo" } } },
  ),
]);

export const HOME_SECTIONS = [
  trustLogos,
  personaHero,
  dayTimeline,
  sportSwitcher,
  sportGrid,
  academyCharts,
  roiCalculator,
  rtlDemo,
];
