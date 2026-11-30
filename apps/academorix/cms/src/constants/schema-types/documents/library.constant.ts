/**
 * Resource library documents — mirrors `LibraryTypeMap` in
 * `apps/academorix/landing/src/constants/marketing/content/schema/library.constant.ts`: blog posts and guides, case studies,
 * templates, webinars, changelog entries and help-center articles.
 *
 * Each is translated as a whole document (EN and AR, same slug) through the i18n plugin's
 * Translations menu, and carries a Portable Text `body` (`richText`).
 */
import BookIcon from "@sanity/icons/Book";
import CaseIcon from "@sanity/icons/Case";
import DocumentsIcon from "@sanity/icons/Documents";
import HelpCircleIcon from "@sanity/icons/HelpCircle";
import PlayIcon from "@sanity/icons/Play";
import TimelineIcon from "@sanity/icons/Clock";
import type { ComponentType } from "react";
import { defineArrayMember, defineField, defineType, type FieldDefinition } from "sanity";

import { bool, num, objList, str, strList, text } from "../helpers.constant";
import {
  CASE_STUDY_STATUSES,
  CHANGE_TYPES,
  HELP_CATEGORIES,
  POST_KINDS,
  WEBINAR_STATUSES,
} from "../lists.constant";
import { isUniquePerLanguage, languageField } from "./shared.constant";

/** Document types of the resource library (translated per document). */
export const LIBRARY_TYPES = [
  "post",
  "caseStudy",
  "template",
  "webinar",
  "changelogEntry",
  "helpArticle",
] as const;

const HREF = /^(\/|#|https?:\/\/|mailto:|tel:)/;

/** Portable Text for article bodies: paragraphs, h2/h3, quotes, lists, bold, italic, links. */
export const richText = defineType({
  name: "richText",
  title: "Rich text",
  type: "array",
  of: [
    defineArrayMember({
      type: "block",
      styles: [
        { title: "Normal", value: "normal" },
        { title: "Heading", value: "h2" },
        { title: "Subheading", value: "h3" },
        { title: "Quote", value: "blockquote" },
      ],
      lists: [
        { title: "Bullets", value: "bullet" },
        { title: "Numbered", value: "number" },
      ],
      marks: {
        decorators: [
          { title: "Bold", value: "strong" },
          { title: "Italic", value: "em" },
        ],
        annotations: [
          defineArrayMember({
            name: "link",
            type: "object",
            title: "Link",
            fields: [
              defineField({
                name: "href",
                type: "string",
                description: "A site path (/safety), an anchor (#…) or an absolute URL.",
                validation: (r) =>
                  r.required().regex(HREF, { name: "a path, an anchor or an absolute URL" }),
              }),
            ],
          }),
        ],
      },
    }),
  ],
});

const GROUPS = [
  { name: "content", title: "Content", default: true },
  { name: "seo", title: "SEO" },
];

function libraryDoc(
  name: string,
  title: string,
  icon: ComponentType,
  fields: FieldDefinition[],
  subtitle: (doc: Record<string, unknown>) => string,
) {
  return defineType({
    name,
    title,
    type: "document",
    icon,
    groups: GROUPS,
    fields: [
      languageField,
      defineField({
        name: "title",
        type: "string",
        group: "content",
        validation: (r) => r.required(),
      }),
      defineField({
        name: "slug",
        type: "slug",
        group: "content",
        description: "URL segment. The Arabic translation keeps the English slug.",
        options: { source: "title", isUnique: isUniquePerLanguage },
        validation: (r) => r.required(),
      }),
      text("summary", {
        required: true,
        group: "content",
        description: "One or two sentences for cards and the page lede.",
      }),
      ...fields.map((f) => ({ ...f, group: (f as { group?: string }).group ?? "content" })),
      defineField({
        name: "body",
        type: "richText",
        group: "content",
        validation: (r) => r.required(),
      }),
      defineField({ name: "seo", type: "seo", group: "seo", validation: (r) => r.required() }),
    ],
    preview: {
      select: {
        title: "title",
        language: "language",
        kind: "kind",
        status: "status",
        date: "date",
        publishedAt: "publishedAt",
        category: "category",
        version: "version",
        slug: "slug.current",
      },
      prepare: (doc: Record<string, unknown>) => ({
        title: doc.title as string,
        subtitle: `${String(doc.language ?? "en").toUpperCase()} · ${subtitle(doc)}`,
      }),
    },
  });
}

const date = (name: string, o: { required?: boolean; description?: string } = {}) =>
  defineField({
    name,
    type: "date",
    description: o.description,
    validation: (r) => (o.required ? r.required() : r),
  });

export const post = libraryDoc(
  "post",
  "Blog post or guide",
  BookIcon,
  [
    str("kind", { required: true, list: POST_KINDS, radio: true, initialValue: "blog" }),
    date("publishedAt", { required: true }),
    num("readingMinutes", { required: true, integer: true, min: 1 }),
    str("author", { required: true }),
  ],
  (d) => `${String(d.kind ?? "")} · ${String(d.publishedAt ?? "")}`,
);

export const caseStudy = libraryDoc(
  "caseStudy",
  "Case study",
  CaseIcon,
  [
    defineField({
      name: "status",
      type: "string",
      description:
        "Only published case studies are shown. Publish only with the academy's written permission and results they measured themselves.",
      initialValue: "draft",
      options: { list: CASE_STUDY_STATUSES, layout: "radio" },
      validation: (r) =>
        r.required().custom((value, ctx) => {
          const illustrative = (ctx.document as { illustrative?: boolean } | undefined)
            ?.illustrative;
          return value === "published" && illustrative
            ? "An illustrative story can never be published."
            : true;
        }),
    }),
    str("academy", { required: true }),
    str("location"),
    bool("illustrative", {
      initialValue: true,
      description: "A made-up example. Turn off only for a real, approved story.",
    }),
    objList(
      "results",
      "caseStudyResult",
      [str("value", { required: true }), str("label", { required: true })],
      { preview: { select: { title: "value", subtitle: "label" } } },
    ),
    date("publishedAt"),
  ],
  (d) => String(d.status ?? ""),
);

export const template = libraryDoc(
  "template",
  "Template",
  DocumentsIcon,
  [
    str("category", { required: true }),
    str("format", { required: true, description: 'e.g. "Word or Google Docs".' }),
    date("updated", { required: true }),
    defineField({
      name: "file",
      type: "file",
      description:
        "The earlier single downloadable file: used only while no file is set under Files. Until one is uploaded, the page says it's on its way.",
    }),
    defineField({
      name: "files",
      type: "object",
      title: "Files",
      description:
        "One file per format; the page draws a button for each one set (Word, Google Docs, PDF).",
      fields: [
        defineField({
          name: "word",
          type: "file",
          title: "Word",
          options: {
            accept: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          },
        }),
        defineField({
          name: "googleDocs",
          type: "url",
          title: "Google Docs",
          description: 'The template\'s "make a copy" link in Google Docs.',
          validation: (r) => r.uri({ scheme: ["https"] }),
        }),
        defineField({
          name: "pdf",
          type: "file",
          title: "PDF",
          options: { accept: ".pdf,application/pdf" },
        }),
      ],
    }),
    defineField({ name: "preview", type: "accessibleImage", title: "Preview image" }),
  ],
  (d) => String(d.category ?? ""),
);

export const webinar = libraryDoc(
  "webinar",
  "Webinar",
  PlayIcon,
  [
    str("status", { required: true, list: WEBINAR_STATUSES, radio: true }),
    defineField({
      name: "date",
      type: "datetime",
      description: "Leave empty while the date is to be confirmed.",
    }),
    num("durationMinutes", { integer: true, min: 5 }),
    defineField({
      name: "registrationUrl",
      type: "url",
      validation: (r) => r.uri({ scheme: ["https"] }),
    }),
    defineField({
      name: "recordingUrl",
      type: "url",
      validation: (r) =>
        r.uri({ scheme: ["https"] }).custom((value, ctx) => {
          const status = (ctx.document as { status?: string } | undefined)?.status;
          return status === "recorded" && !value ? "A recorded webinar needs its recording." : true;
        }),
    }),
    strList("hosts"),
  ],
  (d) => `${String(d.status ?? "")} · ${String(d.date ?? "date TBC")}`,
);

export const changelogEntry = libraryDoc(
  "changelogEntry",
  "Changelog entry",
  TimelineIcon,
  [
    date("date", { required: true }),
    str("version", { required: true }),
    str("type", { required: true, list: CHANGE_TYPES, radio: true }),
  ],
  (d) => `${String(d.version ?? "")} · ${String(d.date ?? "")}`,
);

export const helpArticle = libraryDoc(
  "helpArticle",
  "Help article",
  HelpCircleIcon,
  [str("category", { required: true, list: HELP_CATEGORIES }), date("updated", { required: true })],
  (d) => String(d.category ?? ""),
);

export const LIBRARY_DOCUMENT_TYPES = [
  post,
  caseStudy,
  template,
  webinar,
  changelogEntry,
  helpArticle,
];
