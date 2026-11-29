import { z } from "../core/zod";

import { defineForm } from "../core/define-form";
import type { FieldOption } from "../core/fields";

/*
 * Console Teams → bulk "Change a field" (T19): pick one field (head coach, age group, level or
 * capacity), then its value; every selected team gets it. The console renders it with SchemaForm
 * (ACA-166); the head coach is a `select` the screen binds to its staff picker. Only the picked
 * field's value is shown and checked. Every label and message comes from the console's own
 * en/ar/ru keys through `TeamChangeFieldWords`.
 */

/** The fields a bulk change can set. A team never changes branch here. */
export const TEAM_BULK_FIELDS = ["headCoach", "ageGroup", "level", "capacity"] as const;
export type TeamBulkFieldId = (typeof TEAM_BULK_FIELDS)[number];

export const TEAM_CAPACITY_MIN = 1;
export const TEAM_CAPACITY_MAX = 200;
export const TEAM_AGE_GROUP_MAX = 40;

/** The console's words for the form, already translated. */
export interface TeamChangeFieldWords {
  field: string;
  /** "Every selected team gets this value…": under the field picker. */
  note: string;
  headCoach: string;
  /** "The previous head coach stays on each team as an assistant…": under the coach picker. */
  headCoachNote: string;
  ageGroup: string;
  ageGroupPlaceholder: string;
  level: string;
  capacity: string;
  capacityRange: string;
  fieldRequired: string;
  headCoachRequired: string;
  ageGroupRequired: string;
  levelRequired: string;
}

/** The pickers' options: the field names, the academy's staff and the team levels. */
export interface TeamChangeFieldContext {
  fields: readonly FieldOption[];
  coaches: readonly FieldOption[];
  levels: readonly FieldOption[];
}

/** A capacity as typed, rounded to whole places (the number field allows decimals). */
export const wholePlaces = (n: number) => Math.round(n);

export function teamChangeFieldSchema(w: TeamChangeFieldWords) {
  return z
    .object({
      field: z.enum(TEAM_BULK_FIELDS, { error: w.fieldRequired }),
      headCoach: z.nullable(z.string()),
      ageGroup: z.string().check(z.maxLength(TEAM_AGE_GROUP_MAX)),
      level: z.nullable(z.string()),
      capacity: z.nullable(z.number()),
    })
    .check(
      z.superRefine((v, ctx) => {
        if (v.field === "headCoach" && !v.headCoach)
          ctx.addIssue({ code: "custom", path: ["headCoach"], message: w.headCoachRequired });
        if (v.field === "ageGroup" && v.ageGroup.trim() === "")
          ctx.addIssue({ code: "custom", path: ["ageGroup"], message: w.ageGroupRequired });
        if (v.field === "level" && !v.level)
          ctx.addIssue({ code: "custom", path: ["level"], message: w.levelRequired });
        if (v.field === "capacity") {
          const n = v.capacity === null ? Number.NaN : wholePlaces(v.capacity);
          if (!(Number.isInteger(n) && n >= TEAM_CAPACITY_MIN && n <= TEAM_CAPACITY_MAX))
            ctx.addIssue({ code: "custom", path: ["capacity"], message: w.capacityRange });
        }
      }),
    );
}
export type TeamChangeFieldValues = z.input<ReturnType<typeof teamChangeFieldSchema>>;
export type TeamChangeFieldOutput = z.output<ReturnType<typeof teamChangeFieldSchema>>;

/** Nothing picked yet: the field picker is the only thing to fill in. */
export const TEAM_CHANGE_FIELD_DEFAULTS = {
  field: "",
  headCoach: null,
  ageGroup: "",
  level: null,
  capacity: null,
} as unknown as TeamChangeFieldValues;

/** The write's one value, for the picked field only (age group trimmed, capacity whole). */
export function teamChangeFieldPatch(v: TeamChangeFieldOutput): {
  headCoachStaffId?: string;
  ageGroup?: string;
  level?: string;
  capacity?: number;
} {
  switch (v.field) {
    case "headCoach":
      return { headCoachStaffId: v.headCoach ?? "" };
    case "ageGroup":
      return { ageGroup: v.ageGroup.trim() };
    case "level":
      return { level: v.level ?? "" };
    case "capacity":
      return { capacity: wholePlaces(v.capacity ?? 0) };
  }
}

export function teamChangeFieldForm(w: TeamChangeFieldWords) {
  const not = (f: TeamBulkFieldId) => (v: TeamChangeFieldValues) => v.field !== f;
  return defineForm<ReturnType<typeof teamChangeFieldSchema>, TeamChangeFieldContext>({
    id: "teams.change-field",
    schema: teamChangeFieldSchema(w),
    fields: (c) => [
      {
        name: "field",
        label: w.field,
        description: w.note,
        kind: "select",
        required: true,
        wide: true,
        options: c.fields,
      },
      {
        name: "headCoach",
        label: w.headCoach,
        description: w.headCoachNote,
        kind: "select",
        required: true,
        wide: true,
        options: c.coaches,
        hidden: not("headCoach"),
      },
      {
        name: "ageGroup",
        label: w.ageGroup,
        placeholder: w.ageGroupPlaceholder,
        kind: "text",
        required: true,
        wide: true,
        maxLength: TEAM_AGE_GROUP_MAX,
        hidden: not("ageGroup"),
      },
      {
        name: "level",
        label: w.level,
        kind: "select",
        required: true,
        wide: true,
        options: c.levels,
        hidden: not("level"),
      },
      {
        name: "capacity",
        label: w.capacity,
        description: w.capacityRange,
        kind: "number",
        required: true,
        wide: true,
        min: TEAM_CAPACITY_MIN,
        max: TEAM_CAPACITY_MAX,
        hidden: not("capacity"),
      },
    ],
  });
}
