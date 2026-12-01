import type { Handover, HandoverChecks } from "@academorix/api";

/*
 * The Handover notes today widget's rules (ACA-1507; board console-recognition IdeaShiftHandover,
 * "Handover notes today"). Pure, so the widget test needs no screen. The server decides who sees
 * what (workforce.view holders, narrowed to their venues); this only orders and words it.
 */

/** The stable codes the server answers while the module or the feature is off. */
export const HANDOVER_OFF_CODES: readonly string[] = [
  "workforce_module_off",
  "workforce_handover_off",
];

/** The start of the viewer's day (local midnight) as an ISO instant: "today" for the list. */
export function startOfToday(now: Date): string {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

export type HandoverCheckKey = keyof HandoverChecks;

/** The checks a reader must notice: an issue reported, keys / pickups / equipment not done. */
export function attentionChecks(checks: HandoverChecks): HandoverCheckKey[] {
  const out: HandoverCheckKey[] = [];
  if (!checks.keysReturned) out.push("keysReturned");
  if (!checks.pickupsDone) out.push("pickupsDone");
  if (checks.issueReported) out.push("issueReported");
  if (!checks.equipmentBack) out.push("equipmentBack");
  return out;
}

export function noteLines(note: string | null): string[] {
  if (!note) return [];
  return note
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");
}

/** Read or waiting: a handover to nobody in particular is "for the next shift". */
export type HandoverReadState = "read" | "waiting" | "venue";

export function readState(h: Pick<Handover, "readAt" | "toStaffId">): HandoverReadState {
  if (h.readAt) return "read";
  return h.toStaffId ? "waiting" : "venue";
}

/** Waiting first (they need someone), then newest first. */
export function orderForToday(items: readonly Handover[]): Handover[] {
  const rank = (h: Handover) => (readState(h) === "read" ? 1 : 0);
  return [...items].sort((x, y) => rank(x) - rank(y) || y.createdAt.localeCompare(x.createdAt));
}
