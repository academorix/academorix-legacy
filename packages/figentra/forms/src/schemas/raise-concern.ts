import { z } from "../core/zod";

import { defineForm } from "../core/define-form";
import type { FieldOption } from "../core/fields";

/*
 * Console "Raise a concern" (safety, for staff who can't read safeguarding cases): the athlete,
 * what it is about, how urgent, and what happened. The console renders it with SchemaForm
 * (ACA-166); the athlete is a `select` the screen binds to its record picker. Every label and
 * message comes from the console's own en/ar/ru keys through `RaiseConcernWords`.
 */

/** The console's words for the form, already translated. */
export interface RaiseConcernWords {
  athlete: string;
  athletePlaceholder: string;
  category: string;
  urgency: string;
  whatHappened: string;
  whatHappenedPlaceholder: string;
  athleteRequired: string;
  categoryRequired: string;
  urgencyRequired: string;
  summaryTooShort: string;
}

/** The pickers' options: the caller's athletes, the concern categories and the urgencies. */
export interface RaiseConcernContext {
  athletes: readonly FieldOption[];
  categories: readonly FieldOption[];
  urgencies: readonly FieldOption[];
}

/** A concern needs at least this much said about it (trimmed). */
export const CONCERN_SUMMARY_MIN = 10;

export function raiseConcernSchema(w: RaiseConcernWords) {
  return z.object({
    athleteId: z.string().check(z.minLength(1, w.athleteRequired)),
    category: z.string().check(z.minLength(1, w.categoryRequired)),
    severity: z.string().check(z.minLength(1, w.urgencyRequired)),
    summary: z.string().check(z.trim(), z.minLength(CONCERN_SUMMARY_MIN, w.summaryTooShort)),
  });
}
export type RaiseConcernValues = z.input<ReturnType<typeof raiseConcernSchema>>;

/** A new concern starts at "medium", as the hand-built form did. */
export const RAISE_CONCERN_DEFAULTS: RaiseConcernValues = {
  athleteId: "",
  category: "",
  severity: "medium",
  summary: "",
};

export function raiseConcernForm(w: RaiseConcernWords) {
  return defineForm<ReturnType<typeof raiseConcernSchema>, RaiseConcernContext>({
    id: "safety.raise-concern",
    schema: raiseConcernSchema(w),
    fields: (c) => [
      {
        name: "athleteId",
        label: w.athlete,
        placeholder: w.athletePlaceholder,
        kind: "select",
        required: true,
        wide: true,
        options: c.athletes,
      },
      {
        name: "category",
        label: w.category,
        kind: "select",
        required: true,
        wide: true,
        options: c.categories,
      },
      {
        name: "severity",
        label: w.urgency,
        kind: "select",
        required: true,
        wide: true,
        options: c.urgencies,
      },
      {
        name: "summary",
        label: w.whatHappened,
        placeholder: w.whatHappenedPlaceholder,
        kind: "textarea",
        required: true,
        wide: true,
      },
    ],
  });
}
