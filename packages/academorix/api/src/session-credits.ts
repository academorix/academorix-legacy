import type { Id, Iso, IsoDate } from "@academorix/domain";

/*
 * Session credits (Finance › Session credits) — sessions a family prepaid (a session pack) or
 * staff granted, debited one per attended session and lapsing on a date. Units, not money: a
 * pack's price is its invoice, this is what that invoice bought.
 *
 * Who: `finance.manage` staff read and write (grant, void); `orders.manage` staff read. A paid
 * pack grants its credits by itself; an attended session debits one from the lot that expires
 * first (an athlete whose membership is active keeps his credits); a mark that later turns
 * absent puts it back; what is left on a lapsed lot is written off daily. Every write is audited.
 */

interface Idempotent {
  idempotencyKey: string;
}

export type SessionCreditLotId = `scl_${string}`;
export type SessionCreditLotState = "active" | "used" | "expired" | "void";

export interface SessionCreditEntryView {
  id: string;
  kind: "grant" | "debit" | "reversal" | "expiry" | "void";
  /** Signed: a grant is positive, a debit negative. */
  units: number;
  at: Iso;
  /** The session a debit / reversal belongs to. */
  sessionId: Id<"event"> | null;
  reason: string;
}

export interface SessionCreditLotView {
  id: SessionCreditLotId;
  athlete: { id: Id<"athlete">; name: string };
  source: "pack" | "manual";
  /** The pack's name, or the reason staff gave. */
  reason: string;
  /** The paid invoice of a pack. */
  invoiceId: Id<"invoice"> | null;
  unitsGranted: number;
  remaining: number;
  /** Sessions attended against this lot (debits net of reversals). */
  used: number;
  grantedAt: Iso;
  /** The last day the credits can be used; null = they never lapse. */
  expiresOn: IsoDate | null;
  state: SessionCreditLotState;
  /** The latest movements, newest first. */
  recent: readonly SessionCreditEntryView[];
  can: { void: boolean };
}

export interface SessionCreditsBoard {
  lots: readonly SessionCreditLotView[];
  summary: {
    /** Athletes holding usable credits. */
    athletes: number;
    /** Credits usable today across the listed lots. */
    usable: number;
    /** Usable credits that lapse within 14 days. */
    expiringSoon: number;
  };
  can: { grant: boolean };
}

export interface SessionCreditsApi {
  /** `GET /commerce/admin/session-credits` — every lot (optionally one athlete's). */
  sessionCredits(query?: { athleteId?: Id<"athlete"> }): Promise<SessionCreditsBoard>;
  /** Grant 1–500 credits with a reason; `validityDays: null` never lapses. */
  grantSessionCredits(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      units: number;
      validityDays: number | null;
      reason: string;
    },
  ): Promise<SessionCreditLotView>;
  /** Write off what is left on a lot (a reason is required). */
  voidSessionCredits(
    input: Idempotent & { lotId: SessionCreditLotId; reason: string },
  ): Promise<SessionCreditLotView>;
}
