import { SCOUTING_VISIBILITY_LABEL, type ScoutingVisibility } from "@academorix/domain";
import { z } from "../core/zod";

import { defineForm } from "../core/define-form";

/*
 * Development forms: a scouting note (console + mobile) and issuing an award. Rules mirror
 * the domain's (`validateScoutingNote`, `checkAwardIssue`) — the API runs those again.
 */

const VISIBILITIES = [
  "coaches",
  "panel",
  "private",
] as const satisfies readonly ScoutingVisibility[];

export const scoutingNoteValues = z.object({
  visibility: z.enum(VISIBILITIES),
  /** Select option ids ("1"–"5"). */
  rating: z.enum(["1", "2", "3", "4", "5"], { message: "Rate potential from 1 to 5" }),
  tags: z.string().check(z.maxLength(200, "Keep tags short")),
  context: z.string().check(z.maxLength(120, "Keep it under 120 characters")),
  body: z
    .string()
    .check(
      z.trim(),
      z.minLength(3, "Write at least a few words"),
      z.maxLength(4000, "Keep notes under 4,000 characters"),
    ),
});
export type ScoutingNoteValues = z.input<typeof scoutingNoteValues>;

/** Form values → the API's note input (tags split on commas). */
export const toScoutingNote = (v: ScoutingNoteValues) => ({
  visibility: v.visibility,
  rating: Number(v.rating),
  tags: v.tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean),
  context: v.context.trim() || null,
  body: v.body.trim(),
});

export const SCOUTING_NOTE_EMPTY: ScoutingNoteValues = {
  visibility: "coaches",
  rating: "3",
  tags: "",
  context: "",
  body: "",
};

export interface ScoutingNoteContext {
  /** Panel members may write panel-only notes. */
  isPanel: boolean;
}

export const scoutingNoteForm = defineForm<typeof scoutingNoteValues, ScoutingNoteContext>({
  id: "development.scouting-note",
  schema: scoutingNoteValues,
  fields: (c) => [
    {
      name: "visibility",
      label: "Who can read it",
      kind: "select",
      required: true,
      options: VISIBILITIES.filter((v) => v !== "panel" || c.isPanel).map((v) => ({
        id: v,
        label: SCOUTING_VISIBILITY_LABEL[v],
      })),
      description: "Never visible to athletes or families.",
    },
    {
      name: "rating",
      label: "Potential",
      kind: "select",
      required: true,
      options: ["1", "2", "3", "4", "5"].map((n) => ({ id: n, label: `${n} / 5` })),
    },
    { name: "tags", label: "Tags", kind: "text", placeholder: "pace, finishing", maxLength: 200 },
    {
      name: "context",
      label: "Where you saw them",
      kind: "text",
      placeholder: "vs Al Wasl Juniors",
      maxLength: 120,
    },
    { name: "body", label: "Note", kind: "textarea", required: true, wide: true, maxLength: 4000 },
  ],
});

export const awardIssueValues = z.object({
  templateId: z.string().check(z.minLength(1, "Choose an award")),
  athleteId: z.string().check(z.minLength(1, "Choose an athlete")),
  level: z.string(),
  period: z.string(),
  reason: z.string().check(z.maxLength(300, "Keep it under 300 characters")),
});
export type AwardIssueValues = z.input<typeof awardIssueValues>;

export interface AwardIssueContext {
  templates: readonly {
    id: string;
    name: string;
    levels: readonly string[];
    oncePerPeriod: boolean;
  }[];
  athletes: readonly { id: string; label: string }[];
  selectedTemplateId: string | null;
}

export const awardIssueForm = defineForm<typeof awardIssueValues, AwardIssueContext>({
  id: "development.award-issue",
  schema: awardIssueValues,
  fields: (c) => {
    const t = c.templates.find((x) => x.id === c.selectedTemplateId) ?? null;
    return [
      {
        name: "templateId",
        label: "Award",
        kind: "select",
        required: true,
        options: c.templates.map((x) => ({ id: x.id, label: x.name })),
      },
      {
        name: "athleteId",
        label: "Athlete",
        kind: "select",
        required: true,
        options: c.athletes.map((a) => ({ id: a.id, label: a.label })),
      },
      {
        name: "level",
        label: "Level",
        kind: "select",
        options: (t?.levels ?? []).map((l) => ({ id: l, label: l })),
        hidden: () => !t || t.levels.length === 0,
      },
      {
        name: "period",
        label: "Period",
        kind: "text",
        placeholder: "September 2026",
        hidden: () => !t?.oncePerPeriod,
      },
      {
        name: "reason",
        label: "Why (shown on the profile)",
        kind: "textarea",
        wide: true,
        maxLength: 300,
      },
    ];
  },
});
