import type { Id, IncidentDraft, IncidentKind } from "@academorix/domain";
import { INCIDENT_KIND_LABELS, validateIncidentDraft } from "@academorix/domain";

/** "HH:MM" on a 24-hour clock, from the device's local time. */
export const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** "HH:MM" on `now`'s day → ISO, or null when it doesn't parse. */
export function todayAt(v: string, now: Date): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const d = new Date(now);
  d.setHours(h, min, 0, 0);
  return d.toISOString();
}

export interface IncidentFormFields {
  athleteId: Id<"athlete"> | null;
  eventId: Id<"event"> | null;
  kind: IncidentKind;
  /** The time field as typed, "HH:MM". */
  at: string;
  location: string;
  /** The session's venue, when the report is for a session. */
  venue: string | undefined;
  bodyPart: string;
  description: string;
  firstAid: string;
  concussion: boolean;
  outcome: string;
}

/** The report as the domain checks and the server takes it; null until an athlete is chosen. */
export function buildIncidentDraft(f: IncidentFormFields, now: Date): IncidentDraft | null {
  if (!f.athleteId) return null;
  return {
    athleteId: f.athleteId,
    eventId: f.eventId,
    kind: f.kind,
    occurredAt: todayAt(f.at, now) ?? "invalid",
    location: f.location.trim() || f.venue || "",
    bodyPart: f.bodyPart.trim() || null,
    description: f.description.trim(),
    firstAidGiven: f.firstAid.trim(),
    suspectedConcussion: f.concussion,
    outcome: f.outcome.trim(),
  };
}

/** The field a domain rule is about. A stable code: the step a problem belongs to never depends on wording. */
export type IncidentField =
  | "kind"
  | "when"
  | "future"
  | "bodyPart"
  | "concussion"
  | "description"
  | "firstAid";

/** Which step of the form each field is on (what happened and when on 2, the account of it on 3). */
export const INCIDENT_FIELD_STEP: Record<IncidentField, 2 | 3> = {
  kind: 2,
  when: 2,
  future: 2,
  bodyPart: 2,
  concussion: 2,
  description: 3,
  firstAid: 3,
};

/**
 * The first field the domain's rules (`validateIncidentDraft`) would refuse, in the same order, by code.
 * `incident-report-model.test.ts` pins that this agrees with the domain on every case.
 */
export function incidentFieldProblem(d: IncidentDraft, now: Date): IncidentField | null {
  if (!(d.kind in INCIDENT_KIND_LABELS)) return "kind";
  if (Number.isNaN(Date.parse(d.occurredAt))) return "when";
  if (d.occurredAt > now.toISOString()) return "future";
  if (d.description.trim().length < 15) return "description";
  if (d.kind === "injury" && !d.bodyPart?.trim()) return "bodyPart";
  if (!d.firstAidGiven.trim()) return "firstAid";
  if (d.suspectedConcussion && d.kind !== "injury") return "concussion";
  return null;
}

export type IncidentIssue =
  | { step: 1; reason: "chooseAthlete" }
  | { step: 2; reason: "where" }
  | { step: 2 | 3; reason: "sentence"; field: IncidentField | null; sentence: string }
  | { step: 3; reason: "outcome" };

/**
 * The first problem and the step it belongs to. The step comes from the field code, never from the
 * domain's sentence (which is only the text to show). A refusal the codes do not know yet (a new domain
 * rule) goes to step 2 with its sentence, so the coach is never stuck and never sent blind.
 */
export function firstIncidentIssue(draft: IncidentDraft | null, now: Date): IncidentIssue | null {
  if (!draft) return { step: 1, reason: "chooseAthlete" };
  if (!draft.location) return { step: 2, reason: "where" };
  const sentence = validateIncidentDraft(draft, now);
  if (sentence) {
    const field = incidentFieldProblem(draft, now);
    // The domain checks the account (step 3) before the body part (step 2). A problem on an earlier
    // step must stop Next on that step, so look again with the step-3 fields made valid: whatever
    // is still refused sits on step 2 and is the one to show first.
    if (field && INCIDENT_FIELD_STEP[field] === 3) {
      const settled: IncidentDraft = {
        ...draft,
        description: draft.description.trim().length >= 15 ? draft.description : "x".repeat(15),
        firstAidGiven: draft.firstAidGiven.trim() ? draft.firstAidGiven : "x",
      };
      const earlier = validateIncidentDraft(settled, now);
      const earlierField = earlier ? incidentFieldProblem(settled, now) : null;
      if (earlier && earlierField && INCIDENT_FIELD_STEP[earlierField] === 2) {
        return { step: 2, reason: "sentence", field: earlierField, sentence: earlier };
      }
    }
    return { step: field ? INCIDENT_FIELD_STEP[field] : 2, reason: "sentence", field, sentence };
  }
  if (!draft.outcome) return { step: 3, reason: "outcome" };
  return null;
}
