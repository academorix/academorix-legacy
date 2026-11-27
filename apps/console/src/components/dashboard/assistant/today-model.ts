// Academorix file contract:
// Purpose: what the Home "Today" card shows of the signed-in person's own Assistant runs: today's brief once, and the rest grouped by their real kind.
// Boundary: pure functions only; the server decides what is available and what a run links to.
// Runtime: node --test

export type TodayArea = "attendance" | "reports" | "money" | "marketing" | "other";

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

/** Today's morning brief: ready to read (with the server's link), or still being prepared. */
export interface TodayBrief {
  job: TodayJob;
  ready: boolean;
}

/** The workflow kind of the morning brief. It is the card's "Your brief" line, never a group row. */
export const BRIEF_KIND = "coach_brief";

export const TODAY_AREAS: readonly TodayArea[] = [
  "attendance",
  "reports",
  "money",
  "marketing",
  "other",
];

/**
 * The area a run belongs to, from its kind word. Unknown kinds go to "other", never dropped. The
 * brief has no area: it is shown on its own line (`todayBrief`), so it never lands under a heading
 * that is not its own (it used to be filed under Attendance).
 */
export function todayArea(kind: string): TodayArea {
  if (/report/.test(kind)) return "reports";
  if (/attend|register|roll/.test(kind)) return "attendance";
  if (/invoice|payment|money|billing|finance|reminder|payout/.test(kind)) return "money";
  if (/campaign|marketing|audience|story|lead/.test(kind)) return "marketing";
  return "other";
}

/** Whether an ISO time falls on the same local calendar day as `now`. */
export function sameLocalDay(iso: string, now: Date): boolean {
  const d = new Date(iso);
  return (
    !Number.isNaN(d.getTime()) &&
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

const newestFirst = (a: TodayJob, b: TodayJob) =>
  a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0;

/**
 * What waits for the person today, other than the brief: runs started today that are finished
 * (`sent`, the result is ready to open) or still being prepared (`pending`). Earlier runs are not
 * "Today" (they stay in Activity, Jobs); skipped and failed runs are the Background processes'
 * business. `available` is the server's answer per workflow kind; a kind it did not list is not
 * shown. Newest first inside a group; empty groups are left out.
 */
export function todayGroups(
  jobs: readonly TodayJob[],
  availableKinds: ReadonlySet<string>,
  now: Date,
): TodayGroup[] {
  const items: TodayItem[] = jobs
    .filter(
      (j) =>
        j.kind !== BRIEF_KIND &&
        (j.status === "sent" || j.status === "pending") &&
        availableKinds.has(j.kind) &&
        sameLocalDay(j.startedAt, now),
    )
    .map((j) => ({ ...j, area: todayArea(j.kind) }))
    .sort(newestFirst);
  return TODAY_AREAS.map((area) => ({ area, items: items.filter((i) => i.area === area) })).filter(
    (g) => g.items.length > 0,
  );
}

/**
 * Today's morning brief, once: the run started today that is ready (and has a link), else the one
 * still being prepared. An earlier day's brief is not today's and is not shown here.
 */
export function todayBrief(jobs: readonly TodayJob[], now: Date): TodayBrief | null {
  const todays = jobs
    .filter((j) => j.kind === BRIEF_KIND && sameLocalDay(j.startedAt, now))
    .sort(newestFirst);
  const ready = todays.find((j) => j.status === "sent" && j.link);
  if (ready) return { job: ready, ready: true };
  const pending = todays.find((j) => j.status === "pending");
  return pending ? { job: pending, ready: false } : null;
}

/**
 * The period the server files a brief under (`periodKey`: the UTC day the run started), which its
 * "brief ready" notification carries in `data.periodKey`. Lets Needs you leave out the brief the
 * Today card already shows.
 */
export function briefPeriod(job: Pick<TodayJob, "startedAt">): string {
  return job.startedAt.slice(0, 10);
}
