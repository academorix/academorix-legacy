/**
 * New section types of the "addons" area (`/pricing/add-ons/<slug>`, the sixteen add-on pages) —
 * mirrors `apps/web/lib/marketing/content/schema/land/addons.ts` field for field.
 *
 * One `page` document per add-on (slug `add-on-<slug>`, path `/pricing/add-ons/<slug>`). The price
 * capsule, the "Price by plan" table and the status are written from the price book when the seed
 * is built: edit them there, not here (they are read-only in the Studio).
 */
import {
  bool,
  defineSection,
  num,
  obj,
  objList,
  RETIRED_INITIALS,
  str,
  strList,
  text,
  typed,
  PRICE_TOKEN_NOTE,
} from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

const req = { required: true };

const SLUGS = [
  "own-domain",
  "white-label",
  "email-sender",
  "whatsapp-number",
  "sms-sender",
  "store-app",
  "video-analysis",
  "payroll-wps",
  "e-signatures",
  "developer-api",
  "live-streaming",
  "ads-connector",
  "background-check",
  "showcase-studio",
  "shop",
  "workforce",
];

const FROM_BOOK = `Written from the price book when the seed is built; edit it there. ${PRICE_TOKEN_NOTE}`;

const link = (name: string, description?: string) =>
  typed(name, "linkRef", { required: true, description });

const priceCell = () =>
  objList(
    "cells",
    "aoPriceCell",
    [
      str("text", req),
      str("kind", {
        list: [
          { title: "Included (tick)", value: "yes" },
          { title: "Not sold (dash)", value: "no" },
          { title: "A price or number", value: "price" },
        ],
      }),
    ],
    { required: true, preview: { select: { title: "text", subtitle: "kind" } } },
  );

/** The fields every add-on hero has. */
export const heroFields = () => [
  str("slug", { required: true, list: SLUGS, description: "Which add-on page." }),
  str("name", { required: true, description: 'The add-on\'s name, e.g. "Payroll and WPS".' }),
  str("status", { list: SHIP_STATUSES, required: true, description: FROM_BOOK }),
  str("chip", { required: true, description: '"Add-on".' }),
  str("built", { required: true, description: '"Add-on · built by Academorix".' }),
  link("back", '"All add-ons".'),
  text("body", { required: true, rows: 2, description: "The one-line promise." }),
  obj(
    "capsule",
    [
      str("lead", { required: true, description: "The big figure or word." }),
      str("leadNote", {
        description: "What follows the figure. Empty when the figure stands alone.",
      }),
      strList("lines", { title: "Lines beside the figure" }),
    ],
    { required: true, collapsed: true, description: FROM_BOOK },
  ),
  typed("action", "ctaLink", {
    description: "Live add-on: the page's one lime action (Book a demo). Empty on a Coming add-on.",
  }),
  link("all", '"See all add-ons".'),
  obj(
    "notify",
    [
      str("button", req),
      str("title", req),
      text("body", { required: true, rows: 2 }),
      str("label", req),
      str("placeholder", req),
      str("submit", req),
      str("doneTitle", req),
      str("done", { required: true, description: "{email}: the address." }),
      str("invalid", req),
      str("retry", req),
      str("sending", { required: true, description: "For assistive technology." }),
      str("close", req),
      str("list", {
        required: true,
        list: [
          { title: "Add-on: own-domain", value: "addon-own-domain" },
          { title: "Add-on: white-label", value: "addon-white-label" },
          { title: "Add-on: email-sender", value: "addon-email-sender" },
          { title: "Add-on: whatsapp-number", value: "addon-whatsapp-number" },
          { title: "Add-on: sms-sender", value: "addon-sms-sender" },
          { title: "Add-on: store-app", value: "addon-store-app" },
          { title: "Add-on: video-analysis", value: "addon-video-analysis" },
          { title: "Add-on: payroll-wps", value: "addon-payroll-wps" },
          { title: "Add-on: e-signatures", value: "addon-e-signatures" },
          { title: "Add-on: developer-api", value: "addon-developer-api" },
          { title: "Add-on: live-streaming", value: "addon-live-streaming" },
          { title: "Add-on: ads-connector", value: "addon-ads-connector" },
          { title: "Add-on: background-check", value: "addon-background-check" },
          { title: "Add-on: showcase-studio", value: "addon-showcase-studio" },
          { title: "Add-on: shop", value: "addon-shop" },
          { title: "Add-on: operations", value: "addon-operations" },
          { title: "Releases", value: "releases" },
          { title: "Academy letter", value: "letter" },
        ],
      }),
    ],
    {
      collapsed: true,
      description: "A Coming add-on: the words of the Tell me when it is ready dialog.",
    },
  ),
  str("comingNote", { description: "Coming: one line under the capsule." }),
  obj(
    "subnav",
    [
      str("label", req),
      str("overview", req),
      str("need", req),
      str("pricing", req),
      str("questions", req),
    ],
    {
      required: true,
      collapsed: true,
      description: "The page navigation that takes the header's place on scroll.",
    },
  ),
];

export const addOnHero = defineSection("addOnHero", "Add-on hero", heroFields(), {
  requireTitle: true,
  description: "The generic add-on hero: words and price capsule. A page's own hero replaces it.",
});

const payslipFields = () => [
  str("name", req),
  str("role", req),
  str("net", req),
  str("period", req),
  objList(
    "lines",
    "aoPayslipLine",
    [str("label", req), str("value", req), bool("total", { title: "Total line" })],
    { required: true, preview: { select: { title: "label", subtitle: "value" } } },
  ),
  str("bank", { required: true, description: "Masked: the last four digits only." }),
  str("mol", { required: true, description: "Masked: the last four digits only." }),
];

export const aoPayrollHero = defineSection(
  "aoPayrollHero",
  "Payroll and WPS hero",
  [
    ...heroFields(),
    objList("payslips", "aoPayslip", payslipFields(), {
      required: true,
      min: 4,
      preview: { select: { title: "name", subtitle: "net" } },
    }),
    obj("stamp", [str("title", req), num("people", { required: true }), str("text", req)], {
      required: true,
      collapsed: true,
    }),
    text("alt", { required: true, rows: 3, description: "What the fan shows." }),
  ],
  { requireTitle: true, description: "Payroll and WPS: a fan of four payslips and the WPS stamp." },
);

export const aoPayrollRun = defineSection(
  "aoPayrollRun",
  "Payroll and WPS pay run",
  [
    str("label", req),
    obj(
      "run",
      [
        str("id", req),
        str("title", req),
        num("people", { required: true }),
        str("peopleWord", req),
        str("net", req),
        str("netWord", req),
        str("bankLine", { required: true, description: "Masked." }),
        str("payslip", req),
      ],
      { required: true, collapsed: true },
    ),
    objList(
      "moves",
      "aoRunMove",
      [
        str("step", req),
        str("move", req),
        str("who", req),
        text("text", { required: true, rows: 2 }),
      ],
      { required: true, min: 4, preview: { select: { title: "step", subtitle: "who" } } },
    ),
    obj(
      "audit",
      [
        str("title", req),
        str("meta", req),
        str("fileLabel", req),
        str("file", req),
        str("reasonLabel", req),
        str("reason", req),
        text("note", { required: true, rows: 2 }),
      ],
      { required: true, collapsed: true },
    ),
    text("alt", { required: true, rows: 2 }),
    text("auditAlt", { required: true, rows: 2 }),
  ],
  { requireTitle: true, description: "Payroll and WPS: one pay run card rides four moves." },
);

export const aoPayrollLedger = defineSection(
  "aoPayrollLedger",
  "Payroll and WPS ledger",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    strList("checks", { title: "Points" }),
    obj(
      "columns",
      [
        str("person", req),
        str("base", req),
        str("session", req),
        str("deductions", req),
        str("net", req),
        str("bank", req),
      ],
      { required: true, collapsed: true },
    ),
    objList(
      "rows",
      "aoLedgerRow",
      [
        str("initials", RETIRED_INITIALS),
        str("name", req),
        str("role", req),
        str("base", req),
        str("session", req),
        str("sessionNote"),
        str("deductions", req),
        str("net", req),
        str("bank", req),
        str("mol", req),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "net" } } },
    ),
    obj(
      "total",
      [
        str("label", req),
        str("note", req),
        str("deductions", req),
        str("net", req),
        str("gross", req),
      ],
      { required: true, collapsed: true },
    ),
    objList(
      "runs",
      "aoRun",
      [str("id", req), str("paid", req), str("net", req), str("period", req), str("file", req)],
      { required: true, preview: { select: { title: "id", subtitle: "paid" } } },
    ),
    text("alt", { required: true, rows: 2 }),
  ],
  { requireTitle: true, description: "Payroll and WPS: the November ledger and earlier runs." },
);

export const addOnFeatures = defineSection(
  "addOnFeatures",
  "Add-on features",
  [
    objList(
      "items",
      "aoFeature",
      [
        str("label", req),
        str("title", req),
        str("titleMark"),
        text("body", { required: true, rows: 3 }),
        strList("points", { title: "Points" }),
        str("caption"),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "label" } } },
    ),
  ],
  {
    requireTitle: true,
    description: "The words of an add-on page whose own sections are not drawn yet.",
  },
);

export const addOnNeeds = defineSection(
  "addOnNeeds",
  "Add-on: what you need",
  [
    str("label", req),
    obj(
      "plan",
      [str("title", req), text("text", { required: true, rows: 3, description: PRICE_TOKEN_NOTE })],
      {
        required: true,
        collapsed: true,
      },
    ),
    strList("plans", { title: "Plans (chips)", description: FROM_BOOK }),
    obj(
      "steps",
      [
        str("title", req),
        objList("items", "aoStep", [str("title", req), text("text", { required: true, rows: 2 })], {
          required: true,
          preview: { select: { title: "title", subtitle: "text" } },
        }),
      ],
      { collapsed: true },
    ),
    obj(
      "third",
      [
        str("title", req),
        objList("rows", "aoWho", [str("what", req), text("who", { required: true, rows: 2 })], {
          required: true,
          preview: { select: { title: "what", subtitle: "who" } },
        }),
      ],
      { collapsed: true, description: "Who can see what." },
    ),
  ],
  { requireTitle: true, description: "What you need: the plan, the steps, who can see what." },
);

export const addOnPricing = defineSection(
  "addOnPricing",
  "Add-on: price by plan",
  [
    str("label", req),
    obj(
      "table",
      [
        str("caption", req),
        str("corner", req),
        strList("columns", { required: true, title: "Plans" }),
        objList("rows", "aoPriceRow", [str("label", req), priceCell()], {
          required: true,
          preview: { select: { title: "label" } },
        }),
        str("note", req),
      ],
      { required: true, collapsed: true, description: FROM_BOOK },
    ),
  ],
  { requireTitle: true, description: "Price by plan, from the price book." },
);

export const addOnQuestions = defineSection(
  "addOnQuestions",
  "Add-on: questions",
  [
    str("label", req),
    objList(
      "items",
      "aoQuestion",
      [str("q", req), text("a", { description: PRICE_TOKEN_NOTE, required: true, rows: 3 })],
      {
        required: true,
        preview: { select: { title: "q", subtitle: "a" } },
      },
    ),
  ],
  { requireTitle: true, description: "The add-on's questions and answers." },
);

export const addOnRelated = defineSection(
  "addOnRelated",
  "Add-on: related add-ons",
  [
    link("all"),
    str("how", { required: true, description: '"How it works".' }),
    objList(
      "items",
      "aoRelated",
      [
        str("slug", { required: true, list: SLUGS }),
        str("name", req),
        text("body", { required: true, rows: 2 }),
        str("status", { list: SHIP_STATUSES, required: true, description: FROM_BOOK }),
        str("price", { required: true, description: FROM_BOOK }),
        str("needs"),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "price" } } },
    ),
  ],
  { requireTitle: true, description: "Other add-ons, one card each." },
);

/* ─── developer-api, live-streaming, ads-connector, background-check ───────────────────────── */

const TONES = [
  { title: "Good (green, a tick)", value: "ok" },
  { title: "Careful (amber)", value: "warn" },
  { title: "Bad (red)", value: "bad" },
  { title: "Neutral", value: "none" },
];

/** A state drawn in a mock screen: its word and its tone. */
const toneObj = (name: string, o: { required?: boolean } = {}) =>
  obj(name, [str("text", req), str("tone", { list: TONES })], { collapsed: true, ...o });

const credCell = (name: string) =>
  obj(
    name,
    [
      str("text", req),
      str("tone", { list: TONES }),
      str("note"),
      str("extra"),
      str("action", { description: "A small button beside it (Renew, Add)." }),
    ],
    { required: true, collapsed: true },
  );

export const aoDevApiHero = defineSection(
  "aoDevApiHero",
  "Developer API hero",
  [
    ...heroFields(),
    obj(
      "window",
      [
        str("tab", req),
        str("path", req),
        str("send", req),
        objList(
          "request",
          "aoDxLine",
          [
            str("verb", { description: "The HTTP method, coloured." }),
            str("key", { description: "A header name, muted." }),
            str("text", req),
          ],
          { required: true, preview: { select: { title: "text", subtitle: "verb" } } },
        ),
        str("responseLabel", req),
        str("status", req),
        num("ms", { required: true }),
        str("msUnit", req),
        strList("body", { required: true, title: "Response lines" }),
        str("never", req),
        str("hookLabel", req),
        str("event", req),
        str("from", req),
        str("fromNote", req),
        str("system", req),
        str("host", req),
        str("answer", req),
        objList("log", "aoDxLog", [str("time", req), str("event", req), str("result", req)], {
          required: true,
          preview: { select: { title: "event", subtitle: "result" } },
        }),
      ],
      { required: true, collapsed: true },
    ),
    text("alt", { required: true, rows: 3 }),
  ],
  { requireTitle: true, description: "Developer API: an editor, a terminal and a signed webhook." },
);

export const aoDevApiKeys = defineSection(
  "aoDevApiKeys",
  "Developer API keys",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    strList("points", { required: true }),
    obj(
      "keys",
      [
        str("title", req),
        str("create", req),
        objList(
          "items",
          "aoDxKey",
          [
            str("name", req),
            str("value", { required: true, description: "Always masked." }),
            toneObj("state", { required: true }),
            str("access", req),
            str("lastUsed", req),
            bool("selected"),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "value" } } },
        ),
        obj(
          "made",
          [
            str("title", req),
            str("name", req),
            str("value", { required: true, description: "Always masked." }),
            str("copy", req),
            str("area", req),
            str("note", req),
          ],
          { required: true, collapsed: true },
        ),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "calls",
      [
        str("title", req),
        str("chip", req),
        obj(
          "columns",
          [str("method", req), str("endpoint", req), str("needs", req), str("key", req)],
          { required: true, collapsed: true },
        ),
        objList(
          "rows",
          "aoDxCall",
          [
            str("method", req),
            bool("write", { title: "A write call" }),
            str("path", req),
            str("needs", req),
            toneObj("key", { required: true }),
          ],
          { required: true, preview: { select: { title: "path", subtitle: "method" } } },
        ),
        str("setTitle", req),
        objList(
          "scopes",
          "aoDxScope",
          [
            str("area", req),
            num("level", { required: true, description: "Index into the levels list." }),
          ],
          { required: true, preview: { select: { title: "area" } } },
        ),
        text("notice", { required: true, rows: 2 }),
      ],
      { required: true, collapsed: true },
    ),
    strList("levels", { required: true, title: "Access levels (none, read, read and write)" }),
    text("alt", { required: true, rows: 3 }),
    text("callsAlt", { required: true, rows: 3 }),
  ],
  { requireTitle: true, description: "Developer API: the key list and what a key can call." },
);

export const aoDevApiWebhooks = defineSection(
  "aoDevApiWebhooks",
  "Developer API webhooks",
  [
    str("label", req),
    text("body", { required: true, rows: 2 }),
    obj("columns", [str("event", req), str("attempts", req), str("state", req)], {
      required: true,
      collapsed: true,
    }),
    objList(
      "rows",
      "aoDxHook",
      [
        str("event", req),
        str("meta", req),
        strList("attempts", {
          required: true,
          title: "Eight attempts (ok, warn, bad or none)",
          list: TONES,
        }),
        toneObj("state", { required: true }),
        str("replay", { description: "The button, where a failed delivery can be replayed." }),
      ],
      { required: true, preview: { select: { title: "event", subtitle: "meta" } } },
    ),
    objList("stats", "aoDxStat", [str("big", req), str("text", req)], {
      required: true,
      preview: { select: { title: "big", subtitle: "text" } },
    }),
    text("alt", { required: true, rows: 3 }),
  ],
  {
    requireTitle: true,
    description: "Developer API: a delivery rail of eight attempts per event.",
  },
);

export const aoDevApiRequests = defineSection(
  "aoDevApiRequests",
  "Developer API requests",
  [
    str("label", req),
    text("body", { required: true, rows: 2 }),
    strList("points", { required: true }),
    obj(
      "log",
      [
        str("title", req),
        str("count", req),
        obj(
          "columns",
          [str("time", req), str("request", req), str("answer", req), str("took", req)],
          { required: true, collapsed: true },
        ),
        objList(
          "rows",
          "aoDxReq",
          [
            str("time", req),
            str("request", req),
            str("key", req),
            toneObj("answer", { required: true }),
            str("took", req),
          ],
          { required: true, preview: { select: { title: "request", subtitle: "time" } } },
        ),
      ],
      { required: true, collapsed: true },
    ),
    obj("answer", [str("title", req), strList("lines", { required: true }), str("note", req)], {
      required: true,
      collapsed: true,
    }),
    obj(
      "meter",
      [
        str("title", req),
        str("big", req),
        str("text", req),
        strList("marks", { required: true, title: "Marks (80%, 100%)" }),
        str("note", req),
        num("percent", { required: true }),
      ],
      { required: true, collapsed: true },
    ),
    text("logAlt", { required: true, rows: 3 }),
    text("answerAlt", { required: true, rows: 2 }),
    text("meterAlt", { required: true, rows: 2 }),
  ],
  {
    requireTitle: true,
    description: "Developer API: the request log, the masked answer, the meter.",
  },
);

export const aoLiveHero = defineSection(
  "aoLiveHero",
  "Live streaming hero",
  [
    ...heroFields(),
    obj(
      "player",
      [
        str("status", req),
        str("title", req),
        obj("views", [num("count", { required: true }), str("label", req)], {
          required: true,
          collapsed: true,
        }),
        str("time", req),
        str("total", req),
        str("chip", req),
        str("play", req),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "rail",
      [
        str("title", req),
        str("sub", req),
        objList(
          "messages",
          "aoLsMessage",
          [
            str("initials", RETIRED_INITIALS),
            str("name", req),
            str("role"),
            text("text", { required: true, rows: 2 }),
            str("held", { description: "The moderator chip, where the message is held." }),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "text" } } },
        ),
        str("placeholder", req),
        strList("reactions", { required: true, title: "Reaction button names" }),
      ],
      { required: true, collapsed: true },
    ),
    str("caption", req),
    text("alt", { required: true, rows: 3 }),
    text("railAlt", { required: true, rows: 3 }),
  ],
  {
    requireTitle: true,
    description: "Live streaming: a framed player and the families-only rail.",
  },
);

export const aoLiveWatch = defineSection(
  "aoLiveWatch",
  "Live streaming: who can watch",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    objList(
      "facts",
      "aoLsFact",
      [
        str("icon", {
          required: true,
          list: [
            { title: "Streams", value: "streams" },
            { title: "Replays", value: "replays" },
            { title: "Comments", value: "comments" },
            { title: "Report", value: "report" },
          ],
        }),
        str("title", req),
        text("text", { required: true, rows: 2 }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "text" } } },
    ),
    obj(
      "gate",
      [
        str("title", req),
        str("caption", req),
        objList(
          "rows",
          "aoLsGate",
          [
            str("who", req),
            strList("people", { title: "Initials shown" }),
            str("title", req),
            str("sub", req),
            bool("allowed", { required: true }),
            str("state", req),
          ],
          { required: true, preview: { select: { title: "title", subtitle: "state" } } },
        ),
      ],
      { required: true, collapsed: true },
    ),
    text("alt", { required: true, rows: 3 }),
  ],
  { requireTitle: true, description: "Live streaming: the gate and the rules." },
);

export const aoLiveReplays = defineSection(
  "aoLiveReplays",
  "Live streaming: replays",
  [
    str("label", req),
    text("body", { required: true, rows: 2 }),
    obj("shelf", [str("region", req), str("previous", req), str("next", req)], {
      required: true,
      collapsed: true,
    }),
    objList(
      "cards",
      "aoLsReplay",
      [
        str("title", req),
        str("when", req),
        str("note", req),
        str("length", req),
        str("badge", req),
        bool("review", { title: "Paused for review" }),
        str("thumb", {
          required: true,
          list: [
            { title: "Pitch", value: "pitch" },
            { title: "Training", value: "training" },
            { title: "Pool", value: "pool" },
          ],
        }),
        num("progress", { required: true, description: "0 to 100: how long until it is deleted." }),
        str("alt", req),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "note" } } },
    ),
    text("note", { required: true, rows: 2 }),
  ],
  { requireTitle: true, description: "Live streaming: the replay shelf." },
);

export const aoAdsHero = defineSection(
  "aoAdsHero",
  "Ads connector hero",
  [
    ...heroFields(),
    obj(
      "boost",
      [
        str("title", req),
        str("crumb", req),
        strList("steps", { title: "The flow's steps" }),
        num("current", { required: true }),
        str("question", req),
        obj("area", [str("title", req), str("note", req)], { required: true }),
        obj("lock", [str("title", req), str("note", req), str("chip", req)], { required: true }),
        obj(
          "ad",
          [
            str("academy", req),
            str("sponsored", req),
            text("text", { required: true, rows: 2 }),
            str("host", req),
            str("headline", req),
            str("cta", req),
          ],
          { required: true, collapsed: true },
        ),
        text("caption", { required: true, rows: 2 }),
      ],
      { required: true, collapsed: true },
    ),
    text("alt", { required: true, rows: 3 }),
  ],
  {
    requireTitle: true,
    description: "Ads connector: the New boost drawer at its audience step beside the advert.",
  },
);

export const aoAdsSteps = defineSection(
  "aoAdsSteps",
  "Ads connector: how a boost works",
  [
    str("label", req),
    text("body", { rows: 3 }),
    objList("steps", "aoAdStep", [str("title", req), text("text", { required: true, rows: 2 })], {
      required: true,
      min: 4,
      preview: { select: { title: "title" } },
    }),
    obj("connect", [str("name", req), str("sub", req), str("chip", req), str("line", req)], {
      required: true,
      collapsed: true,
    }),
    obj("promote", [str("question", req), strList("options", { title: "Options" })], {
      required: true,
      collapsed: true,
    }),
    obj(
      "consent",
      [
        str("title", req),
        objList(
          "rows",
          "aoAdConsentRow",
          [str("name", req), str("state", req), bool("ok", { required: true })],
          { required: true, preview: { select: { title: "name", subtitle: "state" } } },
        ),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "results",
      [
        str("name", req),
        str("chip", req),
        objList("stats", "aoAdStat", [str("label", req), str("value", req)], {
          required: true,
          preview: { select: { title: "label", subtitle: "value" } },
        }),
      ],
      { required: true, collapsed: true },
    ),
  ],
  { requireTitle: true, description: "Ads connector: four steps, each with its small live part." },
);

export const aoAdsChannels = defineSection(
  "aoAdsChannels",
  "Ads connector: works with",
  [
    str("label", req),
    text("body", { rows: 3 }),
    obj("meta", [str("name", req), str("text", req), str("note", req)], {
      required: true,
      collapsed: true,
    }),
    obj(
      "others",
      [
        str("title", req),
        objList("items", "aoAdChannel", [str("name", req), str("chip", req)], {
          required: true,
          preview: { select: { title: "name", subtitle: "chip" } },
        }),
        str("note", req),
      ],
      { required: true, collapsed: true },
    ),
  ],
  { requireTitle: true, description: "Ads connector: Meta today; the other channels as Coming." },
);

export const aoAdsMoney = defineSection(
  "aoAdsMoney",
  "Ads connector: your money",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    obj("academy", [str("title", req), str("text", req)], { required: true }),
    objList("lines", "aoAdMoneyLine", [str("title", req), str("text", req)], {
      required: true,
      preview: { select: { title: "title", subtitle: "text" } },
    }),
    obj("payee", [str("title", req), str("text", req)], { required: true }),
    obj("never", [str("title", req), str("text", req)], { required: true }),
    text("alt", { required: true, rows: 3 }),
  ],
  {
    requireTitle: true,
    description: "Ads connector: who pays whom; Academorix never holds ad money.",
  },
);

export const aoAdsLeaves = defineSection(
  "aoAdsLeaves",
  "Ads connector: what leaves",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    obj(
      "sent",
      [
        str("tag", req),
        str("title", req),
        objList(
          "items",
          "aoAdSent",
          [str("title", req), text("text", { required: true, rows: 2 }), str("code")],
          { required: true, preview: { select: { title: "title", subtitle: "code" } } },
        ),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "never",
      [
        str("tag", req),
        str("title", req),
        objList(
          "items",
          "aoAdNever",
          [str("title", req), text("text", { required: true, rows: 2 })],
          {
            required: true,
            preview: { select: { title: "title", subtitle: "text" } },
          },
        ),
      ],
      { required: true, collapsed: true },
    ),
    obj("extra", [str("title", req), text("text", { required: true, rows: 3 })], {
      required: true,
      collapsed: true,
    }),
    str("sentAlt", req),
    str("neverAlt", req),
  ],
  { requireTitle: true, description: "Ads connector: what is sent and what never is." },
);

export const aoAdsConsent = defineSection(
  "aoAdsConsent",
  "Ads connector: consent",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    str("tag", req),
    text("quote", { required: true, rows: 5 }),
    text("source", { required: true, rows: 3 }),
  ],
  {
    requireTitle: true,
    description: "Ads connector: the wording an adult reads, on the lime stage.",
  },
);

export const aoBgHero = defineSection(
  "aoBgHero",
  "Background check hero",
  [
    ...heroFields(),
    obj(
      "card",
      [
        str("title", req),
        str("sub", req),
        str("initials", RETIRED_INITIALS),
        str("person", req),
        str("role", req),
        str("statusLabel", req),
        str("referenceLabel", req),
        obj("front", [str("status", req), str("reference", req)], {
          required: true,
          collapsed: true,
        }),
        obj("back", [str("status", req), str("valid", req), str("reference", req)], {
          required: true,
          collapsed: true,
        }),
      ],
      { required: true, collapsed: true },
    ),
    objList("timeline", "aoBgPoint", [str("title", req), str("text", req)], {
      required: true,
      min: 3,
      preview: { select: { title: "title", subtitle: "text" } },
    }),
    text("alt", { required: true, rows: 3 }),
  ],
  { requireTitle: true, description: "Background check: a credential card turns to Clear." },
);

export const aoBgCredentials = defineSection(
  "aoBgCredentials",
  "Background check: credentials",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    objList(
      "stats",
      "aoBgStat",
      [
        str("n", req),
        str("label", req),
        str("text", req),
        str("tone", {
          required: true,
          list: [
            { title: "Plain", value: "plain" },
            { title: "Good", value: "ok" },
            { title: "Careful", value: "warn" },
            { title: "Bad", value: "bad" },
          ],
        }),
      ],
      { required: true, preview: { select: { title: "n", subtitle: "label" } } },
    ),
    obj(
      "columns",
      [str("person", req), str("check", req), str("licence", req), str("firstAid", req)],
      { required: true, collapsed: true },
    ),
    objList(
      "rows",
      "aoBgRow",
      [
        str("initials", RETIRED_INITIALS),
        str("name", req),
        str("role", req),
        str("flag", { description: "Can't be assigned." }),
        bool("selected"),
        credCell("check"),
        credCell("licence"),
        credCell("firstAid"),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "role" } } },
    ),
    obj(
      "reminder",
      [str("title", req), text("text", { required: true, rows: 2 }), str("action", req)],
      {
        required: true,
        collapsed: true,
      },
    ),
    obj("keeps", [str("label", req), str("last4", req), str("text", req)], {
      required: true,
      collapsed: true,
    }),
    obj("stays", [str("label", req), str("text", req)], { required: true, collapsed: true }),
    text("alt", { required: true, rows: 3 }),
  ],
  { requireTitle: true, description: "Background check: the credentials list on a Night stage." },
);

export const aoBgPrivacy = defineSection(
  "aoBgPrivacy",
  "Background check: privacy",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    obj("field", [str("label", req), str("last4", req), str("note", req)], {
      required: true,
      collapsed: true,
    }),
    str("everywhere", req),
    obj(
      "who",
      [
        str("title", req),
        objList("rows", "aoBgWho", [str("what", req), str("who", req)], {
          required: true,
          preview: { select: { title: "what", subtitle: "who" } },
        }),
      ],
      { required: true, collapsed: true },
    ),
    text("alt", { required: true, rows: 2 }),
  ],
  {
    requireTitle: true,
    description: "Background check: only the last four of a reference are kept.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  addOnHero,
  aoPayrollHero,
  aoPayrollRun,
  aoPayrollLedger,
  addOnFeatures,
  addOnNeeds,
  addOnPricing,
  addOnQuestions,
  addOnRelated,
  aoDevApiHero,
  aoDevApiKeys,
  aoDevApiWebhooks,
  aoDevApiRequests,
  aoLiveHero,
  aoLiveWatch,
  aoLiveReplays,
  aoAdsHero,
  aoAdsSteps,
  aoAdsChannels,
  aoAdsMoney,
  aoAdsLeaves,
  aoAdsConsent,
  aoBgHero,
  aoBgCredentials,
  aoBgPrivacy,
];
