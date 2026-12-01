/**
 * In-app help (056 §5, row 12.38): `helpTopic` documents are listed by the console help panel and
 * the mobile help screen for the routes they name; `helpCategory` groups them. Both are translated
 * per document (EN / AR / RU, same slug) and read — published only — by
 * `services/platform/support/src/modules/help_desk/services/help-topics.service.ts` through the public CDN, so an edit shows up within
 * that cache's TTL without a deploy.
 */
import FolderIcon from "@sanity/icons/Folder";
import HelpCircleIcon from "@sanity/icons/HelpCircle";
import { defineField, defineType } from "sanity";

import { num, str, strList, text } from "../helpers.constant";
import { isUniquePerLanguage, languageField } from "./shared.constant";

/** Document types of the in-app help library (translated per document). */
export const HELP_TYPES = ["helpTopic", "helpCategory"] as const;

/** Who a topic is for; none ticked = everyone. */
export const HELP_PERSONAS = [
  { title: "Owner / admin", value: "owner" },
  { title: "Staff", value: "staff" },
  { title: "Coach", value: "coach" },
  { title: "Family", value: "family" },
  { title: "Athlete", value: "athlete" },
];

const ROUTE = { pattern: /^\/[A-Za-z0-9\-_/()[\]]*$/, name: "an app route starting with /" };
const routeList = (name: string, title: string, example: string) =>
  defineField({
    name,
    title,
    type: "array",
    of: [{ type: "string", validation: (r) => r.regex(ROUTE.pattern, { name: ROUTE.name }) }],
    description: `Route prefixes the topic is shown on, e.g. ${example}. "/" is the home screen only.`,
  });

const slugField = defineField({
  name: "slug",
  type: "slug",
  description: "Stable key. The translations keep the English slug.",
  options: { source: "title", isUnique: isUniquePerLanguage },
  validation: (r) => r.required(),
});

const languagePreview = (subtitle: (d: Record<string, unknown>) => string) => ({
  select: { title: "title", language: "language", order: "order", category: "category.title" },
  prepare: (d: Record<string, unknown>) => ({
    title: d.title as string,
    subtitle: `${String(d.language ?? "en").toUpperCase()} · ${subtitle(d)}`,
  }),
});

export const helpCategory = defineType({
  name: "helpCategory",
  title: "Help category",
  type: "document",
  icon: FolderIcon,
  fields: [
    languageField,
    str("title", { required: true }),
    slugField,
    num("order", { integer: true, min: 0, description: "Lower comes first." }),
  ],
  orderings: [{ title: "Order", name: "order", by: [{ field: "order", direction: "asc" }] }],
  preview: languagePreview((d) => `#${String(d.order ?? "–")}`),
});

export const helpTopic = defineType({
  name: "helpTopic",
  title: "Help topic",
  type: "document",
  icon: HelpCircleIcon,
  fields: [
    languageField,
    str("title", { required: true, max: 120 }),
    slugField,
    text("summary", { description: "One line shown under the title." }),
    defineField({ name: "body", type: "richText" }),
    defineField({
      name: "category",
      type: "reference",
      to: [{ type: "helpCategory" }],
      options: { filter: "language == ^.language" },
      validation: (r) => r.required(),
    }),
    routeList("consoleRoutes", "Console routes", "/people/athletes"),
    routeList("mobileRoutes", "Mobile routes", "/schedule"),
    strList("personas", { list: HELP_PERSONAS, description: "None ticked = everyone." }),
    num("order", { integer: true, min: 0, description: "Lower comes first on a route." }),
    str("href", {
      description:
        "Optional absolute link to open instead of the Help Centre article for this slug.",
      regex: { pattern: /^https:\/\//, name: "an https URL" },
    }),
  ],
  orderings: [{ title: "Order", name: "order", by: [{ field: "order", direction: "asc" }] }],
  preview: languagePreview((d) => String(d.category ?? "")),
});

export const HELP_DOCUMENT_TYPES = [helpCategory, helpTopic];
