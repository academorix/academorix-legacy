// Academorix file contract:
// Purpose: groups what the Assistant has prepared for the signed-in person (their own workflow runs) into the Home "Today" queue.
// Boundary: pure functions only; the server decides what is available and what a run links to.
// Runtime: node --test

export type TodayArea = "attendance" | "money" | "marketing" | "other";

export interface TodayJob {
  id: string;
  kind: string;
  status: string;
  startedAt: string;
  link: string | null;
}

export interface TodayItem extends TodayJob {
  area: TodayArea;
}

export interface TodayGroup {
  area: TodayArea;
  items: TodayItem[];
}

export const TODAY_AREAS: readonly TodayArea[] = ["attendance", "money", "marketing", "other"];

/** The area a run belongs to, from its kind word. Unknown kinds go to "other", never dropped. */
export function todayArea(kind: string): TodayArea {
  if (kind === "coach_brief" || kind === "term_report" || /attend|register|roll/.test(kind)) {
    return "attendance";
  }
  if (/invoice|payment|money|billing|finance|reminder|payout/.test(kind)) return "money";
  if (/campaign|marketing|audience|story|lead/.test(kind)) return "marketing";
  return "other";
}

/**
 * What waits for the person: finished runs (`sent`, the result is ready to open) and runs still
 * being prepared (`pending`). Skipped and failed runs are the Background processes' business.
 * `available` is the server's answer per workflow kind; a kind it did not list is not shown.
 * Newest first inside a group; empty groups are left out.
 */
export function todayGroups(
  jobs: readonly TodayJob[],
  availableKinds: ReadonlySet<string>,
): TodayGroup[] {
  const items: TodayItem[] = jobs
    .filter((j) => (j.status === "sent" || j.status === "pending") && availableKinds.has(j.kind))
    .map((j) => ({ ...j, area: todayArea(j.kind) }))
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
  return TODAY_AREAS.map((area) => ({ area, items: items.filter((i) => i.area === area) })).filter(
    (g) => g.items.length > 0,
  );
}

/** The newest ready coach brief (the owner / coach morning brief the existing workflow produced). */
export function readyBrief(jobs: readonly TodayJob[]): TodayJob | null {
  return (
    jobs
      .filter((j) => j.kind === "coach_brief" && j.status === "sent" && j.link)
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))[0] ?? null
  );
}
