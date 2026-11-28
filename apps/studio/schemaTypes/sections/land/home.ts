/**
 * New section types of the "home" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/home.ts` field for field.
 */
import {
  bool,
  defineSection,
  iconField,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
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
  "The academy in their pocket (home)",
  [
    objList(
      "roles",
      "homeAppRole",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        iconField(),
        typed("link", "linkRef", { required: true, description: "The role's page." }),
        typed("shot", "productShot", {
          required: true,
          description: "The app screen (a phone, shown zoomed and cut by the card).",
        }),
        typed("lift", "productShot", {
          description: "The one part of the screen lifted out in front at full size.",
        }),
      ],
      { required: true, preview: { select: { title: "title" } } },
    ),
    str("alsoTitle", { description: '"Also at the academy".' }),
    objList(
      "also",
      "homeAppAlso",
      [
        str("title", { required: true }),
        str("line", { required: true }),
        iconField(),
        str("href", { required: true }),
      ],
      { preview: { select: { title: "title", subtitle: "href" } } },
    ),
    typed("link", "linkRef", { description: '"Download the apps" (the secondary action).' }),
    str("linkNote", { description: "Beside the link." }),
  ],
  {
    description:
      "Home: one card per person with the zoomed phone and one lifted part, the other people, the downloads link.",
  },
);

const timeChip = (name: string) =>
  obj(
    name,
    [
      str("time", { required: true }),
      str("label", { required: true }),
      str("context", {
        description:
          'The sense of the label where the English word has two ("attendance" for the register, not the sign-up button). Never shown.',
      }),
    ],
    {
      required: true,
      description: 'The time the frame stands for ("17:02", "Register").',
    },
  );

export const homeHero = defineSection(
  "homeHero",
  "Hero, direction C (home)",
  [
    typed("primary", "linkRef", { required: true, description: "Book a demo (the lime action)." }),
    typed("secondary", "linkRef", { description: "Start free trial (always the outline)." }),
    str("note", { description: 'Under the actions: "15 days free. No card needed."' }),
    typed("shot", "productShot", {
      required: true,
      description: "The owner's home at 17:00, cut by the hero's bottom edge.",
    }),
    objList(
      "lifts",
      "homeHeroLift",
      [
        str("place", {
          required: true,
          list: [
            { title: "Start side", value: "start" },
            { title: "Above", value: "top" },
            { title: "End side", value: "end" },
          ],
        }),
        typed("shot", "productShot", { required: true }),
      ],
      { max: 3, preview: { select: { title: "place" } } },
    ),
  ],
  {
    description:
      "Home: the owner's three questions, the two actions and one light product moment with three lifted parts.",
  },
);

export const homePlatform = defineSection(
  "homePlatform",
  "Platform rail (home)",
  [
    typed("link", "linkRef", { description: '"See the whole platform".' }),
    objList(
      "cards",
      "homePlatformCard",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        iconField(),
        str("href", { required: true, description: "The capability's one home page." }),
        strList("who", { required: true, description: 'Who uses it ("Owners", "Coaches").' }),
        typed("shot", "productShot", { required: true }),
        typed("lift", "productShot", { description: "A part lifted out in front." }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "href" } } },
    ),
    obj(
      "labels",
      [
        str("list", { required: true }),
        str("previous", { required: true }),
        str("next", { required: true }),
        str("usedBy", { required: true }),
      ],
      { required: true },
    ),
  ],
  { description: "Home: a rail of capability cards, each a light cropped moment of the console." },
);

export const homeDay = defineSection(
  "homeDay",
  "A day at the academy (home)",
  [
    obj(
      "scene",
      [
        text("alt", { required: true, rows: 3 }),
        str("caption"),
        str("railLabel", {
          required: true,
          description:
            'The name of the three steps under the scene: "The busiest hour, step by step".',
        }),
        obj("console", [typed("shot", "productShot", { required: true }), timeChip("chip")], {
          required: true,
        }),
        obj("kiosk", [typed("shot", "productShot", { required: true }), timeChip("chip")], {
          required: true,
        }),
        obj(
          "phone",
          [
            typed("shot", "productShot", { required: true }),
            timeChip("chip"),
            typed("lift", "productShot"),
          ],
          { required: true },
        ),
      ],
      { required: true, description: "The busiest hour: the register, the kiosk, the pickup." },
    ),
  ],
  { description: "Home: the busiest hour as one scene. The day thread is its own section." },
);

export const homeThread = defineSection(
  "homeThread",
  "The day thread (home)",
  [
    str("groupLabel", {
      required: true,
      description: "The thread's name for assistive technology.",
    }),
    objList(
      "stops",
      "homeDayStop",
      [
        str("key", { required: true }),
        str("time", { required: true }),
        str("title", { required: true }),
        str("who", { required: true }),
        str("label", { required: true, description: '"Registration · Guardian, in the app".' }),
        text("body", { required: true, rows: 2 }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "time" } } },
    ),
    obj(
      "labels",
      [
        str("list", { required: true }),
        str("previous", { required: true }),
        str("next", { required: true }),
        str("count", { required: true, description: '"{n} of {total}".' }),
        str("previousStop", { required: true, description: '"Previous stop: {name}".' }),
        str("nextStop", { required: true, description: '"Next stop: {name}".' }),
      ],
      { required: true },
    ),
  ],
  {
    description:
      "Home: the day, 09:12 to 21:14. The runner fills the line stop by stop every 4 s, one pass, then rests on the first stop.",
  },
);

export const homeSportCards = defineSection(
  "homeSportCards",
  "Every sport, one card (home)",
  [
    objList(
      "cards",
      "homeSportCardsCard",
      [
        obj("card", playerCardFields(), { required: true }),
        str("venue", { required: true, description: '"Pool lanes 3 to 4".' }),
        str("time", { required: true, description: '"17:00".' }),
        str("what", { required: true, description: 'Under the large card: "Times and splits".' }),
      ],
      {
        required: true,
        description: "Ten cards from ten sports, in the order the shelf shows them.",
        preview: { select: { title: "card.name", subtitle: "venue" } },
      },
    ),
    obj("cardLabels", playerCardLabelFields(), {
      required: true,
      description: "The words every player card shares.",
    }),
    typed("link", "linkRef", { description: '"Explore every sport".' }),
    obj(
      "labels",
      [
        str("shelf", { required: true }),
        str("previous", { required: true }),
        str("next", { required: true }),
        str("pickCard", { required: true, description: '"Show {name}\'s {sport} card".' }),
        str("hint", { required: true }),
        str("hintTouch", { required: true }),
        str("showBack", { required: true }),
        str("showFront", { required: true }),
        str("pause", { required: true }),
        str("play", { required: true }),
        str("pauseShort", { required: true }),
        str("playShort", { required: true }),
      ],
      { required: true },
    ),
  ],
  {
    description:
      "Home: the only card section. A shelf of ten cards and one large card; one loop, then it rests.",
  },
);

export const homeLanguages = defineSection(
  "homeLanguages",
  "One academy, every family's language (home)",
  [
    objList(
      "languages",
      "homeLanguage",
      [
        str("code", { required: true, description: 'lang attribute: "en", "ar", "ru".' }),
        str("dir", { required: true, list: ["ltr", "rtl"] }),
        strList("language", {
          required: true,
          description:
            "The notice in this language, in a fixed order (see the type in the site code). Never translated by the site.",
        }),
      ],
      { required: true, min: 3, preview: { select: { title: "code" } } },
    ),
    obj(
      "labels",
      [
        str("console", { required: true }),
        str("phones", { required: true }),
        str("switch", { required: true }),
        str("proofs", { required: true }),
      ],
      { required: true },
    ),
    objList(
      "proofs",
      "homeLanguageProof",
      [
        str("key", { required: true, list: ["mirror", "pick", "digits", "money"] }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
      ],
      { required: true, min: 4, max: 4, preview: { select: { title: "title" } } },
    ),
    obj(
      "demo",
      [
        str("latin", { required: true }),
        str("eastern", { required: true }),
        str("latinNote", { required: true }),
        str("easternNote", { required: true }),
        str("amount", { required: true }),
        strList("currencies", { required: true, min: 3, max: 3 }),
        str("ownWord", { required: true }),
      ],
      { required: true },
    ),
  ],
  {
    description:
      "Home: a notice leaves a console frame and lands on three phones; a switch turns the console to a language; four proofs. Claims only for languages that ship.",
  },
);

export const homeWebsites = defineSection(
  "homeWebsites",
  "Academy websites (home)",
  [
    text("body", { rows: 3 }),
    objList(
      "checks",
      "homeWebsitesCheck",
      [
        str("text", { required: true }),
        str("status", { list: SHIP_STATUSES, description: "Leave empty for a shipped part." }),
      ],
      { preview: { select: { title: "text", subtitle: "status" } } },
    ),
    typed("link", "linkRef"),
    text("alt", { required: true, rows: 3 }),
    str("caption"),
    objList(
      "academies",
      "homeAcademySite",
      [
        str("key", { required: true }),
        str("name", { required: true }),
        str("host", { required: true }),
        str("initials", { required: true }),
        str("crest", { required: true, list: ["shield", "roundel", "diamond"] }),
        str("ground", { required: true, description: "oklch value." }),
        str("accent", { required: true, description: "oklch value." }),
        str("button", { required: true, description: "oklch value (ink type on it)." }),
        str("lines", { required: true, list: ["pool", "court", "mat"] }),
        str("headline", { required: true }),
        text("body", { required: true, rows: 2 }),
        str("cta", { required: true }),
        objList(
          "rows",
          "homeAcademyRow",
          [
            str("time", { required: true }),
            str("name", { required: true }),
            str("place", { required: true }),
            str("color", { required: true, description: "oklch value." }),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "time" } } },
        ),
        str("sport", { required: true }),
        strList("slots", { required: true, min: 2, max: 2 }),
        strList("branches", { required: true }),
        str("contact", { required: true }),
      ],
      {
        required: true,
        min: 3,
        description: "Three invented academies. None belongs to a real club.",
        preview: { select: { title: "name", subtitle: "host" } },
      },
    ),
    obj(
      "words",
      [
        str("timetable", { required: true }),
        str("branches", { required: true }),
        str("seeTimetable", { required: true }),
        str("thisWeek", { required: true }),
        str("sport", { required: true }),
        str("directions", { required: true }),
        str("poweredBy", { required: true }),
        str("bookSlot", { required: true, description: '"Book {slot}".' }),
      ],
      { required: true },
    ),
  ],
  {
    description:
      "Home: words beside an academy site that changes academy every 4 s (three changes, then rests on the first).",
  },
);

export const homeSafety = defineSection(
  "homeSafety",
  "Guardian safety (home)",
  [
    obj(
      "pickup",
      [
        str("childName", { required: true }),
        str("by", { required: true }),
        str("time", { required: true }),
        str("method", { required: true }),
      ],
      { required: true },
    ),
    strList("stages", { required: true }),
    objList(
      "points",
      "homeSafetyPoint",
      [iconField(), str("title", { required: true }), text("body", { required: true, rows: 2 })],
      { required: true, preview: { select: { title: "title" } } },
    ),
    typed("link", "linkRef", { required: true }),
    typed("shot", "productShot", { description: "The family app's pickup screen." }),
    typed("lift", "productShot", { description: "The one-time code lifted out in front." }),
    text("note", { rows: 2, description: "One line under the points." }),
  ],
  { description: "Home: guardian safety on night, the zoomed phone with the code lifted out." },
);

export const homeFacts = defineSection(
  "homeFacts",
  "At a glance (home)",
  [
    objList(
      "items",
      "homeFact",
      [str("value", { required: true }), str("label", { required: true })],
      {
        required: true,
        description: "Product facts counted from code, never headline figures.",
        preview: { select: { title: "value", subtitle: "label" } },
      },
    ),
    str("built", { description: '"Built with academies in the UAE".' }),
    str("residency", { description: '"Personal data hosted in Doha, Qatar".' }),
    str("pilot", { description: '"Piloting with an academy in the UAE".' }),
  ],
  { description: "Home: product facts, then who it is built with and where data is stored." },
);

export const homeFeature = defineSection(
  "homeFeature",
  "Words beside a screen (home)",
  [
    text("body", { rows: 3 }),
    objList(
      "checks",
      "homeFeatureCheck",
      [
        str("text", { required: true }),
        str("status", { list: SHIP_STATUSES, description: "Leave empty for a shipped part." }),
      ],
      { preview: { select: { title: "text", subtitle: "status" } } },
    ),
    typed("link", "linkRef"),
    typed("shot", "productShot", { required: true }),
    bool("flip", { description: "The screen on the reading-start side." }),
  ],
  { description: "Home: a check list (lines may carry a status chip) beside one screen." },
);

export const homeDataBand = defineSection(
  "homeDataBand",
  "Where your data lives (home)",
  [
    text("line", { required: true, rows: 2, description: "The sentence, set large." }),
    obj("keys", [str("stored", { required: true }), str("ai", { required: true })], {
      required: true,
    }),
    typed("link", "linkRef"),
    typed("shot", "productShot", { required: true, description: "The map." }),
  ],
  { description: "Home: where personal data is stored and where AI processing happens." },
);

/**
 * The one player card (`PlayerCardData`, PAGE-TYPES 15): the athlete, the coach's values and the
 * words; the layout, stat names, overall and tier come from the sport registry.
 */
export function playerCardFields() {
  return [
    str("key", { required: true, description: 'Stable id, e.g. "zayd".' }),
    str("sport", { required: true, description: "Sport registry key (football, swimming…)." }),
    str("name", { required: true, description: "First name only." }),
    str("photo", {
      description: 'The consented cut-out photo in /cast ("photo-zayd"). Empty: the character.',
    }),
    str("character", { description: 'The athlete\'s own drawn character in /cast ("char-zayd").' }),
    str("sub", { required: true, description: '"against U10 · midfield", "50 m freestyle".' }),
    str("tag", { required: true, description: 'The name plate\'s short tag: "MID".' }),
    str("figure", {
      description: "The big figure where the registry has none (a belt card's kyu).",
    }),
    num("level", { integer: true, description: "A level card's level." }),
    str("belt", {
      description: "A belt card's belt, one of the sport's belt options (\"Orange\").",
    }),
    objList(
      "values",
      "playerCardValue",
      [str("key", { required: true }), num("value"), str("text")],
      {
        required: true,
        description:
          "The coach's values, keyed like the sport's card config; text for a word (Pass).",
        preview: { select: { title: "key", subtitle: "value" } },
      },
    ),
    objList(
      "line",
      "playerCardLineValue",
      [str("key", { required: true }), num("value"), str("text")],
      {
        description: "A stat line under the ratings (basketball).",
        preview: { select: { title: "key", subtitle: "value" } },
      },
    ),
    str("group", { required: true, description: '"U10 Boys · 2026/27".' }),
    str("academy", { required: true }),
    obj(
      "back",
      [
        objList(
          "bests",
          "playerCardBest",
          [str("label", { required: true }), str("value", { required: true })],
          {
            required: true,
            preview: { select: { title: "label", subtitle: "value" } },
          },
        ),
        text("next", { required: true, rows: 2 }),
        str("by", { required: true, description: '"Omar Haddad · 3 Nov 2026".' }),
        num("done", { required: true, integer: true }),
        num("of", { required: true, integer: true }),
      ],
      { required: true, description: "The back: what the family reads." },
    ),
  ];
}

/** The words every player card shares (`PlayerCardLabels`). */
export function playerCardLabelFields() {
  return [
    str("turn", { required: true, description: '"Turn {name}\'s card over".' }),
    str("bestTimes", { required: true }),
    str("level", { required: true, description: '"Level {level}".' }),
    str("belt", { required: true, description: '"{belt} belt".' }),
    str("bests", { required: true }),
    str("next", { required: true }),
    str("sessions", { required: true, description: '"Sessions this season · {done} of {of}".' }),
    str("approved", { required: true, description: '"Approved by {by}".' }),
    text("srRating", { required: true, rows: 2 }),
    text("srPlain", { required: true, rows: 2 }),
    text("srBack", { required: true, rows: 2 }),
  ];
}

/**
 * One child's player card (`HoloCardData`): the child, the coach's values and the words on the
 * back. Used by the athlete's scene of `personaHero`.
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

export const homeCta = defineSection(
  "homeCta",
  "Closing band (home)",
  [
    text("body", { required: true }),
    typed("primary", "ctaLink", { required: true }),
    typed("secondary", "ctaLink"),
    text("fine"),
  ],
  {
    requireTitle: true,
    description:
      "Home: the closing band, the same fields as the call to action; the speed bars sweep behind the headline.",
  },
);

export const homeAiSidekick = defineSection("homeAiSidekick", "Academorix AI sidekick (home)", [], {
  description:
    "Home: Academorix AI played for the owner, a coach, a family and Vision, with the trust strip. Its words and scripts are code (ai-sidekick-*.ts, English and Arabic); this places the band.",
});

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  homeCta,
  homeHero,
  homeFacts,
  homePlatform,
  homeDay,
  homeThread,
  homeSportCards,
  homeLanguages,
  homeWebsites,
  homeSafety,
  homeFeature,
  homeDataBand,
  homePricing,
  homeAiSidekick,
  homeApps,
  personaCards,
  homeCapabilities,
];
