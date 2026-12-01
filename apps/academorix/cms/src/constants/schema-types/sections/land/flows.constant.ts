/**
 * New section types of the "flows" area — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/flows.constant.ts` field for field.
 */
import { defineArrayMember, defineField } from "sanity";

import { defineSection, obj, objList, str, text, typed } from "../../helpers.constant";

/** Days (0 = 90 days ago, 89 = today) with a slowdown or an outage. */
const days = (name: string, description: string) =>
  defineField({
    name,
    type: "array",
    description,
    of: [defineArrayMember({ type: "number" })],
    validation: (r) => r.unique(),
  });

const STATES = ["ok", "warn", "down"];

const incident = (member: string) =>
  objList(
    "incidents",
    member,
    [
      str("title", { required: true }),
      str("state", { required: true, list: STATES, radio: true }),
      str("chip", { required: true, description: '"Resolved", "Being fixed", "Completed".' }),
      objList(
        "updates",
        "statusUpdate",
        [
          str("time", { required: true }),
          str("word", { required: true, description: '"Found.", "Resolved."' }),
          text("text", { required: true, rows: 2 }),
        ],
        { required: true, preview: { select: { title: "time", subtitle: "text" } } },
      ),
      str("affected", { required: true }),
      str("follow", { description: "The follow button's words while the incident is open." }),
    ],
    { preview: { select: { title: "title", subtitle: "chip" } } },
  );

export const statusBoard = defineSection("statusBoard", "System status page", [
  obj("sample", [str("text", { required: true }), typed("link", "linkRef")], {
    description: "A line above the banner while the figures are sample data.",
  }),
  obj(
    "overall",
    [
      str("state", { required: true, list: STATES, radio: true }),
      str("title", { required: true }),
      str("detail", { required: true }),
      str("chip", { required: true }),
    ],
    { required: true },
  ),
  obj("current", [str("heading", { required: true }), incident("statusIncidentNow")]),
  obj(
    "history",
    [
      str("heading", { required: true }),
      obj("legend", [
        str("ok", { required: true }),
        str("warn", { required: true }),
        str("down", { required: true }),
      ]),
      str("from", { required: true }),
      str("to", { required: true }),
      objList(
        "services",
        "statusService",
        [
          str("name", { required: true }),
          str("detail", { required: true }),
          str("state", { required: true, list: STATES, radio: true }),
          str("chip", { required: true }),
          str("uptime", { required: true }),
          text("label", { required: true, rows: 2, description: "The bars, read out." }),
          days("slow", "Days with a short slowdown (0 = 90 days ago, 89 = today)."),
          days("down", "Days with an outage (0 = 90 days ago, 89 = today)."),
        ],
        { required: true, preview: { select: { title: "name", subtitle: "uptime" } } },
      ),
      text("note", { rows: 2 }),
    ],
    { required: true },
  ),
  obj(
    "past",
    [
      str("heading", { required: true }),
      objList(
        "days",
        "statusDay",
        [str("label", { required: true }), incident("statusIncidentPast")],
        { preview: { select: { title: "label" } } },
      ),
      obj("earlier", [str("label", { required: true }), str("text"), typed("link", "linkRef")]),
    ],
    { required: true },
  ),
  obj("footer", [str("residency", { required: true }), str("times", { required: true })], {
    required: true,
  }),
]);

/** A state's title and line; `{academy}`, `{date}`, `{number}` and `{time}` are filled by the page. */
const state = (extra: ReturnType<typeof str>[] = []) => [
  str("title", { required: true }),
  str("line", { required: true }),
  ...extra,
];

export const certificateCheck = defineSection(
  "certificateCheck",
  "Certificate check (public page)",
  [
    obj(
      "form",
      [
        str("label", { required: true, description: "Over the number field." }),
        str("placeholder", { required: true, description: "An example number." }),
        str("hint", {
          required: true,
          description: "Under the field: where the number is printed.",
        }),
        str("button", { required: true, description: "The submit button (Check)." }),
        str("again", { required: true, description: "The submit button after a check." }),
        str("another", {
          required: true,
          description: "The heading and the button that open the form from an answer.",
        }),
        str("formLabel", { required: true, description: "The form's name for a screen reader." }),
      ],
      { required: true },
    ),
    str("checked", { required: true, description: '"Checked {date}".' }),
    obj(
      "rows",
      [
        str("awardedTo", { required: true }),
        str("award", { required: true }),
        str("academy", { required: true }),
        str("issued", { required: true }),
        str("revoked", { required: true }),
        str("number", { required: true }),
      ],
      { required: true },
    ),
    obj(
      "verified",
      [
        str("chip", { required: true, description: "The chip beside the academy's name." }),
        str("label", { required: true, description: "The link's name for a screen reader." }),
        str("href", {
          required: true,
          description: "Where the chip leads: how academies are verified.",
        }),
      ],
      { required: true },
    ),
    obj(
      "valid",
      [
        str("title", { required: true }),
        text("qrNote", {
          required: true,
          rows: 2,
          description: "After a scan of the QR code: why the name shows.",
        }),
        text("numberNote", {
          required: true,
          rows: 2,
          description: "After a typed number: where the name is.",
        }),
      ],
      { required: true },
    ),
    obj("revoked", state(), { required: true }),
    obj(
      "notFound",
      state([
        str("lineAny", {
          required: true,
          description: "When the number cannot be shown, or the QR code is unknown.",
        }),
      ]),
      {
        required: true,
      },
    ),
    obj(
      "limited",
      state([
        str("hint", { required: true, description: "Under the field." }),
        str("countdown", {
          required: true,
          description: 'On the button: "Check again in {time}".',
        }),
      ]),
      { required: true },
    ),
    obj("unavailable", state(), { required: true }),
    obj("explainer", [str("label", { required: true }), str("href", { required: true })], {
      required: true,
    }),
  ],
);

export const siteSearch = defineSection("siteSearch", "Site search (public page)", [
  obj(
    "form",
    [
      str("label", { required: true, description: "Over the search field." }),
      str("placeholder", { required: true, description: "Inside the empty field." }),
      str("button", { required: true, description: "The submit button (Search)." }),
    ],
    { required: true },
  ),
  str("results", { required: true, description: "The results list's name for a screen reader." }),
  str("count", {
    required: true,
    description: 'How many pages matched: "Pages that match “{query}”: {count}".',
  }),
  str("short", { required: true, description: "A query shorter than two letters." }),
  obj(
    "none",
    [
      str("title", { required: true, description: 'Nothing matched: "No pages match “{query}”".' }),
      str("line", { required: true, description: "What to try instead." }),
    ],
    { required: true },
  ),
  obj("home", [str("label", { required: true }), str("href", { required: true })], {
    required: true,
  }),
]);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  statusBoard,
  certificateCheck,
  siteSearch,
];
