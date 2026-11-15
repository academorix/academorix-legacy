import type { AcademyRef, Idempotent, IsoDate, IsoDateTime, OfficialRef } from "./common";

/*
 * SETUP domain: an authority's first days (design canvas, board CcFirstRun). While the session's
 * `setup` is not `null` no figure about children exists yet: the first are worked out the night
 * after the first academies link. What the overview and the queues show until then is here, as
 * facts about the set-up itself: how many academies were invited and have linked, the standards
 * pack in force, and which invited academies have not answered.
 *
 * Level B at most (academies by name, inside the caller's reach); nothing about a child.
 */

export interface SetupWaiting {
  /** Invited academies inside reach that have not accepted the link yet, by name. */
  academies: readonly AcademyRef[];
  invitedOn: IsoDate;
  /** The reminder sent since, if one was. One reminder a day at most. */
  reminded: { on: IsoDate; by: OfficialRef } | null;
  /** The server's answer: this official may send the reminder, and none was sent today. */
  canRemind: boolean;
}

export interface FirstRunView {
  /** The guide's steps: how many are done. */
  steps: { done: number; of: number };
  /** When the first figures are worked out. */
  firstFiguresAt: IsoDateTime;
  /** Academies inside reach: invited, linked through the academy product, on the portal, waiting. */
  academies: { invited: number; linked: number; onPortal: number; waiting: number };
  /** The standards pack in force. */
  pack: { version: string; publishedOn: IsoDate; standards: number };
  /** What the linked academies were asked for: nothing has arrived to review yet. */
  evidence: { academies: number; requirementsEach: number; dueFrom: IsoDate };
  waiting: SetupWaiting;
}

export interface SetupApi {
  /**
   * The first-day view of the overview. `failed_precondition` (reason `setup_finished`) once
   * the authority's set-up is over: the overview's own figures are asked for instead.
   */
  getFirstRun(): Promise<FirstRunView>;
  /**
   * Sends the invitation again to every invited academy inside reach that has not accepted.
   * `permission_denied` for a role that does not manage licences; `failed_precondition` with
   * reason `setup_finished`, `nothing_waiting` or `already_reminded` (one a day).
   */
  remindWaitingAcademies(input: Idempotent): Promise<SetupWaiting>;
}
