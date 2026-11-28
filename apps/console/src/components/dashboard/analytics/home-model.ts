// Academorix file contract:
// Purpose: the academy overview's Home parts against the DashOwner / HomeHero boards: the Assistant brief's sentences and suggested actions from the figures on the page, the live strip's "on site now", and whether the branch segment fits.
// Boundary: pure functions only; every figure is the server's (analyticsOverview, frontDeskToday); nothing here is sent anywhere.
// Runtime: node --test

/** One sentence of the brief: a catalog key and its values (the screen translates it). */
export interface BriefLine {
  key:
    | "console.home.brief.athletes"
    | "console.home.brief.athletesAttendance"
    | "console.home.brief.overdue"
    | "console.home.brief.overdueUp"
    | "console.home.brief.overdueDown"
    | "console.home.brief.overdueNone"
    | "console.home.brief.registrations"
    | "console.home.brief.nothingYet";
  values: Record<string, string | number>;
}

/** The figures the brief reads, already written in the person's formats where they are words. */
export interface BriefInput {
  athletes: number | null;
  /** Attendance over 30 days, written ("93%"); null when nothing was recorded. */
  attendance: string | null;
  /** Overdue money (minor units) now and 30 days ago, with both written; null without money access. */
  overdue: {
    now: number;
    before: number | null;
    nowText: string;
    beforeText: string | null;
  } | null;
  registrations: number | null;
}

/**
 * The brief, in the board's order: where the academy stands, then what moved in money, then new
 * families. Only figures the page itself shows; at most three sentences; "No figures yet" when the
 * academy has none.
 */
export function briefLines(input: BriefInput): BriefLine[] {
  const lines: BriefLine[] = [];
  if (input.athletes !== null)
    lines.push(
      input.attendance
        ? {
            key: "console.home.brief.athletesAttendance",
            values: { count: input.athletes, attendance: input.attendance },
          }
        : { key: "console.home.brief.athletes", values: { count: input.athletes } },
    );
  const o = input.overdue;
  if (o) {
    if (o.now <= 0) lines.push({ key: "console.home.brief.overdueNone", values: {} });
    else if (o.before !== null && o.beforeText !== null && o.now > o.before)
      lines.push({
        key: "console.home.brief.overdueUp",
        values: { amount: o.nowText, before: o.beforeText },
      });
    else if (o.before !== null && o.beforeText !== null && o.now < o.before)
      lines.push({
        key: "console.home.brief.overdueDown",
        values: { amount: o.nowText, before: o.beforeText },
      });
    else lines.push({ key: "console.home.brief.overdue", values: { amount: o.nowText } });
  }
  if (input.registrations !== null && input.registrations > 0)
    lines.push({
      key: "console.home.brief.registrations",
      values: { count: input.registrations },
    });
  return lines.length ? lines : [{ key: "console.home.brief.nothingYet", values: {} }];
}

/** What the brief offers to prepare; each opens the Assistant with its ask, nothing goes out. */
export type BriefAction = "reminders" | "collections" | "attendance";

/**
 * Up to three actions, the most pressing first: reminders when money is overdue (finance only),
 * this month's collections explained (finance only), and who is missing sessions.
 */
export function briefActions(input: BriefInput, can: { finance: boolean }): BriefAction[] {
  const out: BriefAction[] = [];
  if (can.finance && input.overdue && input.overdue.now > 0) out.push("reminders");
  if (can.finance && input.overdue) out.push("collections");
  out.push("attendance");
  return out.slice(0, 3);
}

/** On site now (the live strip): athletes checked in and not yet picked up, plus visitors signed in. */
export function onSiteNow(desk: {
  checkedIn: number;
  pickedUp: number;
  visitorsOnSite: number;
}): number {
  return Math.max(0, desk.checkedIn - desk.pickedUp) + Math.max(0, desk.visitorsOnSite);
}

/**
 * The branch segment (DashOwner: "All branches · Downtown · Marina · Al Ain") is a segment only
 * while it has two to four parts (ui.md "Tabs or segments"); otherwise the header's scope switcher
 * is the one way to narrow the page.
 */
export function branchSegmentFits(branches: number): boolean {
  // "All" plus each branch: two branches make three parts, three make four; one branch has nothing to switch.
  return branches >= 2 && branches <= 3;
}
