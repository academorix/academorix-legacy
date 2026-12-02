/*
 * Shift handover at clock-out (services/workforce/workforce, ACA-1507; board console-recognition
 * IdeaShiftHandover / IdeaShiftHandoverPhone). Behind the `workforce` module and the flag
 * `workforce.handover` (off everywhere): every call answers `workforce_module_off`, then
 * `workforce_handover_off`. Tenant, scope and the author are never parameters: the server takes
 * them from the session. A handover is four checks and a short note (never a child's health:
 * `workforce_handover_health_note`), one per person per shift, kept 90 days. Its author, its
 * recipient and `workforce.view` holders read it; only the recipient marks it read.
 */

import type { Idempotent } from "../idempotency";

export type HandoverBox = "inbox" | "sent" | "all";

export interface HandoverChecks {
  keysReturned: boolean;
  pickupsDone: boolean;
  issueReported: boolean;
  equipmentBack: boolean;
}

export interface Handover {
  id: string;
  shiftId: string | null;
  venueId: string | null;
  venueName: string | null;
  /** The handed-over shift's end (ISO). */
  shiftEndsAt: string | null;
  fromStaffId: string | null;
  fromName: string | null;
  /**
   * null: for whoever runs the venue's next shift (everyone with a live shift at the venue starting
   * from an hour before the handed-over shift ends until 12 hours after). Also null once a named
   * recipient's account is erased; that handover never goes to the next shift (it stays with its
   * author and `workforce.view` holders).
   */
  toStaffId: string | null;
  toName: string | null;
  checks: HandoverChecks;
  note: string | null;
  createdAt: string;
  expiresAt: string;
  readAt: string | null;
  readBy: string | null;
  /**
   * The server's answer: nobody has read it and the caller is the recipient, or takes over at the
   * venue for one to the next shift.
   */
  canMarkRead: boolean;
}

export interface HandoverPage {
  items: Handover[];
  nextCursor: string | null;
}

/** The caller's shift to hand over now and who comes next at its venue (the first is the suggestion). */
export interface HandoverDraft {
  shift: {
    id: string;
    venueId: string;
    venueName: string | null;
    role: string;
    startsAt: string;
    endsAt: string;
  } | null;
  nextPeople: { staffId: string; name: string | null; shiftStartsAt: string }[];
  suggestedToStaffId: string | null;
  noteMax: number;
}

export interface WorkforceHandoverApi {
  /** `GET /workforce/handover-draft` — the caller's open shift (or `shiftId`) and the venue's next people. */
  handoverDraft(q?: { shiftId?: string }): Promise<HandoverDraft>;
  /** `POST /workforce/handovers` — hand the shift over (the author is the caller). */
  sendHandover(
    input: Idempotent & {
      shiftId: string;
      toStaffId?: string | null;
      checks: HandoverChecks;
      note?: string | null;
    },
  ): Promise<Handover>;
  /** `GET /workforce/handovers` — inbox (to me, default), sent (by me) or all (workforce.view). */
  handovers(q?: {
    box?: HandoverBox;
    from?: string;
    to?: string;
    cursor?: string;
    limit?: number;
  }): Promise<HandoverPage>;
  /** `POST /workforce/handovers/:id/read` — the recipient marks it read (once). */
  readHandover(input: Idempotent & { id: string }): Promise<Handover>;
}
