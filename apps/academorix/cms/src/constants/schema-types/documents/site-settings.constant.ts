/**
 * `siteSettings` — site-wide copy, one document per language (`siteSettings-en`,
 * `siteSettings-ar`). Mirrors `SiteSettingsDoc` in
 * `apps/academorix/landing/src/constants/marketing/content/schema/site.constant.ts` field for field; the seed fails on any field
 * the TS model has and this schema lacks.
 *
 * Strings may carry `{tokens}` (e.g. `From {price} / month`) that the landing fills in; the
 * field description names them. Keep every token when editing or translating.
 */
import CogIcon from "@sanity/icons/Cog";
import { defineField, defineType, type FieldDefinition } from "sanity";

import { bool, obj, objList, str, strList, text, typed } from "../helpers.constant";

/** A group of required single-line strings. `tokens` documents the `{tokens}` a field carries. */
function strings(
  names: readonly string[],
  tokens: Record<string, string> = {},
  long: readonly string[] = [],
): FieldDefinition[] {
  return names.map((n) => {
    const description = tokens[n] ? `Tokens: ${tokens[n]}` : undefined;
    return long.includes(n)
      ? text(n, { required: true, description, rows: 2 })
      : str(n, { required: true, description });
  });
}

function group(name: string, title: string, fields: FieldDefinition[], collapsed = true) {
  return obj(name, fields, { title, required: true, collapsed });
}

/** `{ id, label }` options — the id is what the code or the form endpoint expects. */
function options(name: string, title: string, description: string) {
  return objList(
    name,
    "labeledOption",
    [
      str("id", { required: true, description: "Fixed value — do not translate." }),
      str("label", { required: true }),
    ],
    { title, description, required: true, preview: { select: { title: "label", subtitle: "id" } } },
  );
}

const SOCIAL_PLATFORMS = [
  { title: "Instagram", value: "instagram" },
  { title: "LinkedIn", value: "linkedin" },
  { title: "X", value: "x" },
  { title: "YouTube", value: "youtube" },
  { title: "TikTok", value: "tiktok" },
  { title: "Facebook", value: "facebook" },
  { title: "WhatsApp", value: "whatsapp" },
];

const GROUPS = [
  { name: "general", title: "General", default: true },
  { name: "chrome", title: "Header & footer" },
  { name: "notices", title: "Notices, consent & 404" },
  { name: "forms", title: "Forms" },
  { name: "labels", title: "Component labels" },
  { name: "land", title: "2026-11 design" },
];

const openInApp = (name: string, title: string) =>
  obj(
    name,
    [
      ...strings(["eyebrow", "title"]),
      text("body", { required: true, rows: 2 }),
      ...strings(["open", "opening", "stillHere", "missing"], {}, ["stillHere"]),
    ],
    { title, required: true },
  );

const role = (name: string) => group(name, name, strings(["label", "plural", "where"]), false);

export const siteSettings = defineType({
  name: "siteSettings",
  title: "Site settings",
  type: "document",
  icon: CogIcon,
  groups: GROUPS,
  fields: [
    defineField({ name: "language", type: "string", readOnly: true, hidden: true }),
    str("siteName", { required: true, group: "general" }),
    text("description", {
      required: true,
      description: "Default meta description.",
      group: "general",
    }),
    defineField({
      name: "ogImage",
      type: "accessibleImage",
      title: "Default share image",
      group: "general",
    }),
    obj(
      "seoDefaults",
      strings(["title", "organizationDescription", "softwareDescription"], {}, [
        "softwareDescription",
      ]),
      { title: "SEO defaults", required: true, group: "general" },
    ),
    obj(
      "contact",
      [
        str("email", { required: true }),
        str("phone", { description: "International format, e.g. +971 4 000 0000." }),
        text("address", { rows: 3 }),
      ],
      { title: "Contact details", required: true, group: "general" },
    ),
    obj(
      "legalEntity",
      [
        // ACA-2173: not used. The legal name comes from the company facts in code, never from
        // here; a value an older dataset still holds is ignored (hidden so nobody edits it).
        str("legalName", {
          hidden: true,
          readOnly: true,
          description:
            "Not used: the legal name comes from the company facts in code, whatever this holds.",
        }),
        str("addressLocality", {
          description:
            "City of the seat, as the trade licence states it. Leave empty until the licence is issued: the site then states the country only.",
        }),
        str("addressCountry", {
          required: true,
          description: 'ISO 3166-1 alpha-2 code of the seat\'s country, e.g. "AE".',
        }),
      ],
      {
        title: "Legal entity",
        description:
          "The seat of the company behind the brand (country, and city once the licence is issued). The legal NAME is not set here: it comes from the company facts in code.",
        group: "general",
      },
    ),
    objList(
      "social",
      "socialLink",
      [
        str("platform", { required: true, list: SOCIAL_PLATFORMS }),
        defineField({
          name: "url",
          type: "url",
          validation: (r) => r.required().uri({ scheme: ["https"] }),
        }),
        str("label", {
          required: true,
          description: 'Accessible name, e.g. "Academorix on Instagram".',
        }),
      ],
      {
        title: "Social links",
        group: "general",
        preview: { select: { title: "label", subtitle: "url" } },
      },
    ),

    obj(
      "footer",
      [
        ...strings(["tagline", "motto", "copyright"], { copyright: "{year}" }, ["tagline"]),
        text("legalNotice", {
          rows: 2,
          description:
            "Optional. The company line comes from the company facts in code (ACA-2547); a value here is only the /llms.txt and /about/facts company line.",
        }),
      ],
      {
        title: "Footer",
        required: true,
        group: "chrome",
      },
    ),
    obj(
      "chrome",
      strings([
        "skipToContent",
        "homeLabel",
        "mainNavLabel",
        "mobileNavLabel",
        "footerNavLabel",
        "menuLabel",
        "openMenu",
        "closeMenu",
        "themeToLight",
        "themeToDark",
        "themeToggle",
        "menuFooterLine",
        "explorePlatform",
        "newBadge",
      ]),
      {
        title: "Chrome labels",
        description: "Skip link, menus, language and theme switches (mostly screen-reader text).",
        required: true,
        group: "chrome",
      },
    ),
    obj(
      "preferences",
      [
        ...strings(
          [
            "languageLabel",
            "languageCurrent",
            "languageSearch",
            "languageNoMatches",
            "languageSuggested",
            "languageAll",
            "languageSelected",
            "currencyLabel",
            "pricesIn",
            "changeCurrency",
          ],
          { pricesIn: "{currency}", languageCurrent: "{language}" },
        ),
        options(
          "currencies",
          "Currencies",
          "One row per currency the footer picker offers. The id is the ISO 4217 code the pricing tables carry (USD, SAR, AED); a code without prices is not shown.",
        ),
      ],
      {
        title: "Language & currency pickers",
        description:
          'The footer pickers and the pricing page hint ("Prices in AED · change currency in the footer"). Language rows show each language\'s own name, which is not edited here.',
        required: true,
        group: "chrome",
      },
    ),

    obj("notices", strings(["pendingTitle", "pendingBody", "legalDraftTitle", "legalDraftBody"]), {
      title: "Translation notices",
      required: true,
      group: "notices",
    }),
    obj(
      "consent",
      [
        ...strings(
          [
            "regionLabel",
            "title",
            "body",
            "policyLabel",
            "manageLabel",
            "preferencesTitle",
            "preferencesBody",
            "necessary",
            "necessaryDescription",
            "alwaysOn",
            "analytics",
            "analyticsDescription",
            "replay",
            "replayDescription",
          ],
          {},
          ["body", "necessaryDescription", "analyticsDescription", "replayDescription"],
        ),
        str("advertising", {
          description: "Optional. Shown only where an ad pixel (Meta, Google Ads) is configured.",
        }),
        text("advertisingDescription", {
          rows: 2,
          description: "Optional. Shown only where an ad pixel (Meta, Google Ads) is configured.",
        }),
        ...strings(["save", "acceptAll", "rejectAll", "choose", "back", "close"]),
      ],
      {
        title: "Consent banner",
        description:
          'The privacy card, its preferences view and the footer "Privacy choices" link (manageLabel). Keep "Necessary only" as prominent as "Accept all". The landing never records replay, so the replay strings show only where replay is offered.',
        required: true,
        group: "notices",
      },
    ),
    obj(
      "notFound",
      [
        str("eyebrow", { required: true }),
        str("title", { required: true }),
        str("titleMark", { description: "A substring of the title painted in the mark colour." }),
        text("body", { required: true }),
        typed("primary", "linkRef", { required: true }),
        typed("secondary", "linkRef"),
      ],
      { title: "404 page", required: true, group: "notices" },
    ),

    obj(
      "states",
      [
        group(
          "notFound",
          "404 page",
          [
            ...strings(
              [
                "eyebrow",
                "title",
                "titleMark",
                "body",
                "home",
                "tellBefore",
                "tellLink",
                "tellAfter",
                "tellHref",
              ],
              { titleMark: "A substring of the title, painted on the lime marker." },
              ["body"],
            ),
          ],
          false,
        ),
        group(
          "serverError",
          "500 page and error boundary",
          strings(
            [
              "eyebrow",
              "title",
              "titleMark",
              "body",
              "home",
              "reference",
              "writeBefore",
              "writeLink",
              "writeAfter",
              "writeHref",
              "retry",
            ],
            { titleMark: "A substring of the title, painted on the lime marker." },
            ["body"],
          ),
        ),
        group(
          "search",
          "Search field of the error pages",
          strings(["label", "placeholder", "submit", "href", "key"], {
            href: "Where the search goes: a site path.",
            key: "The one key that focuses the field; printed in it.",
          }),
        ),
        group(
          "couldNotLoad",
          "A section could not load",
          strings(
            ["eyebrow", "title", "titleMark", "cardTitle", "cardBody", "retry", "home"],
            { titleMark: "A substring of the title, painted on the lime marker." },
            ["cardBody"],
          ),
        ),
        group(
          "draftTranslation",
          "Draft translation (a visitor's view)",
          strings(
            [
              "title",
              "titleMark",
              "body",
              "readEnglish",
              "home",
              "englishStatus",
              "translationStatus",
              "homeHref",
            ],
            { titleMark: "A substring of the title, painted on the lime marker." },
            ["body"],
          ),
        ),
        group(
          "preview",
          "Preview bar (an editor's view)",
          strings(["region", "chip", "who", "whoUnknown", "role", "leave"], {
            who: "{name} and {role}, filled when the editor is known.",
          }),
        ),
        group(
          "consent",
          "Cookie banner, preferences and confirmation",
          strings(
            [
              "region",
              "title",
              "body",
              "bodyNoAds",
              "readThe",
              "policyLink",
              "essentialOn",
              "analyticsOn",
              "analyticsOff",
              "advertisingOn",
              "advertisingOff",
              "onlyNeeded",
              "allowAll",
              "choose",
              "save",
              "sheetTitle",
              "sheetBody",
              "close",
              "essential",
              "essentialBody",
              "alwaysOn",
              "analytics",
              "analyticsBody",
              "advertising",
              "advertisingBody",
              "on",
              "off",
              "savedTitle",
              "savedBody",
              "savedClose",
            ],
            {},
            ["body", "bodyNoAds", "sheetBody", "essentialBody", "analyticsBody", "advertisingBody"],
          ),
        ),
      ],
      {
        title: "States (errors, cookies, preview)",
        description:
          'The 404 and 500 pages, the "could not load" card, the cookie banner with its preferences, the preview bar and the draft-translation page (boards LandErrorPages, LandConsent, LandPreviewBanner). "Only what is needed" stays as easy to press as "Allow all".',
        group: "notices",
      },
    ),

    obj(
      "forms",
      [
        group("common", "Shared", [
          ...strings(
            [
              "allRequired",
              "requiredUnlessOptional",
              "chooseOne",
              "chooseAll",
              "attentionOne",
              "attentionMany",
              "honeypot",
              "sendAnother",
              "startAgain",
              "name",
              "fullName",
              "namePlaceholder",
              "email",
              "emailPlaceholder",
              "country",
              "countryPlaceholder",
            ],
            { attentionMany: "{count}" },
          ),
          options("countries", "Countries", "Ids are the values the form endpoint accepts."),
          group("errors", "Errors", strings(["name", "fullName", "email", "country"])),
          group(
            "server",
            "Server answers",
            strings(["rateLimited", "unavailable", "deliveryFailed", "invalid", "offline"]),
          ),
        ]),
        group("demo", "Book a demo", [
          ...strings(["phone", "phonePlaceholder", "academy", "academyPlaceholder", "role"]),
          options("roles", "Roles", "Ids: owner, admin, coach, other."),
          str("size", { required: true }),
          options("sizes", "Sizes", "Ids: lt50, 50-150, 150-750, gt750."),
          ...strings(
            [
              "sports",
              "otherSport",
              "message",
              "messagePlaceholder",
              "messageHint",
              "consent",
              "submit",
              "planNotice",
              "successTitle",
              "successBody",
            ],
            { planNotice: "{plan}", successTitle: "{name}", successBody: "{email}, {academy}" },
            ["successBody"],
          ),
          typed("successLink", "linkRef", { required: true }),
          group(
            "errors",
            "Errors",
            strings(["phone", "academy", "role", "size", "sports", "consent"]),
          ),
        ]),
        group("beta", "Mobile beta", [
          str("role", { required: true }),
          options("roles", "Roles", "Any ids; the form sends the chosen one."),
          str("platforms", { required: true }),
          options(
            "platformOptions",
            "Platforms",
            "Ids: ios, android, mac, windows (the endpoint accepts only these). Mac and Windows are hidden once their installer is public.",
          ),
          ...strings(["consent", "submit", "successTitle", "successBody"], {
            successTitle: "{name}",
            successBody: "{email}, {picked}",
          }),
          group("errors", "Errors", strings(["role", "platforms", "consent"])),
        ]),
        group("dpa", "DPA request", [
          ...strings(
            [
              "formLabel",
              "organisation",
              "organisationPlaceholder",
              "consent",
              "submit",
              "successTitle",
              "successBody",
            ],
            { successBody: "{organisation}, {email}" },
          ),
          group("errors", "Errors", strings(["organisation", "consent"])),
        ]),
      ],
      { title: "Forms", required: true, group: "forms" },
    ),

    obj(
      "labels",
      [
        group(
          "common",
          "Common",
          strings(
            [
              "example",
              "demoData",
              "estimate",
              "later",
              "planned",
              "live",
              "toBePublished",
              "explore",
              "atAGlance",
              "capability",
              "appScreen",
              "appScreens",
              "appScreenPrefix",
              "guardrails",
              "consoleView",
              "appView",
              "exampleInsight",
              "basedOn",
              "yes",
              "partly",
              "no",
            ],
            { appScreenPrefix: "{screen}", consoleView: "{label}", appView: "{label}" },
          ),
        ),
        group(
          "store",
          "App-store buttons",
          strings([
            "appStoreLine",
            "appStore",
            "appStoreLabel",
            "playLine",
            "googlePlay",
            "playLabel",
            "appStoreBetaLabel",
            "playBetaLabel",
          ]),
        ),
        group(
          "pricing",
          "Pricing",
          strings(
            [
              "perMonth",
              "fromPerMonth",
              "pricedWithYou",
              "letsTalk",
              "pricedWithAcademy",
              "billedMonthly",
              "billedAnnually",
              "includedIn",
              "planCta",
              "showing",
              "monthly",
              "annual",
              "billingPeriod",
              "currency",
              "saveOneMonth",
              "saveMonths",
              "yourMonthlyPrice",
              "estimateSr",
              "perMonthBilledMonthly",
              "perMonthBilledYearly",
              "inputs",
              "athletesBranches",
              "branchOne",
              "branchMany",
              "planLine",
              "athletesIncluded",
              "extraAthletes",
              "estimatedTotal",
              "perAthlete",
              "perAthleteValue",
              "planComparison",
              "comparisonCaption",
              "feature",
              "notPricedYet",
              "included",
              "notIncluded",
              "custom",
              "annualContract",
              "athletesCount",
              "unlimitedAthletes",
              "unlimitedBranches",
              "staffOne",
              "staffMany",
              "unlimitedStaff",
              "extraAthlete",
              "noOverage",
              "overageIncluded",
              "paymentFee",
              "customPaymentFee",
              "storage",
              "customStorage",
              "rowAthletes",
              "rowBranches",
              "rowStaff",
              "rowOverage",
              "rowPaymentFee",
              "rowStorage",
              "storageCell",
              "unlimited",
              "upgradeInstead",
            ],
            {
              fromPerMonth: "{price}",
              billedAnnually: "{year}, {saving}",
              includedIn: "{plan}",
              planCta: "{plan}",
              showing: "{billing}, {region}",
              saveMonths: "{count}",
              athletesBranches: "{athletes}, {branches}",
              branchMany: "{count}",
              planLine: "{plan}",
              athletesIncluded: "{count}",
              extraAthletes: "{count}, {price}",
              athletesCount: "{count}",
              staffMany: "{count}",
              extraAthlete: "{price}",
              paymentFee: "{fee}",
              storage: "{size}",
              storageCell: "{size}",
              perAthleteValue: "{price}",
              comparisonCaption: "{title}",
            },
          ),
        ),
        group("sportsGrid", "Sport grid", [
          ...strings(
            [
              "yourSport",
              "fixture",
              "where",
              "group",
              "progress",
              "ratingCard",
              "timeTrials",
              "beltGrading",
              "fallbackNote",
              "trackedAttributes",
            ],
            { trackedAttributes: "{count}, {score}" },
            ["fallbackNote"],
          ),
          group(
            "programmes",
            "Programmes",
            strings(["team", "aquatic", "individual", "combat", "community"]),
            false,
          ),
        ]),
        group("switcher", "Sport switcher", [
          ...strings(
            [
              "chooseSport",
              "plannedCard",
              "plannedPreview",
              "inRegistry",
              "howRuns",
              "sentence",
              "genericSentence",
            ],
            {
              howRuns: "{sport}",
              sentence: "{event}, {venue}, {squad}, {score}, {sport}",
              genericSentence: "{event}, {venue}, {squad}, {score}",
            },
            ["sentence", "genericSentence"],
          ),
          group(
            "cardKinds",
            "Card kinds",
            strings(["rating", "lane", "ladder", "statLine", "belt", "level", "pbBoard"]),
            false,
          ),
        ]),
        group(
          "charts",
          "Home charts",
          strings(
            [
              "attendanceTitle",
              "attendanceSubtitle",
              "heatmapLabel",
              "lower",
              "higher",
              "noSessions",
              "revenueTitle",
              "revenueSubtitle",
              "revenueLabel",
              "collected",
              "overdue",
              "collectedLegend",
              "overdueLegend",
              "thousands",
              "cellTitle",
              "cellEmpty",
            ],
            {
              heatmapLabel: "{avg}",
              thousands: "{value}",
              cellTitle: "{day}, {week}, {value}",
              cellEmpty: "{day}",
            },
            ["heatmapLabel", "revenueLabel"],
          ),
        ),
        group("timeline", "Day timeline", strings(["play", "pause"])),
        group("sports", "Sport pages", [
          group("roles", "Roles", [role("owner"), role("coach"), role("parent"), role("athlete")]),
          str("forRole", { required: true, description: "Tokens: {plural}" }),
          group(
            "terms",
            "Generic terms",
            strings(["event", "events", "training", "venue", "score", "mvp", "squad", "position"]),
          ),
          ...strings(
            [
              "genericTerm",
              "universalProfile",
              "termCaption",
              "exampleCaption",
              "howAssessed",
              "attributeVersion",
              "rated",
              "timeIn",
              "seconds",
              "units",
              "lowerIsBetter",
              "oneOf",
              "aList",
              "number",
              "numberUnit",
              "yesNo",
              "universalCard",
              "plannedSuffix",
              "plannedCard",
              "sharingNote",
            ],
            {
              termCaption: "{sport}",
              attributeVersion: "{version}",
              rated: "{min}, {max}",
              timeIn: "{unit}",
              oneOf: "{options}",
              numberUnit: "{unit}",
            },
            ["exampleCaption", "sharingNote"],
          ),
        ]),
        group(
          "safety",
          "Safety page",
          strings(
            [
              "trackerIllustration",
              "stepAt",
              "pickupIllustration",
              "collected",
              "residencyDiagram",
              "customersRegion",
              "noPersonalData",
              "livePickup",
              "pickedUpBy",
              "opaqueIds",
              "productAnalytics",
              "subProcessors",
              "securityContact",
            ],
            {
              pickedUpBy: "{by}, {time}",
              trackerIllustration: "{child}, {steps}, {toast}",
              stepAt: "{label}, {time}",
              pickupIllustration: "{child}, {stages}, {by}, {time}, {method}",
              collected: "{child}",
              residencyDiagram: "{stores}",
            },
            ["trackerIllustration", "pickupIllustration", "residencyDiagram"],
          ),
        ),
        group("nav", "Menus", [
          group(
            "personas",
            "Persona previews",
            strings(["owner", "coach", "parent", "athlete"]),
            false,
          ),
          ...strings(["liveCard", "plannedCard", "learnMore"]),
        ]),
        group("library", "Resource library", [
          ...strings(
            [
              "backTo",
              "publishedOn",
              "updatedOn",
              "readingTime",
              "byAuthor",
              "read",
              "download",
              "noFileYet",
              "format",
              "upcoming",
              "recorded",
              "dateTbc",
              "register",
              "watch",
            ],
            {
              backTo: "{hub}",
              publishedOn: "{date}",
              updatedOn: "{date}",
              readingTime: "{minutes}",
              byAuthor: "{author}",
            },
            ["noFileYet"],
          ),
          group("kinds", "Post kinds", strings(["blog", "guide"]), false),
          typed("notify", "linkRef", {
            required: true,
            description: "Shown on a webinar that has no registration link yet.",
          }),
          ...strings(["duration", "hosts"], { duration: "{minutes}" }),
          group("changeTypes", "Changelog types", strings(["new", "improved", "fixed"]), false),
          ...strings(["version"], { version: "{version}" }),
          group(
            "helpCategories",
            "Help categories",
            strings(["gettingStarted", "staff", "payments", "guardianApp", "safety"]),
            false,
          ),
          ...strings(["illustrative", "results", "moreIn", "opensInNewTab"], { moreIn: "{hub}" }),
        ]),
        obj(
          "facts",
          strings(
            [
              "title",
              "lede",
              "seoDescription",
              "what",
              "glance",
              "who",
              "features",
              "sports",
              "pricing",
              "pricesNote",
              "from",
              "countries",
              "countriesLede",
              "languages",
              "languagesLede",
              "company",
              "contact",
              "pages",
              "resources",
              "legal",
              "seePricing",
            ],
            { from: "{prices}" },
            ["lede", "seoDescription"],
          ),
          {
            title: "Facts page and llms.txt",
            description:
              "The connecting words of /about/facts and /llms.txt; every fact beside them comes from the pages. Optional: the site's own words answer until this is set.",
            collapsed: true,
          },
        ),
        obj(
          "share",
          [
            group("kind", "Kinds", strings(["card", "award", "goal", "match"]), false),
            ...strings(
              [
                "unavailableEyebrow",
                "unavailableTitle",
                "unavailableBody",
                "privacyNote",
                "sharedWith",
                "learnMore",
                "getTheApp",
                "achievedOn",
                "description",
              ],
              { achievedOn: "{date}", description: "{headline}" },
              ["unavailableBody", "privacyNote"],
            ),
          ],
          {
            title: "Share page (/s/…)",
            description:
              "The frame of a shared card or award; the achievement's own words come from the app. Optional: the site's own words answer until this is set.",
            collapsed: true,
          },
        ),
      ],
      { title: "Component labels", required: true, group: "labels" },
    ),
    obj(
      "land",
      [
        group(
          "status",
          "Status chips",
          [
            ...strings(["coming", "beta", "invitation", "module", "sample", "new"]),
            str("review", {
              description:
                '"In review": handed to a store and waiting for its review (the Android app). Optional: the site answers with its own word until the field is set.',
            }),
          ],
          false,
        ),
        group(
          "roles",
          "Who it is for (plural names)",
          strings([
            "owner",
            "admin",
            "coach",
            "frontDesk",
            "finance",
            "medical",
            "family",
            "athlete",
            "marketing",
            "authority",
          ]),
        ),
        group("theme", "Theme switch", strings(["label", "light", "dark", "system"])),
        str("dataResidency", {
          required: true,
          description: "The line beside the hosting flag (Qatar) in the footer and the menus.",
        }),
        str("hostingFlag", {
          required: true,
          description: "Accessible name of the hosting country's flag (Qatar).",
        }),
        group(
          "menu",
          "Menus",
          strings(["panel", "clipLength"], { panel: "{menu}", clipLength: "{seconds}" }),
        ),
        group("sticky", "Phone action bar", strings(["label"])),
        // ACA-2364 / ACA-2488: optional, like the landing's type (`LandCopy.fold?`). A document
        // without it reads the product bar's "more" and "close"; once added, both words are needed.
        obj("fold", strings(["more", "less"]), {
          title: 'Phone "More" fold',
          description:
            'The button under a band of words beside a picture on a phone: "more" opens the rest of the band, "less" folds it again.',
          collapsed: true,
        }),
        group(
          "pbar",
          "Product bar",
          strings(["overview", "help", "helpLabel", "more", "switchLabel", "label", "close"], {
            helpLabel: "{name}",
            switchLabel: "{name} {group}",
            label: "{name}",
          }),
        ),
        group(
          "next",
          "Previous and next cards",
          strings(["heading", "previous", "next"], { heading: "{group}" }),
        ),
        group("oversight", "Oversight lockup", strings(["word", "label"])),
        group(
          "family",
          'The "by Academorix" lockups (accessible names)',
          strings([
            "pay",
            "studio",
            "sites",
            "oversight",
            "shop",
            "showcase",
            "planner",
            "community",
            "desk",
            "video",
            "signature",
          ]),
        ),
        group("footer", "Mega footer", strings(["tagline", "short"], {}, ["tagline"])),
        str("opens", {
          required: true,
          description: "Note on a link that leaves for another site. Tokens: {host}",
        }),
        obj(
          "frames",
          [
            str("console", { description: "The region name of a console frame." }),
            str("app", { description: "The region name of a phone frame." }),
            str("hint", {
              description: "What a press on a control that does nothing here answers.",
            }),
            str("close"),
            str("details", { description: '"Details: <row>", the name of a row\'s button.' }),
            str("options", { description: "A group of options or a row of tabs." }),
            str("screens", { description: "The row of screen buttons under a phone." }),
            str("screenN", { description: "One screen button. Tokens: {n} {m}" }),
            str("scroll", { description: "A screen that scrolls." }),
            str("addForm", { description: "The inline form an Add button opens." }),
            str("addName"),
            str("addSubmit"),
            str("addCancel"),
            str("addEmpty", { description: "The name of an item added empty." }),
            str("cardRole", { description: "A movable board card's role description." }),
            text("cardLift", { rows: 2, description: "Said as a card is lifted. Tokens: {name}" }),
            str("cardMoved", { description: "Tokens: {n} {m}" }),
            str("cardDrop", { description: "Tokens: {n} {m}" }),
            str("cardBack"),
            str("owner", { description: "A board card's drawer: the owner field's label." }),
            str("when", { description: "A board card's drawer: the date field's label." }),
            str("status", { description: "A board card's drawer: the status field's label." }),
            str("nextStep", { description: "A board card's drawer: the next step's label." }),
            str("activity", { description: "A board card's drawer: the activity heading." }),
            str("openRecord", { description: "A board card's drawer: its quiet action." }),
            str("escKey", { description: "The keycap of a close that answers Escape." }),
          ],
          {
            title: "Product frames",
            description:
              "The words the interactive product frames speak (screen-reader labels and the example note). Each is optional: the site's own word answers for one left empty.",
            collapsed: true,
          },
        ),
      ],
      {
        title: "2026-11 design",
        description: "Status chips, role names, the theme switch and the menus of the redesign.",
        required: true,
        group: "land",
      },
    ),
    obj(
      "helpChat",
      [
        ...strings(["open", "opening", "title", "close"]),
        text("intro", { required: true, rows: 2 }),
        str("try", { required: true, description: "The label over the suggested questions." }),
        strList("suggestions", {
          required: true,
          max: 4,
          description: "Questions to start with; a press asks it.",
        }),
        ...strings([
          "label",
          "placeholder",
          "followUp",
          "send",
          "youAsked",
          "thinking",
          "aiLabel",
          "localLabel",
          "englishSource",
        ]),
        ...strings(["error", "limited", "limitedPlaceholder", "off", "offPlaceholder"], {}, [
          "limited",
          "off",
        ]),
        typed("contact", "linkRef", {
          required: true,
          description: "Beside the limit and switched-off notices.",
        }),
        text("note", { required: true, rows: 2, description: "Small print under the field." }),
      ],
      {
        title: "Ask Academorix AI (help chat)",
        description:
          "The site assistant's launcher and panel (board LandHelpChat). The answers come from the public help endpoint; these are the words around them.",
        group: "land",
      },
    ),
    obj(
      "flows",
      [
        obj(
          "openInApp",
          [
            openInApp("join", "Invitation (/join)"),
            openInApp("pay", "Invoice in the app (/pay)"),
            openInApp("sign", "Document to sign (/documents/sign)"),
          ],
          { title: "Open in the app", collapsed: true },
        ),
        obj(
          "referral",
          [...strings(["title"]), text("body", { required: true, rows: 3 }), ...strings(["code"])],
          {
            title: "Referral note on /join",
            collapsed: true,
          },
        ),
        obj(
          "magic",
          [
            ...strings(["eyebrow", "title"]),
            text("body", { required: true, rows: 3 }),
            ...strings(["open", "opening", "stillHere", "missing"], {}, ["stillHere"]),
          ],
          { title: "Sign-in link (/auth/magic)", collapsed: true },
        ),
        obj(
          "pay",
          [
            ...strings(
              [
                "eyebrow",
                "title",
                "metaBody",
                "invoice",
                "amountDue",
                "dueOn",
                "afterPaying",
                "goneTitle",
                "goneBody",
                "paidTitle",
                "paidBody",
                "processingTitle",
                "processingBody",
                "errorTitle",
                "errorBody",
                "back",
              ],
              {},
              ["afterPaying", "goneBody", "paidBody", "processingBody", "errorBody"],
            ),
            group(
              "form",
              "Card form",
              strings(
                [
                  "pay",
                  "loading",
                  "cardLabel",
                  "notSetUpTitle",
                  "notSetUpBody",
                  "failed",
                  "confirmUnknown",
                  "loadFailedTitle",
                  "loadFailedBody",
                  "retry",
                  "secure",
                ],
                { pay: "{amount}" },
                ["failed", "confirmUnknown", "loadFailedBody", "secure"],
              ),
            ),
          ],
          { title: "Web payment (/pay/…)", collapsed: true },
        ),
      ],
      {
        title: "Link pages",
        description:
          "The pages a link from an email or message opens: an invitation, an invoice, a document to sign, a sign-in link. Each part is optional: the page's own words answer until it is set.",
        group: "labels",
      },
    ),
    bool("careersVisible", {
      title: "Show the Careers page",
      description:
        "Off (the default): Careers is left out of the menus, the footer and the sitemap, and /careers redirects to /about. Turn on when there are roles to list.",
      initialValue: false,
      group: "general",
    }),
  ],
  preview: {
    select: { language: "language", title: "siteName" },
    prepare: ({ language, title }: { language?: string; title?: string }) => ({
      title: title ?? "Site settings",
      subtitle: (language ?? "en").toUpperCase(),
    }),
  },
});
