/**
 * New section types of the "trust" area (`/trust`, the trust centre) — mirrors
 * `apps/web/lib/marketing/content/schema/land/trust.ts` field for field. Also the residency map
 * (`residencyMap`), the optional `map` field of the existing `dataResidency` section
 * (`../safety.ts`).
 *
 * Facts in code are never typed: a data region's cloud region, whether it is live or coming and
 * its flag come from the data-region registry (`@academorix/domain` `data-regions.ts`). A place's
 * words may carry `{cloudRegion}`, filled from that registry.
 */
import {
  ctaList,
  defineSection,
  iconField,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
} from "../../helpers";

const PLACE_KINDS = [
  { title: "Stored (a live data region)", value: "stored" },
  { title: "AI processing", value: "ai" },
  { title: "Sub-processors", value: "sub" },
  { title: "Future region", value: "future" },
  { title: "Demo", value: "demo" },
];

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
    obj(
      "card",
      [
        str("title", { required: true, description: 'e.g. "Stored in the UAE".' }),
        text("body", { required: true, rows: 2 }),
        objList("lines", "trustLine", [iconField(), str("text", { required: true })], {
          required: true,
          preview: { select: { title: "text", subtitle: "icon" } },
        }),
      ],
      {
        required: true,
        description:
          "Where the data is stored. The flag is the live data region's, from the registry in code.",
      },
    ),
  ],
  { requireTitle: true },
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
        strList("points", { required: true }),
        str("foot", { description: "One line at the foot of the map card." }),
        str("listWhere", {
          description:
            "The list's line under the name, where it differs from the map card's. {cloudRegion} is filled from the registry.",
        }),
        strList("listPoints", {
          description: "The list's points, where they differ from the map card's.",
        }),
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

export const SECTIONS: ReturnType<typeof defineSection>[] = [trustHero, trustAccess];
