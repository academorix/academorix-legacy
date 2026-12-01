/** The earlier safety sections still in use, trust-center and home safety sections: mirrors `content/schema/safety.ts`. */
import {
  bool,
  defineSection,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../helpers.constant";
import { ROADMAP_STATUSES } from "../lists.constant";
import { residencyMapField } from "./land/trust.constant";

const DATA_RIGHT_KINDS = ["export", "correct", "delete"];
const points = (name = "points") => typedList(name, "safetyPoint", { required: true });

export const ratioGuard = defineSection("ratioGuard", "Ratio guard", [
  objList(
    "rules",
    "ratioRule",
    [str("group", { required: true }), str("ratio", { required: true })],
    {
      required: true,
      preview: { select: { title: "group", subtitle: "ratio" } },
    },
  ),
  obj(
    "session",
    [
      str("name", { required: true }),
      str("time", { required: true }),
      num("athletes", { required: true, integer: true, min: 0 }),
      num("coaches", { required: true, integer: true, min: 0 }),
      num("required", { required: true, integer: true, min: 0 }),
    ],
    { required: true },
  ),
  str("blockedMessage", { required: true }),
  points(),
  str("rulesLabel", { description: 'The label over the rules ("Example rules").' }),
  str("rulesNote", { description: 'The chip beside that label ("Each academy sets its own").' }),
]);

export const autonomyLadder = defineSection("autonomyLadder", "Autonomy ladder", [
  objList(
    "stages",
    "autonomyStage",
    [
      str("age", { required: true }),
      str("title", { required: true }),
      text("body", { required: true }),
      strList("abilities", { required: true }),
    ],
    { required: true, preview: { select: { title: "title", subtitle: "age" } } },
  ),
  text("note", { required: true }),
]);

export const dataProtection = defineSection("dataProtection", "Data protection", [
  objList(
    "record",
    "recordField",
    [str("field", { required: true }), bool("kept", { required: true })],
    {
      required: true,
      description: "Example child record: which fields are kept and which are never collected.",
      preview: { select: { title: "field", subtitle: "kept" } },
    },
  ),
  points("pillars"),
  objList(
    "rights",
    "right",
    [
      str("title", { required: true }),
      text("body", { required: true }),
      str("kind", {
        list: DATA_RIGHT_KINDS,
        radio: true,
        description: "What the right does (picks its icon).",
      }),
    ],
    { required: true },
  ),
  typed("link", "linkRef"),
  str("keptLabel", { description: 'Heading over the kept fields ("Kept").' }),
  str("neverLabel", { description: 'Heading over the fields never collected ("Never").' }),
]);

export const safetyHighlight = defineSection("safetyHighlight", "Safety highlight (home)", [
  obj(
    "pickup",
    [
      str("childName", { required: true }),
      str("by", { required: true }),
      str("time", { required: true }),
      str("method", { required: true }),
    ],
    { required: true },
  ),
  strList("stages", { required: true }),
  points(),
  typed("link", "linkRef", { required: true }),
  typed("shot", "productShot", { description: "The family app's pickup screen." }),
  text("note", { rows: 2, description: "One line under the points." }),
]);

export const trustPractices = defineSection("trustPractices", "Trust practices", [points("items")]);

export const dataResidency = defineSection("dataResidency", "Data residency", [
  strList("stores", { required: true, description: "What stays in-region." }),
  points(),
  text("note", { required: true }),
  residencyMapField,
]);

export const subProcessors = defineSection("subProcessors", "Sub-processors", [
  strList("columns", { required: true }),
  objList(
    "rows",
    "subProcessor",
    [
      str("purpose", { required: true }),
      str("data", { required: true }),
      str("region", { required: true }),
      str("vendor", { description: "The provider's name. The section status shows when empty." }),
      str("country", {
        description: "2026-11 design: ISO code in lower case (ae, us, eu) for the region's flag.",
        regex: { pattern: /^[a-z]{2}$/, name: "country code" },
      }),
    ],
    {
      required: true,
      description: "One row per purpose.",
      preview: { select: { title: "purpose", subtitle: "region" } },
    },
  ),
  str("status", { required: true }),
  text("note", { required: true }),
]);

export const certRoadmap = defineSection("certRoadmap", "Certification roadmap", [
  objList(
    "items",
    "certification",
    [
      str("name", { required: true }),
      str("status", { required: true, list: ROADMAP_STATUSES, radio: true }),
      text("body", { required: true }),
    ],
    { required: true, preview: { select: { title: "name", subtitle: "status" } } },
  ),
  text("note", {
    description: "Added after each item's words. Leave empty when there is nothing to add.",
  }),
  obj(
    "statusLabels",
    [str("planned", { required: true }), str("inPreparation", { required: true })],
    { description: "2026-11 design: the chip's word for each status." },
  ),
]);

export const dpaRequest = defineSection("dpaRequest", "DPA request", [
  strList("points", { required: true }),
  typedList("links", "linkRef", { required: true }),
  str("formNote", { description: "2026-11 design: one line beside the form's button." }),
]);

export const disclosure = defineSection("disclosure", "Responsible disclosure", [
  str("contact", { required: true }),
  strList("guidelines", { required: true }),
  typedList("links", "linkRef"),
]);

export const SAFETY_SECTIONS = [
  ratioGuard,
  autonomyLadder,
  dataProtection,
  safetyHighlight,
  trustPractices,
  dataResidency,
  subProcessors,
  certRoadmap,
  dpaRequest,
  disclosure,
];
