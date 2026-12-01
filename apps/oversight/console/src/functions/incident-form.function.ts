import type {
  AgeBand,
  IncidentAction,
  IncidentKind,
  IncidentPlace,
  InvolvedRole,
} from "@academorix/oversight-api";

import type { IncidentFields } from "./outbox.function.ts";

/*
 * The incident sheet as pure rules (no React: the node test runs this file as it is). An incident is structured on
 * purpose: a name cannot be recognised in a list. The inspector chooses a kind, what was done at once, who was
 * involved by role, an age band only when an athlete was, a published group key only (`u10`, `mixed`, `adult`), when
 * and where, and may add a note of up to 300 characters that never names a person. A worry about a child's safety
 * is different: it asks only whether the report the law asks for was made, and takes no other detail, no note and
 * no place; the authority holds the fact and the time.
 */

export const INCIDENT_KINDS: readonly IncidentKind[] = [
  "injury",
  "fight",
  "immediate_danger",
  "child_safety_worry",
  "threat_to_inspector",
];
export const INCIDENT_ACTIONS: readonly IncidentAction[] = [
  "first_aid_given",
  "emergency_called",
  "activity_stopped",
  "area_cleared",
  "academy_told",
  "left_the_place",
  "nothing_needed",
];
export const INVOLVED_ROLES: readonly InvolvedRole[] = [
  "coach",
  "staff",
  "athlete",
  "parent",
  "visitor",
  "unknown",
];
export const INCIDENT_PLACES: readonly IncidentPlace[] = [
  "pitch",
  "pool",
  "hall",
  "changing_area",
  "entrance",
  "car_park",
  "other",
];
export const AGE_BANDS: readonly AgeBand[] = ["u8", "8_11", "12_15", "16_17"];
export const NOTE_MAX = 300;

/** The published group keys a report may name: `u` and an age (the youngest 6, the oldest 18), `mixed` or `adult`. */
export const GROUP_KEYS: readonly string[] = [
  ...Array.from({ length: 13 }, (_, i) => `u${i + 6}`),
  "mixed",
  "adult",
];
const GROUP_KEY = /^(?:u\d{1,2}|mixed|adult)$/;
export const isGroupKey = (key: string): boolean => GROUP_KEY.test(key);

export interface IncidentDraft {
  kind: IncidentKind | null;
  actions: IncidentAction[];
  involved: InvolvedRole[];
  ageBand: AgeBand | null;
  groupKey: string | null;
  /** The clock time it happened, `HH:MM`, on the day of the visit. */
  at: string;
  where: IncidentPlace | null;
  note: string;
  /** `child_safety_worry`: was the report the law asks for made? `null` until answered. */
  statutory: boolean | null;
}

export const isWorry = (kind: IncidentKind | null): boolean => kind === "child_safety_worry";

/** The clock time `HH:MM` of a moment in the device's own time. */
export function clockOfDate(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(now.getHours())}:${two(now.getMinutes())}`;
}

export function emptyIncident(now: Date): IncidentDraft {
  return {
    kind: null,
    actions: [],
    involved: [],
    ageBand: null,
    groupKey: null,
    at: clockOfDate(now),
    where: null,
    note: "",
    statutory: null,
  };
}

/** A list with `value` put in or taken out, in the list's own order. */
export function toggled<T extends string>(list: readonly T[], value: T, order: readonly T[]): T[] {
  const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  return order.filter((v) => next.includes(v));
}

/** Changing the kind clears what the new kind does not take, so nothing hidden is sent. */
export function withKind(draft: IncidentDraft, kind: IncidentKind): IncidentDraft {
  if (!isWorry(kind)) return { ...draft, kind, statutory: null };
  return {
    ...draft,
    kind,
    actions: [],
    involved: [],
    ageBand: null,
    groupKey: null,
    where: null,
    note: "",
  };
}

/** Taking "athlete" off the people involved takes the age band with it. */
export function withInvolved(draft: IncidentDraft, role: InvolvedRole): IncidentDraft {
  const involved = toggled(draft.involved, role, INVOLVED_ROLES);
  return { ...draft, involved, ageBand: involved.includes("athlete") ? draft.ageBand : null };
}

export type IncidentProblem =
  | "kind"
  | "actions"
  | "involved"
  | "where"
  | "at"
  | "note_long"
  | "note_person"
  | "statutory";

/** What is wrong with the draft, as a set (empty: it can be sent). `holdsAPerson` is the shared helper. */
export function incidentProblems(
  draft: IncidentDraft,
  holdsAPerson: (text: string) => boolean,
  now: Date,
): ReadonlySet<IncidentProblem> {
  const out = new Set<IncidentProblem>();
  if (!draft.kind) {
    out.add("kind");
    return out;
  }
  if (!/^\d{2}:\d{2}$/.test(draft.at) || atOf(draft.at, now) === null) out.add("at");
  else if ((atOf(draft.at, now) as Date).getTime() > now.getTime()) out.add("at");
  if (isWorry(draft.kind)) {
    if (draft.statutory === null) out.add("statutory");
    return out;
  }
  if (draft.actions.length === 0) out.add("actions");
  if (draft.involved.length === 0) out.add("involved");
  if (!draft.where) out.add("where");
  const note = draft.note.trim();
  if (note.length > NOTE_MAX) out.add("note_long");
  else if (note && holdsAPerson(note)) out.add("note_person");
  return out;
}

/** The moment `HH:MM` on the day of `now` (the device's own time), or `null` when it is not a time. */
export function atOf(clock: string, now: Date): Date | null {
  const m = /^(\d{2}):(\d{2})$/.exec(clock);
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) return null;
  const at = new Date(now);
  at.setHours(hours, minutes, 0, 0);
  return at;
}

/**
 * What the sheet sends. A worry carries only the kind, the time and whether the report was made; every other field
 * is absent, so no detail of any kind can reach the contract from this sheet.
 */
export function incidentFields(draft: IncidentDraft, now: Date): IncidentFields {
  const at = (atOf(draft.at, now) ?? now).toISOString();
  if (draft.kind === "child_safety_worry")
    return { kind: "child_safety_worry", at, statutoryReportMade: draft.statutory === true };
  const note = draft.note.trim();
  return {
    kind: draft.kind as Exclude<IncidentKind, "child_safety_worry">,
    at,
    actionTaken: draft.actions,
    involved: draft.involved,
    ...(draft.involved.includes("athlete") && draft.ageBand ? { ageBand: draft.ageBand } : {}),
    ...(draft.groupKey && isGroupKey(draft.groupKey) ? { groupKey: draft.groupKey } : {}),
    where: draft.where as IncidentPlace,
    ...(note ? { note } : {}),
  };
}

/** The hours within which a first and a second person must act on an immediate danger (assumed answer 4). */
export const MEASURE_SECOND_PERSON_HOURS = 24;
