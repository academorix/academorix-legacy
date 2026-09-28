/** Academorix Intelligence sections — mirrors `content/schema/ai.ts`. Everything is "Coming soon". */
import type { FieldDefinition } from "sanity";

import {
  bool,
  defineSection,
  iconField,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
} from "../helpers";
import { ASSISTANTS } from "../lists";

const engineItem = (): FieldDefinition[] => [
  str("label", { required: true }),
  iconField("icon", { required: true }),
  str("note", { description: 'Short qualifier, e.g. "Consented athletes only".' }),
  bool("later", { description: 'Not in the first release — rendered with a "Later" badge.' }),
];
const engineItems = (name: string) =>
  objList(name, "aiEngineItem", engineItem(), {
    required: true,
    preview: { select: { title: "label", subtitle: "note" } },
  });
const idLabel = (name: string, member: string) =>
  objList(name, member, [str("id", { required: true }), str("label", { required: true })], {
    required: true,
    preview: { select: { title: "label", subtitle: "id" } },
  });
const titleBodyIcon = (name: string, member: string) =>
  objList(
    name,
    member,
    [
      str("title", { required: true }),
      text("body", { required: true }),
      iconField("icon", { required: true }),
    ],
    {
      required: true,
    },
  );

export const aiEngine = defineSection("aiEngine", "AI engine diagram", [
  str("badge", { required: true }),
  str("inputsLabel", { required: true }),
  engineItems("inputs"),
  str("analysisLabel", { required: true }),
  engineItems("analysis"),
  str("guardrail", {
    required: true,
    description: 'The hard line, e.g. "Never a medical diagnosis".',
  }),
  str("outputsLabel", { required: true }),
  engineItems("outputs"),
  obj("example", [text("insight", { required: true }), str("basedOn", { required: true })], {
    required: true,
  }),
  text("note", { required: true }),
]);

export const assistantShowcase = defineSection("assistantShowcase", "Assistant showcase", [
  str("assistant", {
    required: true,
    list: ASSISTANTS,
    description: "Which coded mockup to show.",
  }),
  str("name", { required: true }),
  str("audience", { required: true }),
  str("badge", { required: true }),
  text("summary", { required: true }),
  titleBodyIcon("capabilities", "capability"),
  strList("guardrails"),
  str("mockupSide", { list: ["start", "end"], radio: true }),
  str("caption", { required: true }),
]);

export const aiPrinciples = defineSection("aiPrinciples", "AI principles", [
  titleBodyIcon("items", "principle"),
]);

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
  { requireTitle: true, description: "Form UI only; nothing is submitted anywhere yet." },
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

export const AI_SECTIONS = [aiEngine, assistantShowcase, aiPrinciples, aiWaitlist, aiTeaser];
