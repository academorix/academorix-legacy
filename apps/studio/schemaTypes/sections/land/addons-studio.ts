/**
 * Section types of three add-on pages: Showcase studio, Shop and Operations
 * (`/pricing/add-ons/showcase-studio`, `/shop`, `/operations`) — mirrors
 * `apps/web/lib/marketing/content/schema/land/addons-studio.ts` field for field. Registered from
 * `./index.ts`. Every word of the drawings is a field; prices of Academorix are never here (the
 * capsule and the price table are written from the price book). The prices on the Shop's shelf are
 * the invented academy's own shop prices (product data, not ours).
 */
import { bool, defineSection, num, obj, objList, str, strList, text } from "../../helpers";
import { ICONS } from "../../lists";
import { heroFields } from "./addons";

const req = { required: true };
const icon = () => str("icon", { required: true, list: ICONS });
const alt = (name = "alt") => text(name, { required: true, rows: 2 });

/* ─── Showcase studio ─────────────────────────────────────────────────────────────────────── */

export const aoShowcaseHero = defineSection(
  "aoShowcaseHero",
  "Showcase studio hero",
  [
    ...heroFields(),
    obj("poster", [str("plate", req), str("ribbon", req)], { required: true, collapsed: true }),
    objList("pills", "aoShowcasePill", [str("label", req), str("ratio", req)], {
      required: true,
      min: 3,
      max: 3,
      description: "The three shapes the poster changes between: vertical, square, landscape.",
      preview: { select: { title: "label", subtitle: "ratio" } },
    }),
    alt(),
  ],
  {
    requireTitle: true,
    description:
      "Showcase studio: a night stage; a poster composes itself in layers, then changes shape.",
  },
);

export const aoShowcaseFormats = defineSection(
  "aoShowcaseFormats",
  "Showcase studio: formats",
  [
    str("label", req),
    text("body", { required: true, rows: 2 }),
    objList(
      "formats",
      "aoShowcaseFormat",
      [
        str("kind", {
          required: true,
          list: [
            { title: "Vertical", value: "vertical" },
            { title: "Square", value: "square" },
            { title: "Landscape", value: "landscape" },
            { title: "Collage", value: "collage" },
            { title: "Photo set", value: "set" },
          ],
        }),
        str("name", req),
        str("spec", req),
        str("lang", { description: 'A format shown in another language ("ar").' }),
        str("langChip", { description: 'The word on the language chip ("العربية").' }),
        str("plate"),
        str("ribbon"),
      ],
      { required: true, min: 5, preview: { select: { title: "name", subtitle: "spec" } } },
    ),
    objList(
      "destinations",
      "aoShowcaseDestination",
      [
        icon(),
        str("title", req),
        text("text", { required: true, rows: 2 }),
        bool("never", { description: "A place a piece never goes (drawn as a refusal)." }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "text" } } },
    ),
    alt(),
  ],
  {
    requireTitle: true,
    description: "Showcase studio: a shelf of five formats and where a piece can go.",
  },
);

export const aoShowcaseGate = defineSection(
  "aoShowcaseGate",
  "Showcase studio: consent gate",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    obj("source", [str("title", req), str("text", req)], { required: true, collapsed: true }),
    objList(
      "lanes",
      "aoShowcaseLane",
      [
        str("chip", req),
        str("tone", {
          required: true,
          list: [
            { title: "OK", value: "ok" },
            { title: "Warning", value: "warn" },
          ],
        }),
        str("title", req),
        text("text", { required: true, rows: 3 }),
        str("outChip", req),
        str("outTone", {
          required: true,
          list: [
            { title: "OK", value: "ok" },
            { title: "Plain", value: "plain" },
          ],
        }),
      ],
      { required: true, min: 2, preview: { select: { title: "title", subtitle: "chip" } } },
    ),
    objList(
      "rules",
      "aoShowcaseRule",
      [icon(), str("title", req), text("text", { required: true, rows: 2 })],
      { required: true, preview: { select: { title: "title", subtitle: "text" } } },
    ),
    alt(),
  ],
  {
    requireTitle: true,
    description: "Showcase studio: a guardian's yes opens the gate; no yes keeps it shut.",
  },
);

/* ─── Shop ────────────────────────────────────────────────────────────────────────────────── */

export const aoShopHero = defineSection(
  "aoShopHero",
  "Shop hero",
  [
    ...heroFields(),
    obj("academy", [str("name", req), str("area", req), str("basket", req)], {
      required: true,
      collapsed: true,
    }),
    objList(
      "products",
      "aoShopProduct",
      [
        str("art", {
          required: true,
          list: [
            { title: "Training top", value: "top" },
            { title: "Kit bag", value: "bag" },
            { title: "Water bottle", value: "bottle" },
          ],
        }),
        str("name", req),
        str("price", { required: true, description: "The invented academy's own shop price." }),
        str("member", req),
        strList("sizes", { title: "Sizes" }),
        str("oneSize"),
      ],
      { required: true, min: 3, max: 3, preview: { select: { title: "name", subtitle: "price" } } },
    ),
    obj(
      "pick",
      [
        num("from", { required: true, integer: true }),
        num("to", { required: true, integer: true }),
      ],
      {
        required: true,
        collapsed: true,
        description: "Index of the size the picker starts on and the one it moves to.",
      },
    ),
    obj("add", [str("idle", req), str("done", req)], { required: true, collapsed: true }),
    obj("paid", [str("title", req), str("mark", req), text("text", { required: true, rows: 3 })], {
      required: true,
      collapsed: true,
    }),
    alt(),
  ],
  {
    requireTitle: true,
    description: "Shop: a shelf in an invented academy's own colours; items fly into the basket.",
  },
);

export const aoShopOrders = defineSection(
  "aoShopOrders",
  "Shop: orders",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    objList(
      "steps",
      "aoShopStep",
      [icon(), str("step", req), str("time", req), text("text", { required: true, rows: 3 })],
      { required: true, min: 3, preview: { select: { title: "step", subtitle: "time" } } },
    ),
    str("order", req),
    obj(
      "handout",
      [
        str("title", req),
        str("chip", req),
        str("meta", req),
        objList("items", "aoShopHandoutItem", [str("who", req), str("what", req), bool("done")], {
          required: true,
          preview: { select: { title: "who", subtitle: "what" } },
        }),
        str("note", req),
        str("button", req),
      ],
      { required: true, collapsed: true },
    ),
    alt("trackAlt"),
    alt("handoutAlt"),
  ],
  {
    requireTitle: true,
    description: "Shop: an order travels Paid, Packed, Collected beside the coach's hand-out list.",
  },
);

export const aoShopSizes = defineSection(
  "aoShopSizes",
  "Shop: sizes and stock",
  [
    str("label", req),
    text("body", { required: true, rows: 2 }),
    obj("product", [str("name", req), str("price", req)], { required: true, collapsed: true }),
    str("sizesTitle", req),
    objList(
      "sizes",
      "aoShopSize",
      [
        str("size", req),
        str("age", req),
        str("word", req),
        str("tone", {
          required: true,
          list: [
            { title: "OK", value: "ok" },
            { title: "Warning", value: "warn" },
            { title: "Out", value: "out" },
          ],
        }),
      ],
      { required: true, preview: { select: { title: "size", subtitle: "word" } } },
    ),
    strList("notes", { required: true, title: "Notes under the sizes" }),
    obj(
      "desks",
      [
        str("title", req),
        objList(
          "items",
          "aoShopDesk",
          [
            str("name", req),
            str("hours", req),
            str("chip", req),
            str("tone", {
              required: true,
              list: [
                { title: "OK", value: "ok" },
                { title: "Warning", value: "warn" },
                { title: "Plain", value: "plain" },
              ],
            }),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "chip" } } },
        ),
        str("flag", req),
      ],
      { required: true, collapsed: true },
    ),
    alt("sizesAlt"),
    alt("desksAlt"),
  ],
  {
    requireTitle: true,
    description: "Shop: sizes with their stock, and where each size can be collected.",
  },
);

/* ─── Operations ──────────────────────────────────────────────────────────────────────────── */

export const aoOpsHero = defineSection(
  "aoOpsHero",
  "Operations hero",
  [
    ...heroFields(),
    obj(
      "rota",
      [
        str("title", req),
        str("sub", req),
        obj("placed", [str("value", req), str("label", req)], { required: true, collapsed: true }),
        obj("open", [str("from", req), str("to", req), str("label", req)], {
          required: true,
          collapsed: true,
        }),
        str("staffLabel", req),
        objList("days", "aoRotaDay", [str("short", req), str("date", req)], {
          required: true,
          min: 7,
          max: 7,
          preview: { select: { title: "short", subtitle: "date" } },
        }),
        objList(
          "staff",
          "aoRotaPerson",
          [
            str("initials", req),
            str("name", req),
            str("role", req),
            objList(
              "cells",
              "aoRotaCell",
              [
                str("kind", {
                  required: true,
                  list: [
                    { title: "Shift", value: "shift" },
                    { title: "Day off", value: "off" },
                    { title: "Annual leave", value: "leave" },
                  ],
                }),
                str("title", { description: "Shift only." }),
                str("time", { description: "Shift only." }),
                str("place", { description: "Shift only." }),
                bool("filled", {
                  description: "Shift only: the open shift that is filled by the run.",
                }),
              ],
              {
                required: true,
                min: 7,
                max: 7,
                preview: { select: { title: "kind", subtitle: "title" } },
              },
            ),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "role" } } },
        ),
        obj(
          "lane",
          [
            str("title", req),
            str("none", req),
            str("leaveWord", req),
            str("offWord", req),
            str("openWord", req),
          ],
          { required: true, collapsed: true },
        ),
        obj(
          "openShift",
          [
            str("title", req),
            str("time", req),
            str("place", req),
            str("free", req),
            num("day", {
              required: true,
              integer: true,
              description: "Index of the day it is on.",
            }),
          ],
          {
            required: true,
            collapsed: true,
            description: "The open shift that the run fills on the last day.",
          },
        ),
        obj("legend", [str("shift", req), str("open", req), str("leave", req)], {
          required: true,
          collapsed: true,
        }),
      ],
      { required: true, collapsed: true },
    ),
    alt(),
  ],
  {
    requireTitle: true,
    description: "Operations: the week's rota; shift cards snap into their days.",
  },
);

export const aoOpsDesk = defineSection(
  "aoOpsDesk",
  "Operations: tasks, kit and sign-off",
  [
    str("label", req),
    text("body", { required: true, rows: 3 }),
    obj(
      "tasks",
      [
        str("title", req),
        str("sub", req),
        str("progress", req),
        num("done", {
          required: true,
          min: 0,
          max: 100,
          description: "How much of the bar is filled.",
        }),
        objList(
          "items",
          "aoOpsTask",
          [
            str("title", req),
            str("meta", req),
            bool("done"),
            str("time"),
            str("chip"),
            str("tone", {
              list: [
                { title: "Warning", value: "warn" },
                { title: "Bad", value: "bad" },
              ],
            }),
          ],
          { required: true, preview: { select: { title: "title", subtitle: "meta" } } },
        ),
        str("foot", req),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "kit",
      [
        str("title", req),
        str("sub", req),
        objList(
          "items",
          "aoOpsKit",
          [
            str("label", req),
            str("count", req),
            str("min", req),
            num("fill", { required: true, min: 0, max: 100 }),
            str("word", req),
            bool("low"),
            str("reorder"),
          ],
          { required: true, preview: { select: { title: "label", subtitle: "count" } } },
        ),
      ],
      { required: true, collapsed: true },
    ),
    obj(
      "signoff",
      [
        str("title", req),
        str("sub", req),
        objList(
          "rows",
          "aoOpsSignoff",
          [
            str("title", req),
            str("meta", req),
            obj("actions", [str("sign", req), str("back", req)], { collapsed: true }),
            str("chip"),
          ],
          { required: true, preview: { select: { title: "title", subtitle: "meta" } } },
        ),
      ],
      { required: true, collapsed: true },
    ),
    alt("tasksAlt"),
    alt("kitAlt"),
    alt("signoffAlt"),
  ],
  {
    requireTitle: true,
    description: "Operations: tasks, kit count and sign-off, on the lime stage.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  aoShowcaseHero,
  aoShowcaseFormats,
  aoShowcaseGate,
  aoShopHero,
  aoShopOrders,
  aoShopSizes,
  aoOpsHero,
  aoOpsDesk,
];
