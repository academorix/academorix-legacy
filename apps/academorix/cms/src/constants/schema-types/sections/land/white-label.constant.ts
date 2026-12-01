/**
 * New section types of the "white-label" area (`/white-label`) — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/white-label.constant.ts` field for field.
 *
 * Screens are product shots captured from the board; the colour preview draws a fictional academy's
 * website (`mock`): editors change the words; the colours are the brand's tokens. Add-on terms
 * (prices, plans) are written from the price book when the seed is built: edit them there, not here.
 */
import {
  defineSection,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
} from "#constants/schema-types/helpers.constant";
import { SHIP_STATUSES } from "#constants/schema-types/lists.constant";

const COLOURS = [
  { title: "Green (team)", value: "team" },
  { title: "Blue (aquatic)", value: "aquatic" },
  { title: "Orange (individual)", value: "individual" },
  { title: "Indigo (academic)", value: "academic" },
  { title: "Red (combat)", value: "combat" },
  { title: "Charcoal (elite)", value: "elite" },
];

const req = { required: true };

/** The fictional academy every picture on the page shows. */
const mockField = () =>
  obj(
    "mock",
    [
      obj(
        "site",
        [
          str("name", req),
          str("initial", { required: true, max: 2, description: "The letter on the crest." }),
          str("sharedUrl", {
            required: true,
            description: "Address on the shared host, e.g. elitesports.academorix.site.",
          }),
          str("url", {
            required: true,
            description: "Address on the academy's own domain, e.g. join.elitesports.example.",
          }),
          strList("nav", { required: true, title: "Menu" }),
          str("action", req),
          str("secondary", req),
          str("sports", req),
          str("title", req),
          text("body", { required: true, rows: 2 }),
          objList(
            "programmes",
            "wlProgramme",
            [
              str("sport", req),
              str("title", req),
              str("meta", req),
              str("price", {
                required: true,
                description: "The academy's own fee, as it shows it.",
              }),
              str("per", req),
              str("link", req),
            ],
            { required: true, preview: { select: { title: "title", subtitle: "sport" } } },
          ),
          str("priceNote", req),
          str("footer", req),
          str("powered", { required: true, description: '"Powered by Academorix".' }),
        ],
        { collapsed: true },
      ),
    ],
    {
      required: true,
      collapsed: true,
      description:
        "The fictional academy drawn in the colour preview (words only; colours are tokens).",
    },
  );

export const wlTry = defineSection(
  "wlTry",
  "Try your colour",
  [
    str("legend", req),
    objList(
      "colours",
      "wlColour",
      [str("key", { required: true, list: COLOURS }), str("label", req)],
      {
        required: true,
        preview: { select: { title: "label", subtitle: "key" } },
      },
    ),
    str("initial", { required: true, list: COLOURS, description: "Picked when the page opens." }),
    obj(
      "check",
      [
        str("title", req),
        str("white", req),
        str("dark", req),
        str("pass", req),
        str("fail", req),
        text("usesDark", { required: true, rows: 2 }),
        str("usesDarkMark", { required: true, description: "Words of usesDark set in bold." }),
        text("usesWhite", { required: true, rows: 2 }),
        str("usesWhiteMark", { required: true, description: "Words of usesWhite set in bold." }),
        str("measuring", req),
        str("sample", { required: true, description: 'The type sample on each chip, e.g. "Aa".' }),
      ],
      { required: true, collapsed: true, description: "Words of the contrast check." },
    ),
    text("note", { rows: 2 }),
    str("caption"),
    text("alt", { required: true, rows: 2, description: "What the preview shows." }),
    mockField(),
  ],
  { requireTitle: true, description: "Pick a colour, see the site take it on, contrast checked." },
);

const statusField = (name = "status", description = "Status chip.") =>
  str(name, { list: SHIP_STATUSES, description });

export const wlHero = defineSection(
  "wlHero",
  "White label hero",
  [
    text("body", { required: true }),
    typed("action", "linkRef", {
      required: true,
      description: '"See the prices" (the outline button), to the prices section (#prices).',
    }),
    typed("link", "linkRef", { description: 'A quiet link, e.g. "Compare plans".' }),
    statusField("status", "Status chip beside the note (the parts still to come)."),
    str("statusNote", { description: "One line beside the status chip." }),
    typedList("shots", "productShot", {
      required: true,
      max: 3,
      description: "The same family app in three academies' brands (window frames).",
    }),
    str("caption", { description: "One line under the three windows." }),
  ],
  {
    requireTitle: true,
    description: "The top of the page: one family app in three academies' brands.",
  },
);

export const wlPlaces = defineSection(
  "wlPlaces",
  "Where families meet the brand",
  [
    objList(
      "rows",
      "wlPlaceRow",
      [
        str("anchor", {
          description: "In-page anchor of the row (a product bar topic, e.g. own-email-sender).",
          regex: { pattern: /^[a-z0-9-]+$/, name: "kebab-case" },
        }),
        str("eyebrow", req),
        str("title", req),
        text("body", { required: true, rows: 3 }),
        strList("checks", { title: "Points" }),
        statusField("status", "A chip under the points."),
        typed("shot", "productShot", { required: true }),
        obj("card", [str("title", req), statusField(), text("body", { required: true, rows: 3 })], {
          collapsed: true,
          description: "A small card under the points.",
        }),
        obj(
          "lift",
          [
            str("name", req),
            str("initial", { required: true, max: 2, description: "The letter on the crest." }),
            str("note", req),
            text("alt", { required: true, rows: 2 }),
          ],
          { collapsed: true, description: "The academy found, lifted in front of the phone." },
        ),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "eyebrow" } } },
    ),
  ],
  { requireTitle: true, description: "The browser, the inbox and the phone, one row each." },
);

export const wlKit = defineSection(
  "wlKit",
  "Brand kit",
  [strList("items", { required: true, title: "Points" })],
  { requireTitle: true, description: "The head beside the brand kit's ticked points." },
);

export const wlRemove = defineSection(
  "wlRemove",
  "What white label removes",
  [
    statusField(),
    str("price", { description: "The price line, written from the price book." }),
    obj(
      "table",
      [
        str("caption", req),
        str("corner", { required: true, description: 'First column heading, e.g. "Where".' }),
        str("every", { required: true, description: '"Every plan".' }),
        str("with", { required: true, description: '"With white label".' }),
        str("everyCell", { required: true, description: '"Powered by Academorix".' }),
        str("withCell", { required: true, description: '"Your name only".' }),
        strList("rows", { required: true, title: "Places" }),
      ],
      { required: true, collapsed: true },
    ),
  ],
  { requireTitle: true, description: "Words and price beside the places white label changes." },
);

export const wlApps = defineSection(
  "wlApps",
  "Brand add-ons by plan",
  [
    obj(
      "table",
      [
        str("caption", req),
        strList("columns", { required: true, title: "Plans" }),
        objList(
          "rows",
          "wlRow",
          [
            str("feature", req),
            statusField(),
            objList(
              "cells",
              "wlCell",
              [
                str("text", req),
                str("kind", {
                  list: [
                    { title: "Included or free (tick)", value: "yes" },
                    { title: "Not sold (dash)", value: "no" },
                    { title: "A price", value: "price" },
                  ],
                }),
              ],
              { required: true, preview: { select: { title: "text", subtitle: "kind" } } },
            ),
          ],
          { required: true, preview: { select: { title: "feature" } } },
        ),
      ],
      {
        required: true,
        collapsed: true,
        description: "Written from the price book when the seed is built.",
      },
    ),
    text("note", { rows: 2 }),
    typed("link", "linkRef", { description: '"See every add-on", at the end of the head.' }),
  ],
  { requireTitle: true, description: "The brand add-ons by plan, from the price book." },
);

export const wlNext = defineSection("wlNext", "White label previous and next", [], {
  description: "The sibling group's previous / next cards, from the navigation document.",
});

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  wlHero,
  wlPlaces,
  wlKit,
  wlTry,
  wlRemove,
  wlApps,
  wlNext,
];
