/**
 * Section types of four add-on pages about the academy's own name and address (own-domain,
 * white-label, email-sender, whatsapp-number): mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/addons-brand.constant.ts` field for field. Registered from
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
const sl = (name: string, title?: string) => strList(name, { required: true, title });
const alt = (name = "alt") => text(name, { required: true, rows: 2 });

/* ─── own-domain ──────────────────────────────────────────────────────────────────────────── */

export const aoDomainHero = defineSection(
  "aoDomainHero",
  "Own domain hero",
  [
    ...heroFields(),
    str("note", req),
    strList("from", { required: true, min: 3, max: 3, title: "Address before (3 parts)" }),
    strList("to", { required: true, min: 3, max: 3, title: "Address after (3 parts)" }),
    str("checking", req),
    str("verified", req),
    alt(),
  ],
  { requireTitle: true, description: "Own domain: the address bar at display size, retyped." },
);

export const aoDomainThread = defineSection(
  "aoDomainThread",
  "Own domain: three steps",
  [
    str("label", req),
    str("stepWord", req),
    str("of", req),
    sl("names", "Step names beside the counter"),
    objList(
      "steps",
      "aoDomainStep",
      [str("title", req), text("text", { required: true, rows: 3 })],
      {
        required: true,
        min: 3,
        preview: { select: { title: "title", subtitle: "text" } },
      },
    ),
    obj(
      "add",
      [str("address", req), str("console", req), str("website", req), str("added", req), alt()],
      { required: true, collapsed: true },
    ),
    obj(
      "records",
      [
        objList(
          "items",
          "aoDomainRecord",
          [str("type", req), str("name", req), str("value", req)],
          { required: true, preview: { select: { title: "type", subtitle: "name" } } },
        ),
        str("nameLabel", req),
        str("valueLabel", req),
        str("copy", req),
        str("notFound", req),
        str("found", req),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "check",
      [
        str("address", req),
        str("checking", req),
        str("verified", req),
        sl("stages", "Stages"),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "cert",
      [str("title", req), str("address", req), str("issued", req), str("renews", req), alt()],
      { required: true, collapsed: true },
    ),
  ],
  { requireTitle: true, description: "Own domain: the set-up thread with the certificate." },
);

const tones = [
  { title: "OK", value: "ok" },
  { title: "Warning", value: "warn" },
  { title: "Bad", value: "bad" },
];

export const aoDomainShows = defineSection(
  "aoDomainShows",
  "Own domain: where it shows",
  [
    str("label", req),
    text("lead", { required: true, rows: 2 }),
    str("academy", req),
    str("verified", req),
    obj(
      "console",
      [
        str("title", req),
        str("text", req),
        str("address", req),
        str("heading", req),
        objList(
          "rows",
          "aoDomainRow",
          [str("time", req), str("name", req), str("tone", { required: true, list: tones })],
          { required: true, preview: { select: { title: "time", subtitle: "name" } } },
        ),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "signup",
      [
        str("title", req),
        str("text", req),
        str("address", req),
        str("heading", req),
        sl("fields", "Fields"),
        str("button", req),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "email",
      [
        str("title", req),
        str("text", req),
        str("address", req),
        str("from", req),
        str("subject", req),
        str("time", req),
        str("link", req),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
    text("note", { required: true, rows: 2 }),
  ],
  { requireTitle: true, description: "Own domain: where the address shows (lime stage)." },
);

/* ─── white-label ─────────────────────────────────────────────────────────────────────────── */

export const aoWhiteHero = defineSection(
  "aoWhiteHero",
  "White label hero",
  [
    ...heroFields(),
    str("ours", req),
    objList(
      "academies",
      "aoSkin",
      [
        str("name", req),
        str("look", req),
        strList("swatches", {
          required: true,
          min: 4,
          max: 4,
          title: "Four colour dots (the academy's own colours, as CSS colours)",
        }),
      ],
      { required: true, min: 3, preview: { select: { title: "name", subtitle: "look" } } },
    ),
    obj("signIn", [str("line", req), str("field", req), str("button", req)], {
      required: true,
      collapsed: true,
    }),
    alt(),
    alt("tabsAlt"),
  ],
  { requireTitle: true, description: "White label: the stage that re-skins itself." },
);

export const aoWhiteWall = defineSection(
  "aoWhiteWall",
  "White label: the wall",
  [
    str("label", req),
    text("lead", { required: true, rows: 2 }),
    str("poweredBy", req),
    obj(
      "surfaces",
      [
        str("school", req),
        str("place", req),
        obj(
          "invoice",
          [
            str("caption", req),
            str("tag", req),
            str("title", req),
            str("due", req),
            objList("meta", "aoWallMeta", [str("label", req), str("value", req)], {
              required: true,
              preview: { select: { title: "label", subtitle: "value" } },
            }),
            objList("lines", "aoWallLine", [str("label", req), str("value", req)], {
              required: true,
              preview: { select: { title: "label", subtitle: "value" } },
            }),
            obj("total", [str("label", req), str("value", req)], { required: true }),
            str("pay", req),
            sl("options", "Payment options"),
            str("foot", req),
            alt(),
          ],
          { required: true, collapsed: true },
        ),
        obj(
          "signin",
          [str("caption", req), str("sub", req), str("field", req), str("button", req), alt()],
          { required: true, collapsed: true },
        ),
        obj(
          "email",
          [
            str("caption", req),
            str("from", req),
            str("fromVia", req),
            str("subject", req),
            str("time", req),
            str("title", req),
            str("button", req),
            alt(),
          ],
          { required: true, collapsed: true },
        ),
        obj(
          "widget",
          [str("caption", req), str("title", req), sl("days", "Days"), sl("times", "Times"), alt()],
          { required: true, collapsed: true },
        ),
        obj(
          "cert",
          [
            str("caption", req),
            str("title", req),
            str("awarded", req),
            str("team", req),
            str("note", req),
            str("role", req),
            alt(),
          ],
          { required: true, collapsed: true },
        ),
      ],
      { required: true, collapsed: true },
    ),
    text("note", { required: true, rows: 2 }),
  ],
  { requireTitle: true, description: "White label: five surfaces re-skin, one after another." },
);

const itemList = (name: string) =>
  objList(name, "aoWhiteItem", [str("title", req), text("text", { required: true, rows: 3 })], {
    required: true,
    preview: { select: { title: "title", subtitle: "text" } },
  });

export const aoWhiteChanges = defineSection(
  "aoWhiteChanges",
  "White label: what changes",
  [
    obj(
      "changes",
      [
        str("label", req),
        str("title", req),
        str("titleMark", req),
        itemList("items"),
        str("note", req),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "stays",
      [str("title", req), str("titleMark", req), itemList("items"), str("why", req), alt()],
      {
        required: true,
        collapsed: true,
      },
    ),
  ],
  { description: "White label: what changes, and what never changes." },
);

/* ─── email-sender ────────────────────────────────────────────────────────────────────────── */

export const aoEmailHero = defineSection(
  "aoEmailHero",
  "Own email sender hero",
  [
    ...heroFields(),
    obj(
      "inbox",
      [
        str("search", req),
        str("planned", req),
        objList(
          "folders",
          "aoMailFolder",
          [str("name", req), str("count"), bool("on", { title: "Selected" })],
          { required: true, preview: { select: { title: "name", subtitle: "count" } } },
        ),
        obj(
          "top",
          [
            str("name", req),
            str("via", req),
            str("viaAddress", req),
            str("address", req),
            str("subject", req),
            text("preview", { required: true, rows: 2 }),
            str("time", req),
          ],
          { required: true, collapsed: true },
        ),
        objList(
          "rows",
          "aoMailRow",
          [
            str("initials", RETIRED_INITIALS),
            bool("org", {
              title: "Not one person",
              description:
                "An office, a school or a business: it shows letters from its name. A person shows their cast character.",
            }),
            str("who", req),
            str("subject", req),
            text("preview", { required: true, rows: 2 }),
            str("time", req),
          ],
          { required: true, preview: { select: { title: "who", subtitle: "subject" } } },
        ),
      ],
      { required: true, collapsed: true },
    ),
    alt(),
  ],
  { requireTitle: true, description: "Own email sender: an inbox whose top sender flips." },
);

export const aoEmailProof = defineSection(
  "aoEmailProof",
  "Own email sender: the proof",
  [
    str("label", req),
    text("lead", { required: true, rows: 3 }),
    objList(
      "records",
      "aoMailRecord",
      [str("name", req), text("text", { required: true, rows: 2 })],
      { required: true, min: 3, preview: { select: { title: "name", subtitle: "text" } } },
    ),
    text("fine", { required: true, rows: 3 }),
    obj(
      "mail",
      [
        str("subject", req),
        str("planned", req),
        str("name", req),
        str("to", req),
        str("time", req),
        objList("rows", "aoMailDetail", [str("label", req), str("value", req), str("chip")], {
          required: true,
          preview: { select: { title: "label", subtitle: "value" } },
        }),
        str("brand", req),
        str("heading", req),
        text("text", { required: true, rows: 2 }),
        objList(
          "groups",
          "aoMailGroup",
          [str("name", req), str("when", req), str("tone", { required: true, list: tones })],
          { required: true, preview: { select: { title: "name", subtitle: "when" } } },
        ),
        str("button", req),
        str("sent", req),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
  ],
  { requireTitle: true, description: "Own email sender: a tall email opens to its records." },
);

export const aoEmailSafe = defineSection(
  "aoEmailSafe",
  "Own email sender: a safe start",
  [
    str("label", req),
    text("lead", { required: true, rows: 2 }),
    obj(
      "test",
      [
        str("chip", req),
        str("title", req),
        text("text", { required: true, rows: 2 }),
        str("toLabel", req),
        str("to", req),
        str("button", req),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "fallback",
      [
        str("chip", req),
        str("title", req),
        text("text", { required: true, rows: 2 }),
        str("name", req),
        str("address", req),
        alt(),
      ],
      { required: true, collapsed: true },
    ),
  ],
  { requireTitle: true, description: "Own email sender: a test first, a safe fallback." },
);

/* ─── whatsapp-number ─────────────────────────────────────────────────────────────────────── */

export const aoWaHero = defineSection(
  "aoWaHero",
  "Own WhatsApp number hero",
  [
    ...heroFields(),
    obj("phone", [str("clock", req), str("name", req), str("account", req)], {
      required: true,
      collapsed: true,
    }),
    obj("days", [str("before", req), str("today", req)], { required: true, collapsed: true }),
    obj("earlier", [text("text", { required: true, rows: 2 }), str("time", req)], {
      required: true,
      collapsed: true,
    }),
    objList(
      "messages",
      "aoChatMessage",
      [
        str("from", {
          required: true,
          list: [
            { title: "From the academy", value: "in" },
            { title: "The family's reply", value: "out" },
          ],
        }),
        text("text", { required: true, rows: 2 }),
        str("time", req),
        obj("receipt", [str("title", req), str("text", req), str("amount", req)], {
          collapsed: true,
          description: "A receipt card under the message (an example amount).",
        }),
      ],
      { required: true, preview: { select: { title: "text", subtitle: "time" } } },
    ),
    alt(),
  ],
  { requireTitle: true, description: "Own WhatsApp number: a chat in a phone." },
);

export const aoWaTemplates = defineSection(
  "aoWaTemplates",
  "Own WhatsApp number: templates",
  [
    str("label", req),
    text("lead", { required: true, rows: 3 }),
    objList("lanes", "aoWaLane", [str("name", req), str("text", req)], {
      required: true,
      min: 3,
      max: 3,
      preview: { select: { title: "name", subtitle: "text" } },
    }),
    obj("states", [str("draft", req), str("review", req), str("approved", req)], {
      required: true,
      collapsed: true,
    }),
    objList(
      "cards",
      "aoWaCard",
      [
        str("name", req),
        str("kind", req),
        str("languages", req),
        num("ends", {
          required: true,
          description: "Where it stops: 0 Draft, 1 With WhatsApp, 2 Approved.",
        }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "kind" } } },
    ),
    str("caption", req),
    objList("rules", "aoWaRule", [str("title", req), text("text", { required: true, rows: 2 })], {
      required: true,
      preview: { select: { title: "title", subtitle: "text" } },
    }),
    alt(),
  ],
  { requireTitle: true, description: "Own WhatsApp number: templates move across three lanes." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  aoDomainHero,
  aoDomainThread,
  aoDomainShows,
  aoWhiteHero,
  aoWhiteWall,
  aoWhiteChanges,
  aoEmailHero,
  aoEmailProof,
  aoEmailSafe,
  aoWaHero,
  aoWaTemplates,
];
