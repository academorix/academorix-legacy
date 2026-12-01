/**
 * What the console shows people before and after they sign in (owner, 13 and 16 Nov: sign-in
 * slides from Sanity; ACA-757, row C10): `signInSlide` documents are the brand panel's slides,
 * `whatsNewNote` documents the "What's new" notes. Both are translated per document (EN / AR /
 * RU, same slug) and read, published only, by
 * `services/platform/support/src/modules/help_desk/services/console-content.service.ts` through
 * the public CDN (no token), which caches the answer and answers empty when Sanity is slow or
 * down, so the console falls back to its built-in content and sign-in never depends on Sanity
 * (the console never calls Sanity itself). The server read is behind the platform flag
 * `console.content.sanity` (off in production until switched on). No person's data lives here:
 * product words only. A slide names one of the scenes the console draws; it brings no picture.
 */
import ImageIcon from "@sanity/icons/Image";
import RocketIcon from "@sanity/icons/Rocket";
import { defineField, defineType } from "sanity";

import { num, str, strList, text } from "../helpers.constant";
import { isUniquePerLanguage, languageField } from "./shared.constant";

/** Document types of the console's sign-in slides and "What's new" notes (translated per document). */
export const CONSOLE_CONTENT_TYPES = ["signInSlide", "whatsNewNote"] as const;

/** Which sign-in screen a slide belongs to: the sign-in tips (also recovery) or the sign-up offers. */
export const SIGN_IN_CONTEXTS = [
  { title: "Sign in and recovery", value: "signin" },
  { title: "Sign up", value: "signup" },
];

/**
 * The scenes the console draws beside a slide (apps/academorix/console `SIGN_IN_SCENES`); the
 * server and the console both skip a slide that names any other.
 */
export const SIGN_IN_SCENES = [
  { title: "Coach: the register", value: "coach" },
  { title: "Family: the child's week", value: "family" },
  { title: "Front desk: pickup", value: "front_desk" },
  { title: "Owner: the academy at a glance", value: "owner" },
  { title: "Sign up: the free trial", value: "trial" },
  { title: "Sign up: founding offer", value: "founding" },
];

/** Who a "What's new" note is for; none ticked = everyone. */
export const WHATS_NEW_PERSONAS = [
  { title: "Owner / admin", value: "owner" },
  { title: "Staff", value: "staff" },
  { title: "Coach", value: "coach" },
  { title: "Family", value: "family" },
  { title: "Athlete", value: "athlete" },
];

const slugField = defineField({
  name: "slug",
  type: "slug",
  description: "Stable key. The translations keep the English slug.",
  options: { source: "title", isUnique: isUniquePerLanguage },
  validation: (r) => r.required(),
});

const languagePreview = (subtitle: (d: Record<string, unknown>) => string) => ({
  select: { title: "title", language: "language", scene: "scene", date: "publishedAt" },
  prepare: (d: Record<string, unknown>) => ({
    title: d.title as string,
    subtitle: `${String(d.language ?? "en").toUpperCase()} · ${subtitle(d)}`,
  }),
});

export const signInSlide = defineType({
  name: "signInSlide",
  title: "Sign-in slide",
  type: "document",
  icon: ImageIcon,
  fields: [
    languageField,
    str("title", {
      required: true,
      max: 60,
      description: "One short line: it is read out when a person moves the slide.",
    }),
    slugField,
    text("body", { description: "Up to two lines under the title." }),
    str("scene", {
      required: true,
      list: SIGN_IN_SCENES,
      description: "The picture the console draws beside the words.",
    }),
    strList("context", {
      list: SIGN_IN_CONTEXTS,
      description:
        "Where the slide shows. None ticked = both. Today only sign-in shows these slides.",
    }),
    defineField({ name: "from", type: "date", description: "Optional. Shown from this day." }),
    defineField({
      name: "until",
      type: "date",
      description: "Optional. Shown until the end of this day.",
    }),
    num("order", { integer: true, min: 0, description: "Lower comes first." }),
  ],
  orderings: [{ title: "Order", name: "order", by: [{ field: "order", direction: "asc" }] }],
  preview: languagePreview((d) => String(d.scene ?? "")),
});

export const whatsNewNote = defineType({
  name: "whatsNewNote",
  title: "What's new note",
  type: "document",
  icon: RocketIcon,
  fields: [
    languageField,
    str("title", { required: true, max: 90 }),
    slugField,
    defineField({
      name: "publishedAt",
      type: "date",
      description: "Shown with the note, newest first.",
      validation: (r) => r.required(),
    }),
    text("summary", { description: "Two lines at most.", required: true }),
    strList("personas", { list: WHATS_NEW_PERSONAS, description: "None ticked = everyone." }),
    str("href", {
      description: "Optional link to the full note (for example the changelog).",
      regex: { pattern: /^https:\/\//, name: "an https URL" },
    }),
  ],
  orderings: [
    { title: "Newest first", name: "newest", by: [{ field: "publishedAt", direction: "desc" }] },
  ],
  preview: languagePreview((d) => String(d.date ?? "")),
});

export const CONSOLE_CONTENT_DOCUMENT_TYPES = [signInSlide, whatsNewNote];
