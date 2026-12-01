/**
 * New section types of the "integrations" area (`/integrations` and `/integrations/<slug>`) —
 * mirrors `apps/academorix/landing/src/constants/marketing/content/schema/land/integrations.constant.ts` field for field.
 *
 * Which providers exist, their category, status and logo come from the product's catalogue in
 * code (`apps/academorix/landing/src/components/land/sections/integrations/catalogue.ts`): sections name providers
 * by slug and editors change only the words. Price lines and the API allowance are written from
 * the price book when the seed is built: edit them there, not here.
 */
import {
  bool,
  defineSection,
  iconField,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  PRICE_TOKEN_NOTE,
} from "../../helpers.constant";

const CATEGORIES = [
  { title: "Payments", value: "payments" },
  { title: "Messaging", value: "messaging" },
  { title: "Accounting", value: "accounting" },
  { title: "Calendar", value: "calendar" },
  { title: "Wearables", value: "wearables" },
  { title: "Ads and social", value: "ads" },
  { title: "Sign-in", value: "signin" },
  { title: "Support desks", value: "support" },
  { title: "Automation and developers", value: "automation" },
];

const TONES = [
  { title: "Done", value: "ok" },
  { title: "Needs attention", value: "warn" },
];

const GALLERY_TONES = [
  { title: "Done", value: "ok" },
  { title: "Waiting", value: "wait" },
  { title: "Needs attention", value: "warn" },
];

const PROVIDER = "A provider's slug from the integrations catalogue in code (e.g. quickbooks).";
const link = (name: string, required = false) => typed(name, "linkRef", { required });

export const integrationsWords = defineSection(
  "integrationsWords",
  "Integrations: shared words",
  [
    objList(
      "categories",
      "integrationCategory",
      [
        str("key", { list: CATEGORIES, required: true }),
        str("name", { required: true }),
        text("lede", { required: true, rows: 2 }),
      ],
      { required: true },
    ),
    objList(
      "entries",
      "integrationEntryWords",
      [
        str("slug", { required: true, description: PROVIDER }),
        text("blurb", { required: true, rows: 2 }),
        str("price", { required: true, description: "Written from the price book." }),
      ],
      { required: true },
    ),
    str("live", { required: true }),
    str("coming", { required: true }),
    str("by", { required: true }),
    str("cardLabel", { required: true, description: "{name}, {status}" }),
  ],
  { description: "Draws nothing: the other sections of the page read these words." },
);

export const integrationsHero = defineSection(
  "integrationsHero",
  "Integrations: directory hero",
  [
    str("summary", { required: true, description: "{count} is the number of providers." }),
    text("body", { required: true }),
    link("primary", true),
    link("secondary"),
    str("hubLabel", { required: true }),
    objList(
      "groups",
      "integrationHubGroup",
      [
        str("label", { required: true }),
        strList("providers", { required: true, description: PROVIDER }),
      ],
      { required: true, description: "The hub's groups, in the phone list's order." },
    ),
    str("liveKey", { required: true, description: "{count} is read from the catalogue." }),
    str("comingKey", { required: true, description: "{count} is read from the catalogue." }),
    str("worksWith", { required: true }),
    str("pointsLabel", { required: true }),
    objList(
      "points",
      "integrationPoint",
      [
        str("title", { required: true }),
        text("body", { required: true }),
        iconField("icon", { required: true }),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true },
);

export const integrationsDirectory = defineSection(
  "integrationsDirectory",
  "Integrations: directory",
  [
    str("filterLabel", { required: true }),
    str("viewTitle", { required: true }),
    str("searchLabel", { required: true }),
    str("allCategories", { required: true }),
    str("categoryLabel", { required: true }),
    str("categoryTrigger", {
      required: true,
      description:
        '"Show categories": the name and tooltip of the icon-only button that opens the category list.',
    }),
    str("statusLabel", { required: true }),
    str("allStatus", { required: true, description: "{count}" }),
    str("liveStatus", { required: true, description: "{count}" }),
    str("comingStatus", { required: true, description: "{count}" }),
    str("categoriesLabel", { required: true }),
    str("note", { required: true }),
    obj(
      "help",
      [str("title", { required: true }), text("body", { required: true }), link("link", true)],
      {
        required: true,
      },
    ),
    obj(
      "empty",
      [
        str("title", { required: true }),
        text("body", { required: true }),
        str("reset", { required: true }),
      ],
      { required: true },
    ),
    str("resultCount", { required: true, description: "{count}" }),
  ],
);

export const integrationsControls = defineSection(
  "integrationsControls",
  "Integrations: the same controls",
  [
    strList("checks", { required: true, title: "Points" }),
    typed("shot", "productShot", { required: true }),
  ],
  { requireTitle: true },
);

export const integrationsReach = defineSection(
  "integrationsReach",
  "Integrations: not in the list",
  [
    objList(
      "items",
      "integrationReachItem",
      [
        str("title", { required: true }),
        text("body", { required: true }),
        iconField("icon", { required: true }),
        str("statusOf", { description: `Show this provider's status chip. ${PROVIDER}` }),
        link("link"),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true },
);

const nextCard = (name: string) =>
  obj(
    name,
    [
      str("title", { required: true }),
      text("body", { required: true }),
      str("href", { required: true }),
    ],
    {
      required: true,
    },
  );

export const integrationsNext = defineSection(
  "integrationsNext",
  "Integrations: previous and next",
  [
    link("link", true),
    str("previousLabel", { required: true }),
    str("nextLabel", { required: true }),
    nextCard("prev"),
    nextCard("next"),
  ],
  { requireTitle: true },
);

export const integrationsClose = defineSection(
  "integrationsClose",
  "Integrations: closing band",
  [
    text("body", { required: true }),
    link("primary", true),
    link("secondary"),
    str("fine"),
    bool("quiet", {
      description: "Every action is the outline button (the page's lime action is in its hero).",
    }),
  ],
  { requireTitle: true },
);

export const integrationHero = defineSection(
  "integrationHero",
  "Integration page: header",
  [
    str("provider", { required: true, description: PROVIDER }),
    link("back", true),
    str("kicker", { required: true }),
    text("body", { required: true }),
    strList("chips", { required: true }),
    link("primary", true),
    link("secondary"),
    obj(
      "scene",
      [
        str("badge", { required: true }),
        typed("shot", "productShot", { required: true }),
        obj("record", [
          str("title", { required: true }),
          str("number", { required: true }),
          objList("lines", "integrationRecordLine", [
            str("label", { required: true }),
            str("amount", { required: true }),
          ]),
          str("totalLabel", { required: true }),
          str("total", { required: true }),
          str("posted", { required: true }),
          str("postedWhere", { required: true }),
          str("label", { required: true }),
        ]),
        obj("log", [
          str("title", { required: true }),
          str("label", { required: true }),
          objList("rows", "integrationLogRow", [
            str("record", { required: true }),
            str("what", { required: true }),
            str("result", { required: true }),
            str("tone", { required: true, list: TONES }),
          ]),
        ]),
      ],
      { collapsed: true },
    ),
    obj(
      "preview",
      [
        str("label", { required: true, description: "{name} is the provider's name." }),
        str("crumb", { required: true }),
        str("state", { required: true }),
        objList("cards", "integrationPreviewCard", [
          str("title", { required: true }),
          strList("items", { required: true }),
        ]),
        obj("foot", [
          str("title", { required: true }),
          objList("rows", "integrationPreviewRow", [
            str("label", { required: true }),
            text("value", { required: true }),
          ]),
        ]),
        str("note"),
      ],
      { collapsed: true },
    ),
    obj(
      "gallery",
      [
        str("label", { required: true }),
        objList("items", "integrationGalleryCard", [
          str("label", { required: true }),
          text("caption", { required: true }),
          str("head", { required: true }),
          str("sub"),
          obj("chip", [
            str("label", { required: true }),
            str("tone", { required: true, list: GALLERY_TONES }),
          ]),
          str("amount"),
          objList("rows", "integrationGalleryRow", [
            str("label", { required: true }),
            str("value", { required: true }),
          ]),
          str("note"),
          strList("buttons"),
        ]),
      ],
      { collapsed: true },
    ),
  ],
  { requireTitle: true },
);

export const integrationBody = defineSection(
  "integrationBody",
  "Integration page: body",
  [
    str("provider", { description: PROVIDER }),
    objList(
      "paragraphs",
      "integrationParagraph",
      [text("text", { required: true }), bool("muted")],
      { required: true },
    ),
    obj("does", [str("title", { required: true }), strList("items", { required: true })]),
    obj("sync", [
      str("title", { required: true }),
      str("label", { required: true }),
      strList("columns", { required: true, min: 3, max: 3 }),
      objList("rows", "integrationSyncRow", [
        str("from", { required: true }),
        str("to", { required: true }),
        str("when", { required: true }),
      ]),
    ]),
    obj("never", [str("title", { required: true }), strList("items", { required: true })]),
    typed("shot", "productShot"),
    obj("steps", [
      str("title", { required: true }),
      objList("items", "integrationStep", [
        str("title", { required: true }),
        text("body", { required: true }),
      ]),
    ]),
    obj("pricing", [
      str("title", { required: true }),
      text("lede", { required: true }),
      objList("plans", "integrationPricingPlan", [
        str("label", { required: true }),
        str("value", { required: true }),
        str("body", { required: true }),
      ]),
      text("note"),
    ]),
    obj("faq", [
      str("title", { required: true }),
      objList("items", "integrationQuestion", [
        str("q", { required: true }),
        text("a", { description: PRICE_TOKEN_NOTE, required: true }),
      ]),
    ]),
    obj(
      "side",
      [
        str("label", { required: true }),
        str("price"),
        link("link"),
        objList("facts", "integrationFact", [
          str("label", { required: true }),
          str("value", { required: true }),
        ]),
        link("primary", true),
        link("secondary"),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true },
);

export const integrationAlike = defineSection(
  "integrationAlike",
  "Integration page: you may also like",
  [link("link", true), strList("providers", { required: true, description: PROVIDER })],
  { requireTitle: true },
);

const HUB_APPS = [
  { title: "Payments", value: "payments" },
  { title: "Text messages", value: "text-messages" },
  { title: "Email delivery", value: "email-delivery" },
  { title: "WhatsApp", value: "whatsapp" },
  { title: "Accounting", value: "accounting" },
  { title: "Calendar", value: "calendar" },
  { title: "Wearables", value: "wearables" },
  { title: "Ads connector", value: "ads-connector" },
  { title: "Sign-in", value: "sign-in" },
  { title: "Support desk", value: "support-desk" },
  { title: "Automation", value: "automation" },
  { title: "Developer API", value: "developer-api" },
];

const STORE_CLOSED =
  "Shown instead of the store's link where the store does not serve (How Apps works).";

export const integrationsHub = defineSection(
  "integrationsHub",
  "Integrations: hub hero",
  [
    str("summary", { required: true, description: "{count} is the number of connections." }),
    text("body", { required: true }),
    link("demo", true),
    str("store", {
      required: true,
      description: "Opens the Apps store; drawn only where the store serves.",
    }),
    typed("storeClosed", "linkRef", { required: true, description: STORE_CLOSED }),
    str("liveKey", { required: true, description: "{count} is read from the catalogue." }),
    str("comingKey", { required: true, description: "{count} is read from the catalogue." }),
    str("worksWith", { required: true }),
    str("pause", { required: true, description: "The motion's button while it moves." }),
    str("play", { required: true, description: "The motion's button once paused." }),
  ],
  {
    requireTitle: true,
    description:
      "Every connection, its status, mark and place come from the catalogue in code; only the words are here.",
  },
);

export const integrationsApps = defineSection(
  "integrationsApps",
  "Integrations: every connection, by what it does",
  [
    str("store", {
      required: true,
      description: "Opens the Apps store; drawn only where the store serves.",
    }),
    typed("storeClosed", "linkRef", { required: true, description: STORE_CLOSED }),
    str("inApp", { required: true, description: "{app} is the app the connection lives in." }),
    objList(
      "apps",
      "integrationsHubApp",
      [str("key", { list: HUB_APPS, required: true }), str("name", { required: true })],
      {
        required: true,
        description: "Which connection lives in which app is code; only each app's name is here.",
      },
    ),
  ],
  { requireTitle: true },
);

export const integrationsRequest = defineSection(
  "integrationsRequest",
  "Integrations: request an app",
  [],
  {
    description:
      "The Apps store's lime request slab, with the store's own words; left out where the store does not serve.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  integrationsWords,
  integrationsHero,
  integrationsDirectory,
  integrationsControls,
  integrationsReach,
  integrationsNext,
  integrationsClose,
  integrationsHub,
  integrationsApps,
  integrationsRequest,
  integrationHero,
  integrationBody,
  integrationAlike,
];
