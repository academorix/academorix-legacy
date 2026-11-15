/**
 * New section types of the "home" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/home.ts` field for field.
 */
import {
  defineSection,
  iconField,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

export const homePricing = defineSection(
  "homePricing",
  "Pricing teaser (home)",
  [
    typed("link", "linkRef", { required: true }),
    obj(
      "labels",
      [
        str("athletes", { required: true, description: 'Row label, e.g. "Athletes".' }),
        str("staff", { required: true, description: 'Row label, e.g. "Staff logins".' }),
        str("aiCredits", { required: true, description: 'Row label, e.g. "AI credits a month".' }),
        str("perMonth", { required: true, description: 'After a price, e.g. "a month".' }),
        str("from", { required: true, description: 'Before an agreed price, e.g. "from".' }),
        str("mostPopular", { required: true, description: "The chip on the most popular plan." }),
        str("unlimited", { required: true, description: 'A figure with no limit: "Unlimited".' }),
      ],
      {
        required: true,
        description: "The words of each plan card. Prices and allowances come from the price book.",
      },
    ),
    objList("notes", "homePricingNote", [text("text", { required: true, rows: 2 }), iconField()], {
      preview: { select: { title: "text" } },
    }),
  ],
  {
    description:
      "Home: the four plans with prices and allowances from the price book, and short notes under them.",
  },
);

export const homeApps = defineSection(
  "homeApps",
  "Apps (home)",
  [
    objList(
      "platforms",
      "homeAppsPlatform",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        iconField(),
        str("status", { list: SHIP_STATUSES, description: "Leave empty for a shipped part." }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "status" } } },
    ),
    typedList("shots", "productShot", { required: true, description: "App screens (phones)." }),
    typed("link", "linkRef"),
  ],
  { description: "Home: the app, the console and the desktop app beside two app screens." },
);

/**
 * One child's player card (`HoloCardData`): the child, the coach's values and the words on the
 * back. Shared by `playerCardHolo` and the athlete's scene of `personaHero`.
 */
export const holoCardFields = () => [
  str("key", { required: true, description: 'Stable id, e.g. "zayd".' }),
  str("sport", { required: true, description: "Sport registry key (football, swimming…)." }),
  str("name", { required: true, description: "First name only (a child)." }),
  str("photo", {
    description:
      "A consented cut-out photo from the library (img-003). Empty: the drawn character.",
  }),
  str("avatar", { required: true, description: "The drawn character (a file under /shots)." }),
  str("group", { required: true, description: 'The team on the card\'s foot ("U10 Boys").' }),
  str("ageGroup", { description: 'Rated against ("U10"); empty for a card with no tier.' }),
  str("season", { required: true }),
  str("academy", { required: true }),
  strList("chips", { description: 'Short chips beside the overall ("MID", "Right").' }),
  str("headline", { description: "A card with no tier: the best time's event." }),
  str("role", { description: "The role under the name on the back." }),
  num("level", { integer: true, description: "A level card's level." }),
  objList(
    "values",
    "holoCardValue",
    [str("key", { required: true }), num("value", { required: true })],
    {
      required: true,
      description:
        "The coach's values, keyed like the sport's card config (ratings, seconds, skills).",
      preview: { select: { title: "key", subtitle: "value" } },
    },
  ),
  strList("improved", { description: "Stat keys shown with an up arrow on the back." }),
  str("period", { required: true, description: '"This season · 1 Sep to 14 Nov".' }),
  objList(
    "totals",
    "holoCardTotal",
    [str("value", { required: true }), str("label", { required: true })],
    {
      required: true,
      preview: { select: { title: "value", subtitle: "label" } },
    },
  ),
  str("measured", { description: "The measured line on the back." }),
  text("quote", { required: true, rows: 2 }),
  obj("approvedBy", [str("line", { required: true }), str("photo")], { required: true }),
  str("pickLine", { description: "Under the card in the picker, for a card with no tier." }),
];

/** The words of a holo card, its toggle, picker and ladder (`PlayerCardHoloSection["labels"]`). */
export const holoLabelFields = () => [
  str("showBack", { required: true }),
  str("showFront", { required: true }),
  str("hint", { required: true }),
  str("hintTouch"),
  str("pickTitle", { required: true }),
  text("pickBody", { rows: 2 }),
  str("ladderTitle", { required: true }),
  text("ladderBody", { rows: 2 }),
  obj(
    "tierRules",
    [
      str("bronze", { required: true }),
      str("silver", { required: true }),
      str("gold", { required: true }),
      str("elite", { required: true }),
    ],
    { required: true, description: "{silver}, {gold} and {elite} are the registry's thresholds." },
  ),
  str("against", { required: true, description: '"vs {group}".' }),
  str("ratingsAgainst", { required: true, description: '"Ratings, against {group}".' }),
  str("personalBests", { required: true }),
  str("bestTimes", { required: true }),
  str("level", { required: true, description: '"Level {level}".' }),
  str("skillsFor", { required: true, description: '"Skills signed off for level {next}".' }),
  str("of", { required: true, description: '"{passed} of {total}".' }),
  str("pb", { required: true }),
  text("srRating", { required: true, rows: 2 }),
  text("srTimes", { required: true, rows: 2 }),
  text("srLevel", { required: true, rows: 2 }),
];

export const playerCardHolo = defineSection(
  "playerCardHolo",
  "Player card (interactive)",
  [
    strList("points"),
    typedList("links", "linkRef"),
    objList("cards", "holoCard", holoCardFields(), {
      required: true,
      preview: { select: { title: "name", subtitle: "sport" } },
    }),
    obj("labels", holoLabelFields(), {
      required: true,
      description: "Words of the card, the toggle, the picker and the ladder.",
    }),
  ],
  {
    description:
      "The interactive player card: tilts and turns over, a picker of four children in four sports, and the tier ladder.",
  },
);

const personaCardFields = () => [
  str("role", { required: true }),
  str("surface", { description: '"Console" or "App".' }),
  str("name", { required: true, description: "A child by first name only." }),
  str("photo", { description: "Staff: the official headshot (library id)." }),
  str("avatar", {
    description: "Families and athletes: the drawn character (a file under /shots).",
  }),
  strList("points"),
  str("line"),
  str("href", { required: true }),
  str("linkLabel"),
  typed("shot", "productShot"),
];

export const personaCards = defineSection(
  "personaCards",
  "Persona cards",
  [
    obj("lead", personaCardFields(), { required: true, description: "The large card." }),
    objList("apps", "personaAppCard", personaCardFields(), {
      required: true,
      preview: { select: { title: "name", subtitle: "role" } },
    }),
    objList("more", "personaSmallCard", personaCardFields(), {
      preview: { select: { title: "name", subtitle: "role" } },
    }),
    str("officialPhoto", { description: 'The chip on a large staff photo: "Official photo".' }),
  ],
  {
    description:
      "Who it is for: the owner's large card, three app cards with phones and a row of small cards.",
  },
);

/** `CapabilityIcon`: the glyph of a capability card or group. */
const CAPABILITY_ICONS = [
  "calendar",
  "desk",
  "personPlus",
  "shield",
  "badge",
  "card",
  "file",
  "comment",
  "globe",
  "megaphone",
  "chart",
  "star",
  "display",
  "phone",
  "ai",
  "pin",
  "organization",
  "plug",
  "tag",
  "upload",
  "lock",
  "grid",
  "eye",
].map((value) => ({ title: value, value }));

/** `CapabilityStatus`: the chip beside a capability. */
const CAPABILITY_STATUSES = [
  { title: "Coming", value: "coming" },
  { title: "Add-on", value: "addOn" },
  { title: "Beta", value: "beta" },
];

const capabilityItems = (name: string) =>
  objList(
    name,
    "capabilityItem",
    [
      str("text", { required: true }),
      str("status", {
        list: CAPABILITY_STATUSES,
        description: "Leave empty for a shipped capability.",
      }),
      str("plan", {
        description: 'The plan it is sold from ("Pro+"), as the price book names it.',
      }),
    ],
    { required: true, preview: { select: { title: "text", subtitle: "status" } } },
  );

export const homeCapabilities = defineSection(
  "homeCapabilities",
  "All capabilities (home)",
  [
    str("stripLabel", { required: true, description: 'The strip\'s name: "Capability groups".' }),
    objList(
      "groups",
      "capabilityGroup",
      [
        str("anchor", { required: true }),
        str("title", { required: true }),
        str("line", { required: true }),
        str("icon", { required: true, list: CAPABILITY_ICONS }),
        objList(
          "cards",
          "capabilityCard",
          [
            str("title", { required: true }),
            str("icon", { required: true, list: CAPABILITY_ICONS }),
            text("pain", { required: true, rows: 2 }),
            capabilityItems("items"),
            str("href", { required: true, description: "The capability's one home page." }),
            str("linkLabel", { required: true }),
          ],
          { required: true, preview: { select: { title: "title", subtitle: "href" } } },
        ),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "line" } } },
    ),
    obj(
      "second",
      [
        str("anchor", { required: true }),
        str("stripTitle", { required: true }),
        str("stripLine", { required: true }),
        str("icon", { required: true, list: CAPABILITY_ICONS }),
        str("eyebrow", { required: true }),
        str("status", { list: CAPABILITY_STATUSES }),
        str("title", { required: true }),
        str("titleMark"),
        text("lede", { required: true, rows: 2 }),
        typed("cta", "linkRef", { required: true }),
        typed("link", "linkRef"),
        capabilityItems("items"),
      ],
      { description: "The second product's dark band (Oversight), also the strip's last entry." },
    ),
    obj(
      "labels",
      [
        str("coming", { required: true }),
        str("addOn", { required: true }),
        str("beta", { required: true }),
      ],
      { required: true, description: "The chips' words." },
    ),
  ],
  {
    description:
      "Home: every capability grouped, a strip of the groups, and the second product's band.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  homePricing,
  homeApps,
  playerCardHolo,
  personaCards,
  homeCapabilities,
];
