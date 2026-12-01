/**
 * Section types of four add-on pages (sms-sender, store-app, video-analysis, e-signatures): mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/addons-b.constant.ts` field for field. Registered from
 * `./index.ts`. Every word of the drawings is a field; prices are never here (the capsule and the
 * price table are written from the price book).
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
} from "#constants/schema-types/helpers.constant";
import { heroFields } from "./addons.constant";

const req = { required: true };
const alt = (name = "alt") => text(name, { required: true, rows: 2 });

/* ─── sms-sender ──────────────────────────────────────────────────────────────────────────── */

export const aoSmsHero = defineSection(
  "aoSmsHero",
  "SMS sender hero",
  [
    ...heroFields(),
    obj("clock", [str("time", req), str("date", req)], { required: true }),
    objList(
      "notices",
      "aoSmsNotice",
      [
        str("number", {
          required: true,
          description: 'The long number it first shows ("+971 50 123 4567").',
        }),
        str("sender", { required: true, description: 'The name it changes to ("ELITESPORT").' }),
        str("when", req),
        text("text", { required: true, rows: 2 }),
      ],
      {
        required: true,
        min: 4,
        max: 4,
        preview: { select: { title: "sender", subtitle: "text" } },
      },
    ),
    alt(),
  ],
  {
    requireTitle: true,
    description: "SMS sender name: a phone lock screen where four texts change sender.",
  },
);

export const aoSmsRequest = defineSection(
  "aoSmsRequest",
  "SMS sender: ask and track",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    obj("name", [str("letters", req), num("total", req), str("caption", req), alt()], {
      required: true,
      collapsed: true,
    }),
    obj(
      "providers",
      [
        str("label", req),
        objList(
          "items",
          "aoSmsProvider",
          [
            str("name", req),
            str("note", req),
            str("tag"),
            bool("on", { title: "Used for this request" }),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "note" } } },
        ),
        text("note", { required: true, rows: 3 }),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "track",
      [
        str("title", req),
        str("meta", req),
        str("status", req),
        strList("phases", {
          required: true,
          min: 3,
          max: 3,
          title: "Three phase words over the five steps",
        }),
        objList(
          "steps",
          "aoSmsStep",
          [
            str("title", req),
            text("text", { required: true, rows: 2 }),
            str("state", {
              required: true,
              list: [
                { title: "Done", value: "done" },
                { title: "Now", value: "now" },
                { title: "To do", value: "todo" },
              ],
            }),
          ],
          {
            required: true,
            min: 5,
            max: 5,
            preview: { select: { title: "title", subtitle: "state" } },
          },
        ),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
    objList("facts", "aoSmsFact", [str("title", req), text("text", { required: true, rows: 3 })], {
      required: true,
      preview: { select: { title: "title", subtitle: "text" } },
    }),
  ],
  {
    requireTitle: true,
    description: "SMS sender: the name as letter cells, two providers, the request track.",
  },
);

/* ─── store-app ───────────────────────────────────────────────────────────────────────────── */

export const aoStoreHero = defineSection(
  "aoStoreHero",
  "Store app hero",
  [
    ...heroFields(),
    obj(
      "home",
      [
        str("time", req),
        str("own", { required: true, description: "The name under the academy's own icon." }),
        objList("apps", "aoStoreApp", [str("label", req), str("icon", req)], {
          required: true,
          preview: { select: { title: "label", subtitle: "icon" } },
        }),
        strList("dock", { required: true, title: "Dock icons" }),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "listing",
      [
        str("preview", req),
        str("name", req),
        str("by", req),
        str("line", req),
        str("get", req),
        objList("facts", "aoStoreFact", [str("label", req), str("value", req)], {
          required: true,
          preview: { select: { title: "label", subtitle: "value" } },
        }),
        objList(
          "shots",
          "aoStoreShot",
          [
            str("title", req),
            str("kind", {
              required: true,
              list: [
                { title: "Today", value: "today" },
                { title: "Fees", value: "fees" },
                { title: "News", value: "news" },
              ],
            }),
            str("amount"),
          ],
          { required: true, preview: { select: { title: "title", subtitle: "kind" } } },
        ),
        text("text", { required: true, rows: 3 }),
      ],
      { required: true, collapsed: true },
    ),
    alt(),
    alt("listingAlt"),
  ],
  { requireTitle: true, description: "Store app: the academy's icon lands on a home screen." },
);

export const aoStoreStands = defineSection(
  "aoStoreStands",
  "Store app: where it stands",
  [
    str("label", req),
    str("example", req),
    objList(
      "steps",
      "aoStoreStep",
      [
        str("title", req),
        text("text", { required: true, rows: 3 }),
        str("chip", req),
        str("state", {
          required: true,
          list: [
            { title: "Done", value: "done" },
            { title: "Now", value: "now" },
            { title: "Next", value: "next" },
          ],
        }),
      ],
      {
        required: true,
        min: 5,
        max: 5,
        preview: { select: { title: "title", subtitle: "state" } },
      },
    ),
    strList("notes", { required: true, multiline: true }),
    alt(),
  ],
  {
    requireTitle: true,
    description: "Store app: five steps and no dates, for an example academy.",
  },
);

export const aoStoreListing = defineSection(
  "aoStoreListing",
  "Store app: the listing in two languages",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    objList(
      "texts",
      "aoStoreText",
      [
        str("lang", {
          required: true,
          list: [
            { title: "English", value: "en" },
            { title: "Arabic", value: "ar" },
          ],
        }),
        str("dir", {
          required: true,
          list: [
            { title: "Left to right", value: "ltr" },
            { title: "Right to left", value: "rtl" },
          ],
        }),
        str("chip", req),
        str("name", req),
        str("sub", req),
        objList(
          "fields",
          "aoStoreField",
          [str("label", req), text("value", { required: true, rows: 3 })],
          {
            required: true,
            preview: { select: { title: "label", subtitle: "value" } },
          },
        ),
      ],
      { required: true, min: 2, max: 2, preview: { select: { title: "name", subtitle: "lang" } } },
    ),
  ],
  {
    requireTitle: true,
    description: "Store app: the store texts in English and Arabic side by side.",
  },
);

/* ─── video-analysis ──────────────────────────────────────────────────────────────────────── */

const markFields = () => [
  str("at", { required: true, description: 'Time in the footage ("6:20").' }),
  num("pct", { required: true, description: "Position along the footage, 0 to 100." }),
  str("state", {
    required: true,
    list: [
      { title: "Confirmed by a coach", value: "ok" },
      { title: "Waiting for a coach", value: "wait" },
    ],
  }),
  bool("selected"),
];

export const aoVideoHero = defineSection(
  "aoVideoHero",
  "Video analysis hero",
  [
    ...heroFields(),
    obj(
      "hud",
      [
        str("label", req),
        str("tag", req),
        str("match", req),
        objList("stats", "aoVideoStat", [str("label", req), str("value", req), str("unit")], {
          required: true,
          min: 3,
          max: 3,
          preview: { select: { title: "label", subtitle: "value" } },
        }),
        text("note", { required: true, rows: 2 }),
      ],
      { required: true, collapsed: true },
    ),
    objList(
      "events",
      "aoVideoEvent",
      [
        str("label", req),
        str("kind", {
          required: true,
          list: [
            { title: "Sprint", value: "sprint" },
            { title: "Press", value: "press" },
            { title: "Shot", value: "shot" },
          ],
        }),
      ],
      { required: true, min: 3, max: 3, preview: { select: { title: "label", subtitle: "kind" } } },
    ),
    alt(),
  ],
  {
    requireTitle: true,
    description: "Video analysis: tracked dots run one play on a night pitch.",
  },
);

export const aoVideoCheck = defineSection(
  "aoVideoCheck",
  "Video analysis: the timeline and approval",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    obj(
      "card",
      [
        str("title", req),
        str("meta", req),
        str("sportsLabel", {
          required: true,
          description: "Screen-reader name of the sport switch.",
        }),
        objList(
          "sports",
          "aoVideoSport",
          [
            str("key", {
              required: true,
              list: [
                { title: "Football", value: "football" },
                { title: "Basketball", value: "basketball" },
              ],
            }),
            str("tab", req),
          ],
          {
            required: true,
            min: 2,
            max: 2,
            preview: { select: { title: "tab", subtitle: "key" } },
          },
        ),
        objList("ruler", "aoVideoRuler", [str("label", req), num("pct", req)], {
          required: true,
          preview: { select: { title: "label" } },
        }),
        objList(
          "lanes",
          "aoVideoLane",
          [
            str("label", req),
            str("kind", {
              required: true,
              list: [
                { title: "Footage", value: "footage" },
                { title: "Shots", value: "shots" },
                { title: "Sprints", value: "sprints" },
                { title: "Press", value: "press" },
              ],
            }),
            objList("marks", "aoVideoMark", markFields(), {
              preview: { select: { title: "at", subtitle: "state" } },
            }),
          ],
          { required: true, preview: { select: { title: "label", subtitle: "kind" } } },
        ),
        obj("legend", [str("ok", req), str("wait", req)], { required: true }),
        obj("selected", [str("title", req), str("football", req), str("basketball", req)], {
          required: true,
        }),
        objList(
          "steps",
          "aoVideoStep",
          [
            obj("title", [str("football", req), str("basketball", req)], { required: true }),
            text("text", { rows: 3 }),
            str("found"),
            objList(
              "shirts",
              "aoVideoShirt",
              [
                str("n", req),
                str("state", {
                  required: true,
                  list: [
                    { title: "Confirmed", value: "on" },
                    { title: "To confirm", value: "q" },
                    { title: "No consent", value: "off" },
                  ],
                }),
              ],
              { preview: { select: { title: "n", subtitle: "state" } } },
            ),
            str("shirtsNote"),
            obj("coach", [str("initials", RETIRED_INITIALS), str("name", req), str("role", req)]),
            str("action"),
            obj("card", [
              str("title", req),
              str("tag", req),
              objList("rows", "aoVideoRow", [str("label", req), str("value", req)], {
                required: true,
                preview: { select: { title: "label", subtitle: "value" } },
              }),
            ]),
            str("foot"),
          ],
          { required: true, min: 3, max: 3 },
        ),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
  ],
  {
    requireTitle: true,
    description: "Video analysis: the clip timeline, a Football / Basketball switch, three steps.",
  },
);

export const aoVideoShare = defineSection(
  "aoVideoShare",
  "Video analysis: upload and share",
  [
    str("label", req),
    objList(
      "columns",
      "aoVideoColumn",
      [
        str("label", req),
        str("title", req),
        str("titleMark"),
        text("body", { required: true, rows: 3 }),
        strList("points", { required: true, multiline: true }),
        obj(
          "shot",
          [
            str("src", req),
            num("width", req),
            num("height", req),
            text("alt", { required: true, rows: 2 }),
            str("caption", req),
            obj("phone", [str("src", req), num("width", req), num("height", req)], {
              description: "The same screen drawn narrow, for a phone.",
            }),
          ],
          { required: true, collapsed: true },
        ),
      ],
      {
        required: true,
        min: 2,
        max: 2,
        preview: { select: { title: "title", subtitle: "label" } },
      },
    ),
  ],
  { description: "Video analysis: the lime stage with Upload and Share side by side." },
);

/* ─── e-signatures ────────────────────────────────────────────────────────────────────────── */

export const aoSignHero = defineSection(
  "aoSignHero",
  "E-signatures hero",
  [
    ...heroFields(),
    obj(
      "doc",
      [
        str("academy", req),
        str("kind", req),
        str("title", req),
        text("body", { required: true, rows: 3 }),
        str("agree", req),
        str("signedBy", req),
        str("fingerprintLabel", req),
        str("fingerprint", req),
        obj("seal", [str("title", req), str("when", req), str("locked", req)], { required: true }),
      ],
      { required: true, collapsed: true },
    ),
    alt(),
  ],
  { requireTitle: true, description: "E-signatures: a waiver that signs itself and locks." },
);

export const aoSignRecord = defineSection(
  "aoSignRecord",
  "E-signatures: the record",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    objList(
      "thread",
      "aoSignStep",
      [str("step", req), str("when", req), text("text", { required: true, rows: 3 }), str("value")],
      { required: true, preview: { select: { title: "step", subtitle: "when" } } },
    ),
    alt("threadAlt"),
    obj(
      "form",
      [
        str("caption", req),
        str("academy", req),
        str("deadline", req),
        str("status", req),
        str("title", req),
        text("body", { required: true, rows: 3 }),
        str("agree", req),
        str("nameLabel", req),
        str("name", req),
        str("drawLabel", req),
        str("sign", req),
        str("decline", req),
        text("note", { required: true, rows: 2 }),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
  ],
  { requireTitle: true, description: "E-signatures: the audit trail beside the consent form." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  aoSmsHero,
  aoSmsRequest,
  aoStoreHero,
  aoStoreStands,
  aoStoreListing,
  aoVideoHero,
  aoVideoCheck,
  aoVideoShare,
  aoSignHero,
  aoSignRecord,
];
