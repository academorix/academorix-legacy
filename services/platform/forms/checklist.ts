import { createHash } from "node:crypto";

import * as z from "zod";

/*
 * The checklist kind of the forms engine (IN-10, ADR 0027, asks A2 to A5 and A10 of
 * docs/oversight/BACKEND-BRIEF.md section 8). One checklist engine: inspection modules, academy
 * self-assessments and Workforce checklists are documents of this service, never a second form
 * builder. A checklist document is one module: items written once, versioned by the same draft and
 * publish rules as a form (a draft is highest published + 1, a published row is never changed).
 *
 * The item shape is the one `@academorix/oversight-api` reads (`ChecklistModule`,
 * `ChecklistPackItem`, contracts/checklist-packs.ts). What an answer means (its outcome, whether it
 * needs evidence, the finding a "not met" proposes) is the pure module
 * `@academorix/oversight-api/checklist`, which the phone and the server both run; this file checks
 * the authoring only (A9: forms validates the definition, the consumer stores the answers).
 *
 * Closed lists here are the engine's own (answer types, evidence, severity, counts, samples). Section,
 * pillar, sport, facility and visit-kind keys are the consumer's words: they are checked as keys and
 * the consumer checks the value. Pure apart from the content hash: no I/O, no clock.
 */

export const CHECKLIST_FORMAT = 1;

/** The answer types an item can take (A3); the order is the authoring picker's. */
export const CHECKLIST_ANSWER_TYPES = [
  "outcome",
  "yes_no",
  "choice",
  "multi_choice",
  "number",
  "text",
  "note",
  "date",
  "photo",
  "video",
  "voice",
  "count",
  "stopwatch",
  "sample",
  "on_file",
  "scan",
  "signature",
] as const;
export type ChecklistAnswerType = (typeof CHECKLIST_ANSWER_TYPES)[number];

export const CHECKLIST_MODULE_SOURCES = ["core", "sport", "facility", "kind"] as const;
export const CHECKLIST_SEVERITIES = ["critical", "major", "minor"] as const;
export const EVIDENCE_WHEN = ["never", "always", "when_not_met"] as const;
export const EVIDENCE_TYPES = ["photo", "video", "voice"] as const;
/** What a count counts: adults or equipment, never children (a count of children is suppressed elsewhere). */
export const COUNT_SUBJECTS = [
  "coaches",
  "first_aiders",
  "equipment",
  "exits",
  "adults_on_duty",
] as const;
/** What a sample is drawn from: adults' files and equipment checks only. */
export const SAMPLE_SOURCES = ["staff_files", "equipment_checks", "session_registers"] as const;

/** The most items one module holds, and the most options one item offers. */
export const CHECKLIST_LIMITS = { items: 300, options: 20, evidence: 10, sample: 50 } as const;

/**
 * A locale key: a language (two or three letters), an optional script and an optional region, so
 * `en`, `fil`, `zh-Hans` and `pt-BR` all pass (A10).
 */
export const CHECKLIST_LOCALE = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/;

/** A key the consumer gives meaning to (`safeguarding`, `pool`, `follow_up`, `football`). */
const KEY = /^[a-z][a-z0-9_]{0,63}$/;
/** A standard's key: dotted, its first part is the pillar (`safeguarding.dsl`). */
const STANDARD_KEY = /^[a-z][a-z0-9_]{0,63}(\.[a-z0-9_]{1,64}){0,4}$/;

const key = () => z.string().regex(KEY, "Use lower-case letters, digits and _.");

const localizedText = (max: number) =>
  z
    .record(
      z.string().regex(CHECKLIST_LOCALE, "Not a language key."),
      z.string().trim().min(1).max(max),
    )
    .refine((r) => Object.keys(r).length > 0, "Add the wording in at least one language.");

const conditionSchema = z.discriminatedUnion("fact", [
  z.object({ fact: z.literal("facility"), facility: key(), present: z.boolean() }).strict(),
  z.object({ fact: z.literal("sport"), sport: key() }).strict(),
  z.object({ fact: z.literal("visit_kind"), kind: key() }).strict(),
]);

const optionSchema = z
  .object({
    id: key(),
    label: localizedText(200),
    countsAsNotMet: z.boolean().optional(),
  })
  .strict();

const evidenceSchema = z
  .object({
    when: z.enum(EVIDENCE_WHEN),
    types: z.array(z.enum(EVIDENCE_TYPES)).max(EVIDENCE_TYPES.length),
    max: z.number().int().min(0).max(CHECKLIST_LIMITS.evidence),
  })
  .strict();

export const checklistItemSchema = z
  .object({
    key: key(),
    section: key(),
    text: localizedText(500),
    guidance: localizedText(2000).optional(),
    standardKey: z.string().regex(STANDARD_KEY, "Not a standard's key."),
    clause: z.string().trim().min(1).max(64).optional(),
    type: z.enum(CHECKLIST_ANSWER_TYPES),
    options: z.array(optionSchema).max(CHECKLIST_LIMITS.options).optional(),
    notMetWhen: z.enum(["yes", "no"]).optional(),
    range: z
      .object({
        min: z.number().finite().optional(),
        max: z.number().finite().optional(),
        unit: z.string().trim().min(1).max(16),
      })
      .strict()
      .optional(),
    pastDateIsNotMet: z.boolean().optional(),
    countOf: z.enum(COUNT_SUBJECTS).optional(),
    maxMs: z.number().int().min(1).max(3_600_000).optional(),
    sample: z
      .object({
        source: z.enum(SAMPLE_SOURCES),
        size: z.number().int().min(1).max(CHECKLIST_LIMITS.sample),
      })
      .strict()
      .optional(),
    evidence: evidenceSchema,
    severity: z.enum(CHECKLIST_SEVERITIES),
    replyDays: z.number().int().min(1).max(365).optional(),
    replyHours: z.number().int().min(1).max(720).optional(),
    gate: z.boolean(),
    pillar: key(),
    weight: z.number().finite().min(0).max(100),
    onFile: z.boolean(),
    onFileKey: key().optional(),
    condition: conditionSchema.optional(),
  })
  .strict();

export const storedChecklistSchema = z
  .object({
    format: z.literal(CHECKLIST_FORMAT),
    kind: z.literal("checklist"),
    key: z.string().regex(/^[a-z][a-zA-Z0-9_]{0,63}$/),
    version: z.number().int().min(1),
    title: localizedText(200),
    source: z.enum(CHECKLIST_MODULE_SOURCES),
    sport: key().optional(),
    facility: key().optional(),
    visitKind: key().optional(),
    appliesWhen: conditionSchema.optional(),
    items: z
      .array(checklistItemSchema)
      .min(1, "Add at least one item.")
      .max(CHECKLIST_LIMITS.items),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });

    if (doc.source === "sport" && !doc.sport) issue(["sport"], "Name the sport of this module.");
    if (doc.source === "facility" && !doc.facility)
      issue(["facility"], "Name the facility of this module.");
    if (doc.source === "kind" && !doc.visitKind)
      issue(["visitKind"], "Name the kind of visit of this module.");

    const seen = new Set<string>();
    doc.items.forEach((item, i) => {
      const at = (field: string) => ["items", i, field];
      if (seen.has(item.key)) issue(at("key"), "Two items have the same key.");
      seen.add(item.key);

      const choosing = item.type === "choice" || item.type === "multi_choice";
      if (choosing) {
        const ids = (item.options ?? []).map((o) => o.id);
        if (ids.length < 2) issue(at("options"), "Give at least two choices.");
        if (new Set(ids).size !== ids.length) issue(at("options"), "Two choices have the same id.");
      } else if (item.options !== undefined)
        issue(at("options"), "Only a choice item has choices.");

      if (item.type !== "yes_no" && item.notMetWhen !== undefined)
        issue(at("notMetWhen"), "Only a yes or no item says which answer is not met.");
      if (item.type === "number" && !item.range) issue(at("range"), "Give the unit of the number.");
      if (item.range && item.range.min !== undefined && item.range.max !== undefined)
        if (item.range.min > item.range.max) issue(at("range"), "The lowest is above the highest.");
      if (item.type !== "date" && item.pastDateIsNotMet !== undefined)
        issue(at("pastDateIsNotMet"), "Only a date item reads a past date.");
      if (item.type === "count" && !item.countOf) issue(at("countOf"), "Say what is counted.");
      if (item.type !== "count" && item.countOf !== undefined)
        issue(at("countOf"), "Only a count item counts.");
      if (item.type !== "stopwatch" && item.maxMs !== undefined)
        issue(at("maxMs"), "Only a stopwatch item has a longest time.");
      if (item.type === "sample" && !item.sample)
        issue(at("sample"), "Say what the sample is drawn from.");
      if (item.type !== "sample" && item.sample !== undefined)
        issue(at("sample"), "Only a sample item draws a sample.");

      const ev = item.evidence;
      if (ev.when === "never" && (ev.types.length > 0 || ev.max > 0))
        issue(at("evidence"), "An item that never needs evidence takes none.");
      if (ev.when !== "never" && (ev.types.length === 0 || ev.max < 1))
        issue(at("evidence"), "Say which evidence it takes and how many files.");
      if (new Set(ev.types).size !== ev.types.length)
        issue(at("evidence"), "An evidence type is listed twice.");

      if (item.replyDays !== undefined && item.replyHours !== undefined)
        issue(at("replyHours"), "Give the time to reply in days or in hours, not both.");
      if (item.onFile && !item.onFileKey)
        issue(at("onFileKey"), "Name the record the fact is read from.");
      if (!item.onFile && item.onFileKey !== undefined)
        issue(at("onFileKey"), "Only an item answered from records names one.");
      if (item.onFile !== (item.type === "on_file"))
        issue(at("onFile"), "An item answered from records is of type on file.");
      if (item.standardKey.split(".")[0] !== item.pillar)
        issue(at("pillar"), "The pillar is the first part of the standard's key.");
    });
  });

export type StoredChecklist = z.infer<typeof storedChecklistSchema>;
export type StoredChecklistItem = z.infer<typeof checklistItemSchema>;

export type PrepareChecklistResult =
  | { ok: true; document: StoredChecklist }
  | { ok: false; issues: { path: string; message: string }[] };

/**
 * Validate an editor's checklist for `key` at `version`. As with a form, the URL key and the
 * server-chosen version win over what the client sent, and the kind is always `checklist`.
 */
export function prepareChecklist(
  input: unknown,
  key: string,
  version: number,
): PrepareChecklistResult {
  const doc =
    input && typeof input === "object" && !Array.isArray(input)
      ? { ...(input as object), key, version }
      : input;
  const r = storedChecklistSchema.safeParse(doc);
  if (r.success) return { ok: true, document: r.data };
  return {
    ok: false,
    issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  };
}

/** Item count of a checklist, for the audit record (never the content). */
export const checklistItemCount = (doc: StoredChecklist): number => doc.items.length;

/** JSON with object keys sorted, so the same content always gives the same text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

/**
 * The content hash of a published checklist version (A5): sha256 of its canonical JSON. A visit
 * pins it beside the version and a phone sends it back as the `etag` of what it holds; a new
 * version always has a new hash, and the same document always the same one.
 */
export const checklistContentHash = (doc: StoredChecklist): string =>
  createHash("sha256").update(canonicalJson(doc)).digest("hex");
