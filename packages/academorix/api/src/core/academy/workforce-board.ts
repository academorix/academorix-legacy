/*
 * Workforce insight board (services/academorix/operations/shifts, W13, ACA-1358): the manager's board for today
 * (who is in, who is late, shifts nobody holds, first aider and safeguarding lead on site, minutes
 * worked against the day's plan) and for a period (hours against plan, punctuality, swaps, empty
 * shifts, credentials about to lapse). Read only. Tenant and scope are never parameters: the server
 * takes them from the session, refuses without `workforce.view` / `workforce.manage` or with the
 * module off, and narrows a branch manager to their venues. Ids, counts and whole minutes only:
 * people are user ids (`usr_…`), venues scheduling resources (`res_…`); a screen resolves names
 * only from lists the viewer may already read. Never a credential detail.
 */

export type WorkforceCoverGap = "first_aider" | "safeguarding_lead";

export interface WorkforceTodayVenue {
  venueId: string;
  /** People on a live or coming shift today. */
  expected: number;
  inCount: number;
  inStaffIds: string[];
  lateCount: number;
  lateStaffIds: string[];
  /** People who clocked in late today. */
  arrivedLate: number;
  liveShifts: number;
  emptyShiftIds: string[];
  /** null when safety did not answer. */
  firstAiderOnSite: boolean | null;
  /** The people in here with a valid first-aid credential (ids only). */
  firstAiderStaffIds: string[];
  safeguardingLeadOnSite: boolean | null;
  coverGaps: WorkforceCoverGap[];
  plannedMinutes: number;
  workedMinutes: number;
}

export interface WorkforceTodayTotals {
  expected: number;
  inCount: number;
  lateCount: number;
  emptyShifts: number;
  liveShifts: number;
  plannedMinutes: number;
  workedMinutes: number;
  /** Worked so far against the day's plan, whole per-mille (null when nothing is planned). */
  workedShare: number | null;
  /** Venues with a live shift and nobody in holding the cover (null when safety did not answer). */
  venuesWithoutFirstAider: number | null;
  venuesWithoutSafeguardingLead: number | null;
}

export interface WorkforceToday {
  /** The academy-local date (YYYY-MM-DD) the board is for. */
  date: string;
  timeZone: string;
  /** The instant the board was worked out at (ISO). */
  asOf: string;
  /** False when safety did not answer: the cover answers are null. */
  coverChecked: boolean;
  /** True when the day held more rows than the server reads at once. */
  truncated: boolean;
  board: { venues: WorkforceTodayVenue[]; totals: WorkforceTodayTotals };
}

export interface WorkforcePeriodVenue {
  /** null: hours clocked with no shift attached. */
  venueId: string | null;
  plannedMinutes: number;
  workedMinutes: number;
}

export interface WorkforcePeriod {
  from: string;
  to: string;
  timeZone: string;
  coverChecked: boolean;
  truncated: boolean;
  board: {
    plannedMinutes: number;
    workedMinutes: number;
    workedShare: number | null;
    byVenue: WorkforcePeriodVenue[];
    arrivals: number;
    lateArrivals: number;
    earlyArrivals: number;
    onTimeShare: number | null;
    flaggedEvents: number;
    manualEvents: number;
    openIns: number;
    strayOuts: number;
    emptyShifts: number;
    swapsAsked: number;
    swapsFilled: number;
    filledShare: number | null;
    lapsing: {
      staffId: string;
      kind: string;
      status: "expiring" | "expired";
      expiresOn: string;
    }[];
  };
}

export interface WorkforceBoardApi {
  /** `GET /workforce/insight/today` — the board for one academy-local day (default today). */
  workforceToday(q?: { date?: string }): Promise<WorkforceToday>;
  /** `GET /workforce/insight/period` — the board for `from`..`to` (academy-local, at most 92 days). */
  workforcePeriod(q: { from: string; to: string }): Promise<WorkforcePeriod>;
}
