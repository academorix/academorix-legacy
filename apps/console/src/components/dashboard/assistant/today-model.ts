// Academorix file contract:
// Purpose: what the Home "Today" card shows of the signed-in person's own Assistant runs: today's brief once, the rest grouped by their real kind; and whether the card is there at all, decided once so it never shifts the page.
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

// --- the slot: presence decided once, a fixed height, no layout shift --------------------------

/**
 * The height of the Today card's body in every state (loading, ready, nothing today, failed), so
 * the slot never changes height when its data arrives or grows: more rows scroll inside it.
 */
export const TODAY_BODY_HEIGHT = "h-48";

/** What the three reads behind the slot have answered (a failed read has answered too). */
export interface TodayReads {
  /** The server's AI answer for this member (`assistantAvailability`). */
  availability: { settled: boolean; available: boolean };
  /** The workflow kinds the server says this member may receive (`assistantWorkflows`). */
  workflows: { settled: boolean; kinds: ReadonlySet<string> };
  /** The member's own runs (`myAssistantJobs`); `failed` when the read failed with nothing to show. */
  jobs: { settled: boolean; failed: boolean; list: readonly TodayJob[] };
}

export type TodayState =
  /** Whether AI is on for this member is not answered yet. */
  | { status: "deciding" }
  /** AI is not on for this member: no Today at all. */
  | { status: "off" }
  /** AI is on; today's runs are not answered yet. */
  | { status: "loading" }
  /** AI is on; reading today's runs failed. */
  | { status: "failed" }
  | { status: "known"; brief: TodayBrief | null; groups: TodayGroup[] };

/** What the reads say about today, as of `now`. */
export function todayState(reads: TodayReads, now: Date): TodayState {
  if (!reads.availability.settled) return { status: "deciding" };
  if (!reads.availability.available) return { status: "off" };
  if (!reads.workflows.settled || !reads.jobs.settled) return { status: "loading" };
  if (reads.jobs.failed) return { status: "failed" };
  const kinds = reads.workflows.kinds;
  return {
    status: "known",
    brief: kinds.has(BRIEF_KIND) ? todayBrief(reads.jobs.list, now) : null,
    groups: todayGroups(reads.jobs.list, kinds, now),
  };
}

const hasToday = (s: TodayState): boolean =>
  s.status === "known" && (!!s.brief || s.groups.length > 0);

/**
 * Whether the role home may paint its body: every read the slot's presence depends on has
 * answered. The home waits for this (at most `TODAY_BOOT_WAIT_MS`) so the slot's first paint is
 * already its final shape.
 */
export function todayBootSettled(s: TodayState): boolean {
  return s.status !== "deciding" && s.status !== "loading";
}

/**
 * Whether the slot is there at all, decided ONCE from the first render's state and kept for the
 * page's life. "none": AI is off or not yet answered, or today is known to be empty: nothing is
 * painted, now or later (a run that arrives later shows on the next visit and in Needs you).
 * "reserved": AI is on and today has something, or is still loading, or failed: the fixed-height
 * card is painted and stays, whatever arrives after.
 */
export type TodayPresence = "none" | "reserved";

export function todayPresence(first: TodayState): TodayPresence {
  if (first.status === "deciding" || first.status === "off") return "none";
  if (first.status === "known") return hasToday(first) ? "reserved" : "none";
  return "reserved";
}

/** What the slot shows: nothing, or one of four bodies of the same height. */
export type TodaySlotView = "none" | "skeleton" | "card" | "empty" | "error";

/**
 * The slot's view for the current state, inside its presence: "none" stays nothing; "reserved"
 * never collapses (nothing today, or AI turned off since, is the compact "nothing prepared" line
 * in the same box).
 */
export function todaySlotView(presence: TodayPresence, s: TodayState): TodaySlotView {
  if (presence === "none") return "none";
  if (s.status === "deciding" || s.status === "loading") return "skeleton";
  if (s.status === "failed") return "error";
  return hasToday(s) ? "card" : "empty";
}

/**
 * What the slot decides ONCE, from the first render's state, and keeps for the page's life: whether
 * it is there at all (`todayPresence`), and the brief it covers for Needs you (its server period,
 * else null). Needs you leaves that brief out from its first paint on, so it never adds or drops a
 * row (or its "more" line) because of the Today slot after paint.
 *
 * A brief is never hidden from both places by this: only a brief the card shows on its first paint
 * is covered. One the card starts showing later is listed in Needs you too for this visit; one the
 * card stops showing after first paint (AI turned off since, the run withdrawn) stays out of Needs
 * you until the next visit, which decides again.
 */
export interface TodayDecision {
  presence: TodayPresence;
  coveredBrief: string | null;
}

export function decideToday(first: TodayState): TodayDecision {
  const presence = todayPresence(first);
  const shown =
    todaySlotView(presence, first) === "card" && first.status === "known" ? first.brief : null;
  return { presence, coveredBrief: shown ? briefPeriod(shown.job) : null };
}
