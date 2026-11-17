import type { ClockTime, IsoDate } from "@academorix/oversight-api";

/*
 * What is wrong or worth knowing about sending one inspector to one branch on one day at one time, from what the
 * plan options already carry (`getInspectionPlanOptions`: their visits from today, leave, how many of the
 * academy's last visits they made in a row, a declared conflict, the authority's rule for a run). Pure. The server
 * still decides (a refusal comes back beside the field); this says it before the press, in the same terms.
 *
 *   blocking  the server will refuse: a declared conflict, leave, a clash, and a run when the rule is enforced
 *   advisory  allowed, said in words: a run when it is only a warning, another area the same day, an office
 *             that is not theirs
 */

export interface InspectorFacts {
  officeIds: readonly string[];
  conflict?: boolean;
  inARow?: number;
  visits: readonly { id: string; date: IsoDate; time: ClockTime; areaId: string }[];
  leave: readonly { from: IsoDate; to: IsoDate }[];
}

export type PlanConflict =
  | { code: "declared_conflict" }
  | { code: "on_leave"; from: IsoDate; to: IsoDate }
  | { code: "clash"; time: ClockTime }
  | { code: "in_a_row"; made: number; max: number; enforced: boolean }
  | { code: "other_area"; count: number }
  | { code: "outside_office" };

const minutes = (time: ClockTime) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function planConflicts(input: {
  inspector: InspectorFacts;
  /** The chosen day and time: empty while not chosen. */
  day: string;
  time: string;
  /** How long a visit keeps an inspector busy, in minutes (`options.visitMinutes`). */
  visitMinutes: number;
  branch: { areaId: string; officeId: string } | undefined;
  rotation: { maxInARow: number; enforced: boolean } | undefined;
}): PlanConflict[] {
  const { inspector, day, time, visitMinutes, branch, rotation } = input;
  const out: PlanConflict[] = [];
  if (inspector.conflict) out.push({ code: "declared_conflict" });
  const dayOk = DAY.test(day);
  if (dayOk) {
    const leave = inspector.leave.find((l) => l.from <= day && day <= l.to);
    if (leave) out.push({ code: "on_leave", from: leave.from, to: leave.to });
  }
  if (dayOk && CLOCK.test(time)) {
    const clash = inspector.visits.find(
      (v) => v.date === day && Math.abs(minutes(v.time) - minutes(time)) < visitMinutes,
    );
    if (clash) out.push({ code: "clash", time: clash.time });
  }
  if (rotation && (inspector.inARow ?? 0) >= rotation.maxInARow)
    out.push({
      code: "in_a_row",
      made: inspector.inARow ?? 0,
      max: rotation.maxInARow,
      enforced: rotation.enforced,
    });
  if (dayOk && branch) {
    const elsewhere = inspector.visits.filter((v) => v.date === day && v.areaId !== branch.areaId);
    if (elsewhere.length) out.push({ code: "other_area", count: elsewhere.length });
  }
  if (branch && !inspector.officeIds.includes(branch.officeId))
    out.push({ code: "outside_office" });
  return out;
}

/** The server refuses these; the others are said and allowed. */
export function isBlocking(conflict: PlanConflict): boolean {
  switch (conflict.code) {
    case "declared_conflict":
    case "on_leave":
    case "clash":
      return true;
    case "in_a_row":
      return conflict.enforced;
    default:
      return false;
  }
}

/** The short flag an inspector carries in the picker before a day is chosen: a run, or a declared conflict. */
export function inspectorFlag(
  inspector: Pick<InspectorFacts, "conflict" | "inARow">,
  rotation: { maxInARow: number } | undefined,
): "declared_conflict" | "in_a_row" | null {
  if (inspector.conflict) return "declared_conflict";
  if (rotation && (inspector.inARow ?? 0) >= rotation.maxInARow) return "in_a_row";
  return null;
}
