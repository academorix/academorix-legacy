import { formFromStored, storedFormSchema, type StoredForm } from "@academorix/forms/stored";

/*
 * Pure rules of the forms service (row 12.37, ADR 0027): which submission targets exist, and how
 * an editor's document becomes the stored one. No I/O here; definitions.ts owns storage.
 */

/** Where a submission can go. The target's owner checks it again on arrival (decision D-5). */
export const FORM_SUBMIT_TARGETS = ["people.registration", "enrollment.application"] as const;
export type FormSubmitTarget = (typeof FORM_SUBMIT_TARGETS)[number];

/** Form keys share the document's key rule. */
export const FORM_KEY = /^[a-z][a-zA-Z0-9_]{0,63}$/;

/**
 * The kinds of document the engine holds (IN-10, ask A2): a `form` answers to a submission target, a
 * `checklist` is one checklist module (./checklist.ts). A key is held by one kind only.
 */
export const FORM_KINDS = ["form", "checklist"] as const;
export type FormKind = (typeof FORM_KINDS)[number];

/** Keys a form cannot take because a route of their own uses the word (`GET /forms/checklists`). */
export const RESERVED_FORM_KEYS: readonly string[] = ["checklists"];

export type PrepareResult =
  | { ok: true; document: StoredForm }
  | { ok: false; issues: { path: string; message: string }[] };

/**
 * Validate an editor's document for `key` at `version`. The URL key and the server-chosen version
 * win over whatever the client sent, so a draft can't claim another form or a used version.
 */
export function prepareDocument(input: unknown, key: string, version: number): PrepareResult {
  const doc = input && typeof input === "object" ? { ...(input as object), key, version } : input;
  const r = storedFormSchema.safeParse(doc);
  if (!r.success)
    return {
      ok: false,
      issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
  if (!(FORM_SUBMIT_TARGETS as readonly string[]).includes(r.data.submit.target))
    return {
      ok: false,
      issues: [{ path: "submit.target", message: "Choose where this form's answers go." }],
    };
  return { ok: true, document: r.data };
}

/** The version a new draft gets: one past the highest published (or 1). */
export const nextVersion = (publishedVersions: readonly number[]): number =>
  Math.max(0, ...publishedVersions) + 1;

/** Field count of a document, for the audit record (never the content). */
export const fieldCount = (doc: StoredForm): number =>
  doc.sections.reduce((n, s) => n + s.fields.length, 0);

export type CheckAnswersResult =
  | { ok: true; answers: Record<string, unknown> }
  | { ok: false; errors: { field: string; message: string }[] };

/**
 * A submission checked against the version it was made with: the same rules the renderers run
 * (required, length / range, options, visibility), hidden fields dropped from the output.
 */
export function checkAnswers(doc: StoredForm, answers: unknown): CheckAnswersResult {
  const values = answers && typeof answers === "object" && !Array.isArray(answers) ? answers : {};
  const r = formFromStored(doc, { locales: ["en"] }).schema.safeParse(values);
  if (r.success) return { ok: true, answers: r.data as Record<string, unknown> };
  return {
    ok: false,
    errors: r.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
  };
}
