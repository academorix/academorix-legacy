/**
 * New section types of the "white-label" area (`/white-label`) — mirrors
 * `apps/web/lib/marketing/content/schema/land/white-label.ts` field for field.
 *
 * The page draws a fictional academy's website, email, invoice and app (`mock`): editors change the
 * words; the colours are the brand's tokens. Add-on terms (prices, plans) are written from the price
 * book when the seed is built: edit them there, not here.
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
} from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

const COLOURS = [
  { title: "Green (team)", value: "team" },
  { title: "Blue (aquatic)", value: "aquatic" },
  { title: "Orange (individual)", value: "individual" },
  { title: "Indigo (academic)", value: "academic" },
  { title: "Red (combat)", value: "combat" },
  { title: "Charcoal (elite)", value: "elite" },
];

const SURFACES = [
  { title: "Website", value: "website" },
  { title: "App", value: "app" },
  { title: "Email", value: "email" },
  { title: "Invoice", value: "invoice" },
];

const LOOKS = [
  { title: "Bold", value: "bold" },
  { title: "Clean", value: "clean" },
  { title: "Night", value: "night" },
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
      obj(
        "email",
        [
          str("sharedFrom", req),
          str("sharedAddress", req),
          str("from", req),
          str("address", req),
          str("subject", req),
          text("body", { required: true, rows: 2 }),
          str("action", req),
          str("footer", req),
        ],
        { collapsed: true },
      ),
      obj(
        "invoice",
        [
          str("title", req),
          str("number", req),
          str("due", req),
          objList("lines", "wlInvoiceLine", [str("label", req), str("amount", req)], {
            required: true,
            preview: { select: { title: "label", subtitle: "amount" } },
          }),
          str("totalLabel", req),
          str("total", req),
          str("footer", req),
        ],
        { collapsed: true },
      ),
      obj(
        "app",
        [
          str("findTitle", req),
          text("findBody", { required: true, rows: 2 }),
          str("fieldLabel", req),
          str("fieldValue", req),
          str("findAction", req),
          str("place", req),
          str("greeting", req),
          str("nextLabel", req),
          str("session", req),
          str("where", req),
          str("going", req),
          str("payLabel", req),
          str("bill", req),
          str("amount", req),
          str("billNote", req),
          str("payAction", req),
        ],
        { collapsed: true },
      ),
    ],
    {
      required: true,
      collapsed: true,
      description: "The fictional academy drawn in the pictures (words only; colours are tokens).",
    },
  );

const pauseField = () =>
  obj(
    "pause",
    [
      str("label", {
        required: true,
        description: 'Accessible name, e.g. "Pause the brand switch".',
      }),
      str("pause", req),
      str("play", req),
    ],
    { required: true, collapsed: true },
  );

export const wlHero = defineSection(
  "wlHero",
  "White label hero",
  [
    text("body", { required: true }),
    typed("action", "linkRef", {
      required: true,
      description: '"Try your colour", to the colour section (#try).',
    }),
    typed("link", "linkRef", { description: 'A quiet link, e.g. "See the prices".' }),
    str("status", { list: SHIP_STATUSES, description: "Status chip beside the note." }),
    str("statusNote", { description: "One line beside the status chip." }),
    str("stepsLabel", { required: true, description: "Accessible name of the step chips." }),
    objList(
      "steps",
      "wlStep",
      [
        str("key", { required: true, list: SURFACES }),
        str("label", req),
        text("alt", { required: true, rows: 2, description: "What the picture shows." }),
      ],
      { required: true, min: 4, max: 4, preview: { select: { title: "label", subtitle: "key" } } },
    ),
    pauseField(),
    mockField(),
  ],
  {
    requireTitle: true,
    description: "The top of the page with the brand switch: website, app, email and invoice.",
  },
);

export const wlLooks = defineSection(
  "wlLooks",
  "White label looks",
  [
    strList("checks", { title: "Points" }),
    str("looksLabel", {
      required: true,
      description: 'Accessible name of the buttons, e.g. "Look".',
    }),
    objList(
      "looks",
      "wlLook",
      [str("key", { required: true, list: LOOKS }), str("label", req), str("note", req)],
      { required: true, min: 3, max: 3, preview: { select: { title: "label", subtitle: "note" } } },
    ),
    pauseField(),
    text("alt", { required: true, rows: 2, description: "What the browser shows." }),
    mockField(),
  ],
  { requireTitle: true, description: "The website's three looks in the academy's colour." },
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

export const wlSurfaces = defineSection(
  "wlSurfaces",
  "Where families see the brand",
  [
    objList(
      "tiles",
      "wlTile",
      [
        str("key", { required: true, list: SURFACES }),
        str("caption", req),
        text("alt", { required: true, rows: 2 }),
      ],
      {
        required: true,
        min: 4,
        max: 4,
        preview: { select: { title: "caption", subtitle: "key" } },
      },
    ),
    mockField(),
  ],
  { requireTitle: true, description: "Website, app, email and invoice in the academy's brand." },
);

export const wlApps = defineSection(
  "wlApps",
  "Brand apps and prices",
  [
    objList(
      "items",
      "wlApp",
      [
        str("key", { required: true, description: "Price book id, e.g. own_domain." }),
        iconField("icon", { required: true }),
        str("status", { list: SHIP_STATUSES }),
        str("available", { description: 'Green chip on a part that works today ("Available").' }),
        str("title", req),
        text("body", { required: true, rows: 2 }),
        str("lead", {
          required: true,
          description: "First line of its terms, from the price book.",
        }),
        strList("facts", { title: "Terms" }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "key" } } },
    ),
    obj(
      "table",
      [
        str("caption", req),
        str("corner", req),
        strList("columns", { required: true, title: "Plans" }),
        objList(
          "rows",
          "wlRow",
          [
            str("feature", req),
            objList(
              "cells",
              "wlCell",
              [str("text", req), bool("muted", { description: "A plan where it is not sold." })],
              {
                required: true,
                preview: { select: { title: "text" } },
              },
            ),
          ],
          { required: true, preview: { select: { title: "feature" } } },
        ),
      ],
      { required: true, collapsed: true, description: "The same terms by plan." },
    ),
    text("note", { rows: 2 }),
    typed("link", "linkRef"),
  ],
  { requireTitle: true, description: "Each brand add-on with its terms, then a table by plan." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  wlHero,
  wlLooks,
  wlTry,
  wlSurfaces,
  wlApps,
];
