import {
  injuryStatusIntents,
  type InjuryStatusWord,
  type Iso,
  type NotificationIntent,
} from "@academorix/domain";

/*
 * An athlete's availability changed because medical staff recorded an injury or a clearance
 * (notification gap NL8). SPECIAL CATEGORY. Pure, so the rules are tested on their own; `api.ts`
 * resolves the people and hands the intents over after the write committed.
 *
 * What changes count: the status word (injured · available · cleared), or the pre-participation
 * clearance coming back into date ("clearance_valid"). Nothing else: a second injury while already
 * injured, a restriction edit or a card / profile save says nothing.
 * Who hears it (the "Clearances + injuries" PII row): the athlete's guardians, the athlete
 * themself when 18 or over, and the coaches of the athlete's teams. Never the medical staff who
 * recorded it (they know), never anyone outside those.
 * What it says: "Availability update" and the status word. Never the injury label (a diagnosis),
 * a restriction, a clinician, a reference or the child's name.
 */

export interface StatusSnapshot {
  /** available | injured | cleared */
  status: string;
  /** valid | expired | unknown (the pre-participation clearance) */
  clearance: string;
}

const WORDS = new Set(["injured", "available", "cleared"]);

export function statusWordChange(
  before: StatusSnapshot,
  after: StatusSnapshot,
): InjuryStatusWord | null {
  if (after.status !== before.status && WORDS.has(after.status))
    return after.status as InjuryStatusWord;
  if (after.clearance === "valid" && before.clearance !== "valid") return "clearance_valid";
  return null;
}

export interface StatusAudience {
  guardianUserIds: readonly string[];
  athleteUserId: string | null;
  age: number;
  teamIds: readonly string[];
}

export function statusRecipients(
  x: StatusAudience,
  staff: readonly { userId: string; kind: string; teamIds: readonly string[] }[],
  actorUserId: string,
): string[] {
  const teams = new Set(x.teamIds);
  const coaches = staff
    .filter((s) => s.kind === "staff" && s.teamIds.some((t) => teams.has(t)))
    .map((s) => s.userId);
  const self = x.athleteUserId && x.age >= 18 ? [x.athleteUserId] : [];
  return [...new Set([...x.guardianUserIds, ...self, ...coaches])].filter(
    (u) => !!u && u !== actorUserId,
  );
}

export function statusNotices(input: {
  recordId: string;
  athleteId: string;
  before: StatusSnapshot;
  after: StatusSnapshot;
  recipientUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const status = statusWordChange(input.before, input.after);
  if (!status) return [];
  return injuryStatusIntents({
    recordId: input.recordId,
    athleteId: input.athleteId,
    status,
    recipientUserIds: input.recipientUserIds,
    at: input.at,
  });
}
