/** Academorix Engine sections — mirrors `content/schema/ai.ts`. Everything is "Coming soon". */
import { defineField, type FieldDefinition } from "sanity";

import {
  bool,
  ctaList,
  defineSection,
  iconField,
  num,
  objList,
  str,
  strList,
  text,
  typed,
} from "../helpers";

const idLabel = (name: string, member: string) =>
  objList(name, member, [str("id", { required: true }), str("label", { required: true })], {
    required: true,
    preview: { select: { title: "label", subtitle: "id" } },
  });

const kebab = { pattern: /^[a-z0-9-]+$/, name: "kebab-case" };

/** A string that must appear, exactly, in the sibling field `titleField`. */
function markOf(name: string, titleField: string, fieldset?: string): FieldDefinition {
  return defineField({
    name,
    type: "string",
    fieldset,
    description: `A substring of ${titleField} painted in the mark colour.`,
    validation: (r) =>
      r.custom((value, ctx) => {
        if (!value) return true;
        const title = (ctx.parent as Record<string, string | undefined> | undefined)?.[titleField];
        return (title ?? "").includes(value) || `Must appear, exactly, in ${titleField}.`;
      }),
  });
}

const phase = [
  str("label", { required: true, description: "Short label for the numbered index." }),
  str("title", { required: true }),
  text("body", { required: true }),
  objList(
    "specs",
    "aiEngineSpec",
    [
      str("code", { required: true, description: 'Row number, e.g. "1.1".' }),
      str("text", { required: true }),
    ],
    {
      description: "Numbered specification rows. Leave empty on the FAQ phase.",
      preview: { select: { title: "text", subtitle: "code" } },
    },
  ),
  num("illustrationStep", {
    required: true,
    integer: true,
    min: 1,
    max: 8,
    description:
      "Which part of the engine lights up: 1 signals · 2 context · 3 weighting · 4 drafting · 5 checks · 6 learning loop · 7 safety shell · 8 everything.",
  }),
  bool("showFaqs", { description: "Show the FAQ entries inside this phase's card." }),
];

export const aiEngine = defineSection(
  "aiEngine",
  "Academorix Engine (hero, phases, data out)",
  [
    str("specBadge", {
      required: true,
      description: 'Small badge in the hero, e.g. "Academorix Engine · Coming soon".',
    }),
    ctaList("ctas", { required: true, max: 2 }),
    str("engineAnchor", {
      required: true,
      regex: kebab,
      description: "Anchor of the engine block (the hero's “See how it works” target).",
      fieldset: "engine",
    }),
    str("engineEyebrow", { required: true, fieldset: "engine" }),
    str("engineTitle", { required: true, fieldset: "engine" }),
    markOf("engineTitleMark", "engineTitle", "engine"),
    text("engineLede", { fieldset: "engine", rows: 2 }),
    str("indexLabel", {
      required: true,
      fieldset: "engine",
      description: "Accessible name of the phase index.",
    }),
    str("phaseLabel", { required: true, fieldset: "engine", description: 'e.g. "Phase".' }),
    str("specsLabel", { required: true, fieldset: "engine", description: 'e.g. "Specification".' }),
    str("dataInLabel", { required: true, fieldset: "engine" }),
    str("dataOutLabel", { required: true, fieldset: "engine" }),
    text("illustrationLabel", {
      required: true,
      fieldset: "engine",
      description: "Text alternative for the engine illustration.",
    }),
    objList("phases", "aiEnginePhase", phase, {
      required: true,
      min: 2,
      max: 12,
      preview: { select: { title: "title", subtitle: "label" } },
    }),
    objList(
      "faqs",
      "aiEngineFaq",
      [
        str("q", { required: true, title: "Question" }),
        text("a", { required: true, title: "Answer" }),
      ],
      { preview: { select: { title: "q" } } },
    ),
    str("outputsAnchor", { required: true, regex: kebab, fieldset: "outputs" }),
    str("outputsEyebrow", { required: true, fieldset: "outputs" }),
    str("outputsTitle", { required: true, fieldset: "outputs" }),
    markOf("outputsTitleMark", "outputsTitle", "outputs"),
    text("outputsLede", { fieldset: "outputs", rows: 2 }),
    objList(
      "outputs",
      "aiEngineOutput",
      [
        str("title", { required: true }),
        text("body", { required: true }),
        iconField("icon", { required: true }),
        str("badge", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "badge" } } },
    ),
    str("note", { required: true, description: 'Honesty note, e.g. "Nothing here is live yet."' }),
  ],
  {
    requireTitle: true,
    description:
      "The whole /ai page body. The heading fields are the hero (title, title mark, lede).",
    fieldsets: [
      { name: "engine", title: "Engine block" },
      { name: "outputs", title: "Data out" },
    ],
  },
);

export const aiWaitlist = defineSection(
  "aiWaitlist",
  "AI waitlist",
  [
    text("body", { required: true }),
    strList("points", { required: true }),
    idLabel("roles", "waitlistRole"),
    idLabel("assistants", "waitlistAssistant"),
    str("consentLabel", { required: true }),
    str("submitLabel", { required: true }),
  ],
  { requireTitle: true, description: "Posted to /api/forms/waitlist and emailed to the team." },
);

export const aiTeaser = defineSection(
  "aiTeaser",
  "AI teaser",
  [
    str("badge", { required: true }),
    str("status", { required: true }),
    str("summary", { required: true }),
    objList(
      "assistants",
      "teaserAssistant",
      [
        str("name", { required: true }),
        str("line", { required: true }),
        iconField("icon", { required: true }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "line" } } },
    ),
    typed("link", "linkRef", { required: true }),
  ],
  { requireTitle: true },
);

export const AI_SECTIONS = [aiEngine, aiWaitlist, aiTeaser];
