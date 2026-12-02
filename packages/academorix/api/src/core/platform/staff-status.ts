/*
 * Staff status (ACA-1837, services/workforce/workforce): a coach or staff member shows one of four
 * status WORDS (on the pitch, in a session, off today, at a tournament). The word clears itself (a
 * session word at the end of its session, "off today" at the end of the academy's local day, a
 * tournament at the end given), and can optionally be worked out from the schedule and the clock-in.
 * Families and the front desk read WHO is reachable as the word only, never a place.
 *
 * Tenant and scope are never parameters: the server takes them from the session. A staff member is
 * never a parameter either: "mine" is the signed-in person, so nobody sets another person's status.
 * Every call needs the `workforce` module and the `workforce.staffStatus` capability (off in
 * production until an operator turns it on for an academy); the server refuses without them, whatever
 * a screen shows. Persona is presentation: a screen shows what the server answered (`reachableStaff`
 * for families and the front desk, `staffStatusList` for managers) and never works out who may see a
 * status. People are user ids (`usr_…`); a screen resolves names only from lists the viewer may
 * already read. A word is an id: the screen turns it into its own wording (`terminology()` /
 * translations), so no sport and no place is named here. The screens wait for a board.
 */

import type { StaffStatusSource, StaffStatusWord } from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/** What is shown for one staff member now: their live word, else the one worked out for them. */
export interface ShownStaffStatus {
  word: StaffStatusWord;
  /** manual (they set it), schedule (their running session) or clock (their clock-in with a session). */
  source: StaffStatusSource;
  /** When it clears itself (ISO). */
  clearsAt: string;
}

/** The staff member's own view: what they set, their automatic choice and what is shown for them. */
export interface MyStaffStatus {
  /** The word they set, while it is live; null when none was set or it cleared itself. */
  manual: { word: StaffStatusWord; setAt: string; clearsAt: string } | null;
  /** They chose to have a status worked out from the schedule and the clock-in. */
  autoFromSchedule: boolean;
  shown: ShownStaffStatus | null;
}

/** A manager's row: one staff member (`usr_…`) with the status shown for them. */
export interface StaffStatusRow extends ShownStaffStatus {
  staffId: string;
}

export interface StaffStatusList {
  staff: StaffStatusRow[];
  /** The instant it was worked out at (ISO). */
  asOf: string;
  /** True when more people held a status than one read returns. */
  truncated: boolean;
}

/** All a family, the front desk or another staff member sees: who, and the word. */
export interface ReachableStaffMember {
  staffId: string;
  word: StaffStatusWord;
}

export interface ReachableStaff {
  staff: ReachableStaffMember[];
  asOf: string;
  truncated: boolean;
}

export interface StaffStatusApi {
  /** `GET /workforce/status/mine` — my word (while live), my automatic choice and what is shown. */
  myStaffStatus(): Promise<MyStaffStatus>;
  /**
   * `PUT /workforce/status/mine` — set my word. `until` (ISO) ends it earlier or later than its
   * default: a session word otherwise follows the session running now (or starting within the hour),
   * a tournament otherwise ends with the day, "off today" takes none.
   */
  setMyStaffStatus(
    input: Idempotent & { word: StaffStatusWord; until?: string },
  ): Promise<MyStaffStatus>;
  /** `POST /workforce/status/mine/clear` — clear my word now. */
  clearMyStaffStatus(input: Idempotent): Promise<MyStaffStatus>;
  /** `PUT /workforce/status/mine/auto` — choose whether a status is worked out for me (default off). */
  setMyAutoStaffStatus(input: Idempotent & { autoFromSchedule: boolean }): Promise<MyStaffStatus>;
  /** `GET /workforce/status` — every staff member's shown status with its source and clearing time (`workforce.view`). */
  staffStatusList(): Promise<StaffStatusList>;
  /**
   * `GET /workforce/status/reachable` — who is reachable, the WORD only. Staff and the front desk see
   * every staff member who has a status; a family member only the coaches of their own children's teams.
   */
  reachableStaff(): Promise<ReachableStaff>;
}
