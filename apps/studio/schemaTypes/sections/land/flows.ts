/**
 * New section types of the "flows" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/flows.ts` field for field.
 */
import { defineArrayMember, defineField } from "sanity";

import { defineSection, obj, objList, str, text, typed } from "../../helpers";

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

export const SECTIONS: ReturnType<typeof defineSection>[] = [statusBoard];
