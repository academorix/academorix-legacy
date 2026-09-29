/** Guardian-safety, trust-center and home safety sections — mirrors `content/schema/safety.ts`. */
import {
  bool,
  ctaList,
  defineSection,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../helpers";
import { CREDENTIAL_STATUSES, ROADMAP_STATUSES } from "../lists";

const points = (name = "points") => typedList(name, "safetyPoint", { required: true });
const childName = str("childName", {
  required: true,
  description: "First name only — no school or location.",
});
const nameRelation = (name: string, member: string) =>
  objList(name, member, [str("name", { required: true }), str("relation", { required: true })], {
    required: true,
    preview: { select: { title: "name", subtitle: "relation" } },
  });
const titleBodyList = (name: string, member: string) =>
  objList(name, member, [str("title", { required: true }), text("body", { required: true })], {
    required: true,
  });

export const safetyTracker = defineSection(
  "safetyTracker",
  "Safety tracker (hero)",
  [
    text("body", { required: true }),
    ctaList("ctas"),
    str("badge"),
    childName,
    str("sessionLabel", { required: true }),
    objList(
      "steps",
      "trackerStep",
      [
        str("key", { required: true }),
        str("label", { required: true }),
        str("time", { required: true, description: 'Example clock time, e.g. "17:04".' }),
        str("detail", { required: true }),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "time" } } },
    ),
    obj(
      "toast",
      [
        str("app", { required: true }),
        str("title", { required: true }),
        str("body", { required: true }),
      ],
      {
        required: true,
        description: "Push notification shown when the last step completes.",
      },
    ),
    str("caption", { required: true }),
    strList("bullets"),
  ],
  { requireTitle: true },
);

export const safePickup = defineSection("safePickup", "Safe pickup", [
  childName,
  nameRelation("authorised", "pickupPerson"),
  str("code", { required: true }),
  str("codeExpiry", { required: true }),
  obj(
    "blocked",
    [
      str("title", { required: true }),
      str("detail", { required: true }),
      str("alerted", { required: true }),
    ],
    { required: true },
  ),
  points(),
]);

export const accessLog = defineSection("accessLog", "Access log", [
  childName,
  objList(
    "entries",
    "accessEntry",
    [
      str("who", { required: true }),
      str("role", { required: true }),
      str("what", { required: true }),
      str("when", { required: true }),
      str("why", { required: true }),
    ],
    { required: true, preview: { select: { title: "who", subtitle: "what" } } },
  ),
  points(),
  text("note"),
]);

export const photoConsent = defineSection("photoConsent", "Photo consent", [
  objList(
    "athletes",
    "photoAthlete",
    [str("name", { required: true }), bool("consent", { required: true })],
    {
      required: true,
      preview: { select: { title: "name", subtitle: "consent" } },
    },
  ),
  objList(
    "toggles",
    "consentToggle",
    [
      str("label", { required: true }),
      bool("on", { required: true }),
      str("changed", { required: true }),
    ],
    { required: true, preview: { select: { title: "label", subtitle: "changed" } } },
  ),
  points(),
]);

export const verifiedCoaches = defineSection("verifiedCoaches", "Verified coaches", [
  objList(
    "coaches",
    "verifiedCoach",
    [
      str("name", { required: true }),
      str("role", { required: true }),
      objList(
        "credentials",
        "credential",
        [
          str("label", { required: true }),
          str("expires", { required: true }),
          str("status", { required: true, list: CREDENTIAL_STATUSES, radio: true }),
        ],
        { required: true, preview: { select: { title: "label", subtitle: "status" } } },
      ),
    ],
    { required: true, preview: { select: { title: "name", subtitle: "role" } } },
  ),
  str("blockedMessage", { required: true }),
  points(),
]);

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
]);

export const medicalCard = defineSection("medicalCard", "Medical card", [
  childName,
  str("sessionLabel", { required: true }),
  strList("allergies", { required: true }),
  strList("conditions", { required: true }),
  nameRelation("contacts", "medicalContact"),
  str("lockedMessage", { required: true }),
  points(),
]);

export const concernButton = defineSection("concernButton", "Concern button", [
  str("buttonLabel", { required: true }),
  titleBodyList("steps", "concernStep"),
  obj(
    "caseLog",
    [
      str("reference", { required: true }),
      str("status", { required: true }),
      strList("access", { required: true }),
    ],
    { required: true },
  ),
  points(),
]);

export const messagingRules = defineSection("messagingRules", "Messaging rules", [
  str("threadTitle", { required: true }),
  objList(
    "participants",
    "participant",
    [str("name", { required: true }), str("role", { required: true })],
    {
      required: true,
      preview: { select: { title: "name", subtitle: "role" } },
    },
  ),
  objList(
    "thread",
    "threadMessage",
    [
      str("from", { required: true }),
      str("role", { required: true }),
      text("text", { required: true }),
      str("time", { required: true }),
    ],
    { required: true, preview: { select: { title: "from", subtitle: "text" } } },
  ),
  points("rules"),
]);

export const emergencyBroadcast = defineSection("emergencyBroadcast", "Emergency broadcast", [
  obj(
    "alert",
    [
      str("kind", { required: true }),
      str("title", { required: true }),
      text("body", { required: true }),
      str("time", { required: true }),
      str("action", { required: true }),
    ],
    { required: true },
  ),
  objList(
    "rollCall",
    "rollCallEntry",
    [str("name", { required: true }), bool("confirmed", { required: true })],
    {
      required: true,
      preview: { select: { title: "name", subtitle: "confirmed" } },
    },
  ),
  points(),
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
  titleBodyList("rights", "right"),
  typed("link", "linkRef"),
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
]);

export const trustPractices = defineSection("trustPractices", "Trust practices", [points("items")]);

export const dataResidency = defineSection("dataResidency", "Data residency", [
  strList("stores", { required: true, description: "What stays in-region." }),
  points(),
  text("note", { required: true }),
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
  text("note", { required: true }),
]);

export const dpaRequest = defineSection("dpaRequest", "DPA request", [
  strList("points", { required: true }),
  typedList("links", "linkRef", { required: true }),
]);

export const disclosure = defineSection("disclosure", "Responsible disclosure", [
  str("contact", { required: true }),
  strList("guidelines", { required: true }),
  typedList("links", "linkRef"),
]);

export const SAFETY_SECTIONS = [
  safetyTracker,
  safePickup,
  accessLog,
  photoConsent,
  verifiedCoaches,
  ratioGuard,
  medicalCard,
  concernButton,
  messagingRules,
  emergencyBroadcast,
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
