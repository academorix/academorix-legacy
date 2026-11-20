import type { SignatureRequestView } from "@academorix/api";

/*
 * The trail of a signature request as the server returns it: sent, then one of waiting, signed,
 * declined, expired or cancelled. The server does not record a "viewed" moment, so none is shown;
 * nothing is guessed.
 */
export type TrailStepId = "sent" | "waiting" | "signed" | "declined" | "expired" | "cancelled";
export type TrailStepState = "done" | "current" | "stopped";

export interface TrailStep {
  id: TrailStepId;
  state: TrailStepState;
  /** An ISO time or date, when the server holds one for the step. */
  at: string | null;
  /** Free text from the server (the decline reason). */
  detail: string | null;
}

type TrailInput = Pick<
  SignatureRequestView,
  "effectiveStatus" | "requestedAt" | "signature" | "declineReason" | "dueOn" | "validUntil"
>;

export function signatureTrail(d: TrailInput): readonly TrailStep[] {
  const sent: TrailStep = { id: "sent", state: "done", at: d.requestedAt, detail: null };
  switch (d.effectiveStatus) {
    case "pending":
      return [sent, { id: "waiting", state: "current", at: d.dueOn, detail: null }];
    case "signed":
      return [
        sent,
        { id: "signed", state: "done", at: d.signature?.signedAt ?? null, detail: null },
      ];
    case "declined":
      return [sent, { id: "declined", state: "stopped", at: null, detail: d.declineReason }];
    case "expired":
      return [
        sent,
        ...(d.signature
          ? [{ id: "signed", state: "done", at: d.signature.signedAt, detail: null } as TrailStep]
          : []),
        { id: "expired", state: "stopped", at: d.validUntil ?? d.dueOn, detail: null },
      ];
    case "cancelled":
      return [sent, { id: "cancelled", state: "stopped", at: null, detail: null }];
  }
}
