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
} from "../helpers.constant";
import { CURRENCIES, PERSONA_CONSOLES, PERSONA_PHONES, PERSONAS } from "../lists.constant";
import { holoCardFields, holoLabelFields } from "./land/home.constant";

export const personaHero = defineSection(
  "personaHero",
  "Persona hero",
  [
    text("body", { required: true }),
    ctaList("ctas", { required: true }),
    strList("bullets"),
    str("note", { description: 'One quiet line under the actions ("The trial needs no card.").' }),
    str("personasLabel", { description: 'Small label over the persona tabs ("See it as").' }),
    objList(
      "personas",
      "persona",
      [
        str("key", { required: true, list: [...PERSONAS, "frontDesk", "medical"] }),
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
        typed("shot", "productShot", {
          description: "The screen this persona sees, beside the tabs (the 2026-11 design).",
        }),
        str("photo", { description: "The scene's cast photo behind the screens (library id)." }),
        typed("overlay", "productShot", {
          description: "A second, smaller screen beside the main one in the scene.",
        }),
        typed("phoneShot", "productShot", {
          description: "The screen in the phone's own hero; empty: the scene's main screen.",
        }),
        obj("card", holoCardFields(), {
          description: "The athlete's scene: a real player card instead of a screen.",
        }),
        str("line", { description: "One line under the chosen tab (what this person sees)." }),
        obj(
          "person",
          [
            str("name", { required: true, description: "A child by first name only." }),
            str("line", {
              required: true,
              description: 'Their role: "Owner, Elite Sports Academy".',
            }),
            str("photo", { description: "Staff: the official headshot (library id, img-034)." }),
            str("avatar", {
              description: "Families and athletes: the drawn character (file path).",
            }),
          ],
          { description: "The person on the scene's chip." },
        ),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "headline" } } },
    ),
    text("bodyShort", {
      rows: 2,
      description: "The phone's one short sentence under the headline (body on wider screens).",
    }),
    str("secondaryShort", {
      description:
        "The secondary action's shorter words in the phone's row of two (\"Free trial\").",
    }),
    strList("phoneOrder", {
      description: "Persona keys in the order the phone's chips show them (family first).",
    }),
    obj("cardLabels", holoLabelFields(), {
      description: "The words of the athlete's card in its scene (as the player card section).",
    }),
    obj(
      "carousel",
      [
        str("label", { required: true }),
        str("previous", { required: true }),
        str("next", { required: true }),
        str("pause", { required: true }),
        str("play", { required: true }),
        str("count", { description: 'The counter: "{n} of {total}".' }),
      ],
      { description: "Accessible names of the scene carousel and its controls." },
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
  objList(
    "cards",
    "switcherCard",
    [
      str("sport", { required: true, description: "Sport registry key, or generic." }),
      str("label", { required: true, description: "The chip's words." }),
      typed("shot", "productShot"),
      text("note", { rows: 2, description: "Shown instead of a shot (the universal profile)." }),
    ],
    {
      description: "The 2026-11 design: one chip per card, in this order.",
      preview: { select: { title: "label", subtitle: "sport" } },
    },
  ),
]);

export const sportGrid = defineSection("sportGrid", "Sport grid", [typed("link", "linkRef")]);

export const academyCharts = defineSection("academyCharts", "Academy charts", [
  text("note", { required: true }),
  typed("shot", "productShot", { description: "The charts as a shot; the note is its caption." }),
  typed("link", "linkRef"),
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
  typed("shot", "productShot", { description: "A screen in Arabic, right to left." }),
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
