/**
 * New section types of the "trust" area (`/trust`, the trust centre) — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/trust.constant.ts` field for field. Also the residency map
 * (`residencyMap`), the optional `map` field of the existing `dataResidency` section
 * (`../safety.constant.ts`).
 *
 * Facts in code are never typed: a data region's cloud region, whether it is live or coming and
 * its flag come from the data-region registry (`@academorix/domain` `data-regions.ts`). A place's
 * words may carry `{cloudRegion}`, filled from that registry.
 */
import {
  bool,
  ctaList,
  defineSection,
  iconField,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
  PRICE_TOKEN_NOTE,
} from "../../helpers.constant";

const PLACE_KINDS = [
  { title: "Stored (a live data region)", value: "stored" },
  { title: "AI processing", value: "ai" },
  { title: "Sub-processors", value: "sub" },
  { title: "Future region", value: "future" },
  { title: "Demo", value: "demo" },
];

const FLAGS = [
  { title: "United Arab Emirates", value: "AE" },
  { title: "Qatar", value: "QA" },
  { title: "Italy", value: "IT" },
  { title: "Finland", value: "FI" },
  { title: "Bahrain", value: "BH" },
  { title: "Saudi Arabia", value: "SA" },
  { title: "United States", value: "US" },
  { title: "European Union", value: "EU" },
];

/** One card of the trust centre's hero scene. */
const sceneCard = (name: string) =>
  objList(
    name,
    "trustSceneCard",
    [
      iconField(),
      str("flag", {
        list: [
          { title: "United States", value: "US" },
          { title: "European Union", value: "EU" },
          { title: "Saudi Arabia", value: "SA" },
        ],
        description: "The flag before the title.",
      }),
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      strList("providers", {
        description: "Providers' names, drawn as their tiles (only ones the product uses).",
      }),
    ],
    { required: true, preview: { select: { title: "title", subtitle: "body" } } },
  );

export const trustHero = defineSection(
  "trustHero",
  "Trust centre (hero)",
  [
    text("body", { required: true }),
    ctaList("ctas", {
      max: 2,
      description:
        "The first is a button, the second a quiet link. Never primary: the page's lime action is lower down.",
    }),
    objList(
      "chips",
      "trustHeroChip",
      [
        str("text", { required: true }),
        bool("flag", { description: "The live data region's flag before the words." }),
      ],
      { preview: { select: { title: "text" } } },
    ),
    obj("scene", [
      str("label", { required: true, description: "Accessible description of the scene." }),
      str("readersLabel", { required: true, description: '"Who reads it".' }),
      str("helpersLabel", { required: true, description: '"Who helps run it".' }),
      sceneCard("readers"),
      obj(
        "hub",
        [
          str("label", { required: true, description: '"Hosted in Helsinki, Finland, for now".' }),
          str("title", { required: true }),
          text("body", { required: true, rows: 2 }),
          strList("chips", { required: true }),
        ],
        { required: true },
      ),
      sceneCard("helpers"),
    ]),
    obj(
      "card",
      [
        str("title", {
          required: true,
          description: 'e.g. "Hosted in Helsinki, Finland, for now".',
        }),
        text("body", { required: true, rows: 2 }),
        objList("lines", "trustLine", [iconField(), str("text", { required: true })], {
          required: true,
          preview: { select: { title: "text", subtitle: "icon" } },
        }),
      ],
      {
        description:
          "The earlier night hero's residency card. The flag is the live data region's, from the registry in code.",
      },
    ),
  ],
  { requireTitle: true },
);

export const securityHero = defineSection(
  "securityHero",
  "Security (hero with layers)",
  [
    str("audience", { description: '"For IT, procurement and data protection officers".' }),
    text("body", { required: true }),
    ctaList("ctas", { max: 2, description: "The page's own lime action first, then the second." }),
    str("layersLabel", { required: true, description: "Accessible name of the layers." }),
    objList(
      "layers",
      "securityLayer",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        objList(
          "chips",
          "securityLayerChip",
          [
            str("text", { required: true }),
            str("tone", {
              radio: true,
              list: [
                { title: "Holds (check)", value: "ok" },
                { title: "Restricted", value: "warn" },
              ],
            }),
          ],
          { preview: { select: { title: "text", subtitle: "tone" } } },
        ),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "body" } } },
    ),
    typed("shot", "productShot", { required: true }),
    obj("lift", [str("title", { required: true }), str("body", { required: true })], {
      description: "The line lifted out in front of the screen.",
    }),
    str("caption"),
  ],
  { requireTitle: true },
);

/** The words of a map point's popover (PAGE-TYPES 23): shared by both maps. */
const mapCardField = obj(
  "card",
  [
    str("happensLabel", { required: true, description: '"What happens here".' }),
    str("providerLabel", { required: true, description: '"Provider and region".' }),
    typed("link", "linkRef", { required: true }),
    str("close", { required: true, description: 'The close button, e.g. "Close".' }),
  ],
  { description: "The popover that opens on a point: hover, focus or tap." },
);

export const residencyHero = defineSection(
  "residencyHero",
  "Data residency (hero with map)",
  [
    str("audience", { description: '"For procurement and data protection officers".' }),
    text("body", { required: true }),
    ctaList("ctas", { max: 2, description: "The page's own lime action first, then the second." }),
    obj(
      "map",
      [
        str("label", { required: true, description: "Accessible description of the map." }),
        objList(
          "pins",
          "residencyPin",
          [
            str("key", {
              required: true,
              description:
                "uae, ksa (data regions of the registry), se-ai, us-ai. Its spot on the map comes from code.",
              regex: { pattern: /^[a-z][a-z0-9-]*$/, name: "id" },
            }),
            str("name", { required: true }),
            str("body", { required: true }),
            str("chip", { description: '"Live", "Coming".' }),
            str("flag", { list: FLAGS }),
            str("happens", {
              description: "What happens there: stored, or processed only and not kept.",
            }),
            str("providerRegion", {
              description: 'The provider and its region, e.g. "Amazon Web Services, me-central-1".',
            }),
            strList("facts", { description: "The popover's short checks, one line each." }),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "key" } } },
        ),
        mapCardField,
        obj(
          "lift",
          [
            str("label", { required: true }),
            str("title", { required: true }),
            str("body", { required: true }),
          ],
          { required: true },
        ),
        objList(
          "legend",
          "residencyLegendLine",
          [
            str("key", { description: "A data region of the registry takes live or coming." }),
            str("name", { required: true }),
            str("flag", { list: FLAGS }),
            str("chip"),
            str("body"),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "body" } } },
        ),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true },
);

export const trustChecks = defineSection(
  "trustChecks",
  "Head beside a list of checks",
  [
    strList("checks", { required: true }),
    str("layout", {
      list: [
        { title: "Split: head beside the checks", value: "split" },
        { title: "Centre: head centred, the checks in a row", value: "centre" },
      ],
    }),
  ],
  { requireTitle: true },
);

export const trustQa = defineSection(
  "trustQa",
  "Questions with their answers (open, or folded)",
  [
    objList(
      "items",
      "trustQaItem",
      [
        str("q", { required: true }),
        text("a", { description: PRICE_TOKEN_NOTE, required: true, rows: 3 }),
      ],
      { required: true, preview: { select: { title: "q", subtitle: "a" } } },
    ),
    str("layout", {
      list: [
        { title: "Row: answers side by side under the head", value: "row" },
        { title: "Split: head on the start side, answers stacked on the end side", value: "split" },
      ],
    }),
    str("variant", {
      list: [{ title: "Accordion: the answers fold, the first one open", value: "accordion" }],
      description: "With the split layout only. Empty: every answer open.",
    }),
  ],
  { requireTitle: true },
);

export const trustClosing = defineSection(
  "trustClosing",
  "Closing band (each action keeps its variant)",
  [
    typed("primary", "ctaLink", { required: true }),
    typed("secondary", "ctaLink"),
    str("fine", { description: "One fine line under the actions (a fact only)." }),
    obj(
      "seal",
      [
        str("label", { required: true, description: "The example certificate in words." }),
        str("award", { required: true }),
        str("name", { required: true, description: "A sample first name." }),
        str("line", { required: true }),
        str("check", { required: true, description: "Where to check it." }),
      ],
      {
        description:
          "An example certificate with the certificate seal on the end side (How academies are verified).",
      },
    ),
  ],
  { requireTitle: true },
);

export const trustNext = defineSection(
  "trustNext",
  "Previous and next cards (from the product bar)",
  [],
  {
    description: "The sibling pages' cards above the closing band; the words come from navigation.",
  },
);

export const trustAccess = defineSection(
  "trustAccess",
  "Who can see what (rows with shots)",
  [
    objList(
      "rows",
      "trustAccessRow",
      [
        str("eyebrow"),
        str("title", { required: true }),
        text("body", { required: true }),
        strList("checks"),
        typed("shot", "productShot"),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "eyebrow" } } },
    ),
  ],
  { requireTitle: true },
);

/** The `map` field of `dataResidency`: the residency map, its legend and the list under it. */
export const residencyMapField = obj(
  "map",
  [
    str("label", { required: true, description: "Accessible name of the map." }),
    str("arcLabel", {
      required: true,
      description: 'The pill on an AI arc, e.g. "Processed, not used to train models".',
    }),
    obj(
      "home",
      [
        str("label", { required: true, description: '"Your academy".' }),
        text("body", { required: true, rows: 2 }),
        strList("points", { required: true }),
      ],
      { required: true },
    ),
    str("storedLabel", { required: true, description: '"Stored here".' }),
    mapCardField,
    objList(
      "places",
      "trustPlace",
      [
        str("key", {
          required: true,
          description:
            "Stable id: uae, ksa (data regions of the registry), us-ai, se-ai, us-subs, eu-subs, demo. Its spot on the map comes from code.",
          regex: { pattern: /^[a-z][a-z0-9-]*$/, name: "id" },
        }),
        str("kind", { required: true, list: PLACE_KINDS, radio: true }),
        str("name", { required: true }),
        str("short", { required: true, description: 'The map label, e.g. "UAE".' }),
        str("role", { description: 'The map label\'s second part, e.g. "Stored here".' }),
        str("chip", { description: 'The chip\'s word, e.g. "Live", "Coming".' }),
        str("where", {
          required: true,
          description: "One muted line under the name. {cloudRegion} is filled from the registry.",
        }),
        strList("points", {
          description:
            "The card's points. A region that is not open yet has none (it keeps its list points).",
        }),
        str("foot", { description: "One line at the foot of the map card." }),
        str("listWhere", {
          description:
            "The list's line under the name, where it differs from the map card's. {cloudRegion} is filled from the registry.",
        }),
        strList("listPoints", {
          description: "The list's points, where they differ from the map card's.",
        }),
        str("happens", {
          description:
            "The popover's line: what happens there, stored or processed only and not kept.",
        }),
        str("providerRegion", {
          description: "The provider and its region. {cloudRegion} is filled from the registry.",
        }),
        strList("facts", { description: "The popover's short checks, one line each." }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "kind" } } },
    ),
    obj(
      "legend",
      [
        str("stored", { required: true }),
        str("ai", { required: true }),
        str("sub", { required: true }),
        str("future", { required: true }),
      ],
      { required: true },
    ),
    str("hint", { required: true, description: '"Use Tab to move between places".' }),
    str("pause", { required: true }),
    str("play", { required: true }),
    str("listTitle", { required: true }),
    objList(
      "more",
      "trustMoreLine",
      [iconField(), str("lead", { required: true }), text("text", { required: true, rows: 2 })],
      { preview: { select: { title: "lead", subtitle: "text" } } },
    ),
    typed("link", "linkRef"),
  ],
  { description: "2026-11 design: the residency map and its list." },
);

export const subProcessorTable = defineSection(
  "subProcessorTable",
  "Sub-processors (table grouped by purpose)",
  [
    strList("columns", {
      required: true,
      max: 4,
      description: "The four column heads: purpose, data, location, provider.",
    }),
    objList(
      "groups",
      "subProcessorGroup",
      [
        str("label", { required: true, description: 'e.g. "Core infrastructure".' }),
        objList(
          "rows",
          "subProcessorRow",
          [
            str("purpose", { required: true }),
            str("data", { required: true }),
            str("location", { required: true }),
            str("country", { list: FLAGS, description: "The flag beside the location." }),
            str("provider", { required: true }),
          ],
          { required: true, preview: { select: { title: "provider", subtitle: "purpose" } } },
        ),
      ],
      { required: true, preview: { select: { title: "label" } } },
    ),
    text("note", { rows: 2 }),
  ],
  { requireTitle: true },
);

export const trustSays = defineSection("trustSays", "Statements strip (display type)", [
  objList(
    "items",
    "trustSay",
    [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      typed("link", "linkRef"),
    ],
    { required: true, max: 3, preview: { select: { title: "title", subtitle: "body" } } },
  ),
]);

export const trustRow = defineSection(
  "trustRow",
  "Words beside a screen (security, residency)",
  [
    strList("checks"),
    typed("link", "linkRef"),
    bool("flip", { description: "The screen on the start side." }),
    typed("shot", "productShot", { required: true }),
    str("captionLead", { description: "The caption's bold first words." }),
    typed("aside", "productShot", { description: "A second, small screen under the words." }),
  ],
  { requireTitle: true },
);

export const trustWalls = defineSection(
  "trustWalls",
  "Tenant isolation (two checks drawing)",
  [
    strList("checks"),
    obj(
      "flow",
      [
        str("requestLabel", { required: true, description: '"A request".' }),
        str("request", { required: true }),
        objList(
          "steps",
          "trustWallStep",
          [
            str("title", { required: true }),
            text("body", { required: true, rows: 2 }),
            iconField(),
          ],
          { required: true, max: 2, preview: { select: { title: "title" } } },
        ),
        objList(
          "outcomes",
          "trustWallOutcome",
          [
            str("title", { required: true }),
            str("body", { required: true }),
            str("kind", {
              required: true,
              radio: true,
              list: [
                { title: "Its own rows", value: "own" },
                { title: "No rows", value: "none" },
              ],
            }),
          ],
          { required: true, max: 2, preview: { select: { title: "title", subtitle: "kind" } } },
        ),
      ],
      { required: true },
    ),
    str("captionLead"),
    text("caption", { rows: 2 }),
  ],
  { requireTitle: true },
);

export const trustSteps = defineSection(
  "trustSteps",
  "Numbered steps (cards) with rules",
  [
    bool("split", { description: "The lede beside the title on wide screens." }),
    objList(
      "items",
      "trustStep",
      [str("title", { required: true }), text("body", { required: true, rows: 2 })],
      { required: true, preview: { select: { title: "title", subtitle: "body" } } },
    ),
    obj("rules", [str("title", { required: true }), strList("items", { required: true })]),
  ],
  { requireTitle: true },
);

export const trustCards = defineSection(
  "trustCards",
  "Cards with an icon (disclosure, tools)",
  [
    str("layout", {
      radio: true,
      list: [
        { title: "Head beside the cards", value: "side" },
        { title: "Cards under the head", value: "below" },
      ],
    }),
    typedList("links", "linkRef"),
    objList(
      "items",
      "trustCard",
      [iconField(), str("title", { required: true }), text("body", { required: true, rows: 2 })],
      {
        required: true,
        preview: { select: { title: "title", subtitle: "body" } },
      },
    ),
    text("note", { rows: 2 }),
  ],
  { requireTitle: true },
);

export const trustRoadmap = defineSection(
  "trustRoadmap",
  "Today, next, then (columns)",
  [
    objList(
      "items",
      "trustRoadmapItem",
      [
        str("chip", { required: true, description: '"Today", "Next", "Then".' }),
        str("tone", {
          radio: true,
          list: [
            { title: "Holds today", value: "ok" },
            { title: "Coming", value: "next" },
          ],
        }),
        str("title", { required: true }),
        strList("points", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "chip" } } },
    ),
  ],
  { requireTitle: true },
);

export const trustProviders = defineSection(
  "trustProviders",
  "Providers by name (tiles or ledger)",
  [
    typedList("links", "linkRef"),
    strList("tiles", { description: "Providers' names, as tiles." }),
    objList(
      "rows",
      "trustProviderRow",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        strList("providers", { required: true }),
        str("where", { required: true }),
        str("whereNote"),
      ],
      { preview: { select: { title: "title", subtitle: "where" } } },
    ),
    text("note", { rows: 2 }),
  ],
  { requireTitle: true },
);

export const regionCells = defineSection(
  "regionCells",
  "Data regions (cells)",
  [
    objList(
      "cells",
      "regionCell",
      [
        str("key", {
          required: true,
          description: "A data region of the registry (uae, ksa) takes live or coming from code.",
          regex: { pattern: /^[a-z][a-z0-9-]*$/, name: "id" },
        }),
        str("name", { required: true }),
        str("chip", { required: true }),
        str("status", {
          radio: true,
          list: [
            { title: "Live", value: "live" },
            { title: "Dated (opens on the rollout's date)", value: "dated" },
            { title: "Paused due to current circumstances", value: "paused" },
          ],
          description:
            "Live or dated only for a region the registry does not list; paused for any hosting location paused due to current circumstances.",
        }),
        str("flag", { list: FLAGS }),
        text("body", { required: true, rows: 2 }),
        strList("points", { required: true }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "chip" } } },
    ),
  ],
  { requireTitle: true },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  trustHero,
  securityHero,
  residencyHero,
  trustChecks,
  trustQa,
  trustClosing,
  trustNext,
  trustAccess,
  subProcessorTable,
  trustSays,
  trustRow,
  trustWalls,
  trustSteps,
  trustCards,
  trustRoadmap,
  trustProviders,
  regionCells,
];
