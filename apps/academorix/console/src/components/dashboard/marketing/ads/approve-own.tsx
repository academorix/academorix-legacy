import { newIdempotencyKey } from "@academorix/api";
import { useCallback, useRef, useState, type ReactNode } from "react";

import {
  ConfirmItsYou,
  forgetConfirmation,
  needsStepUp,
} from "@/components/website/widgets/confirm-its-you";
import { useT } from "@/components/i18n/i18n";

/*
 * Approving your own boost (ACA-1521 round 2, board BoostFlowP2 "You submit it, so you approve it"):
 * the server lets the member who made or sent a boost approve it only after a step-up, their second
 * factor proved just now, and spends each step-up on one approval. So "Approve and send to Meta" on
 * an own boost always opens "Confirm it's you" first (the console's one step-up dialog: a passkey or a
 * code), then sends the approval; if the server still answers `step_up_required` (the confirmation
 * ran out, or was already spent) the dialog opens once more and the same request (same idempotency
 * key) goes again. Nothing is decided here: the server's `approveNeedsStepUp` / `canSelfApprove` say
 * when to ask, and the server checks the step-up itself and records it in the audit log.
 */

export interface OwnApprovalAsk {
  /** "Approve December trials" */
  what: string;
  /** "Up to AED 600.00 for Meta, from the academy's ad account" */
  detail: string;
}

/** The step-up dialog for own approvals, and `approveOwn(ask, send)` that runs behind it. */
export function useOwnApproval(): {
  /**
   * Confirm it's you, then `send(key)`; asks again once on `step_up_required`. Resolves the answer,
   * or null when the member cancelled the dialog (nothing was sent then, or the boost still waits).
   */
  approveOwn: <T>(
    ask: OwnApprovalAsk,
    send: (idempotencyKey: string) => Promise<T>,
  ) => Promise<T | null>;
  dialog: ReactNode;
} {
  const t = useT();
  const [open, setOpen] = useState<OwnApprovalAsk | null>(null);
  const waiting = useRef<((confirmed: boolean) => void) | null>(null);

  const confirm = useCallback(
    (ask: OwnApprovalAsk) =>
      new Promise<boolean>((resolve) => {
        waiting.current = resolve;
        setOpen(ask);
      }),
    [],
  );

  const settle = (confirmed: boolean) => {
    const resolve = waiting.current;
    waiting.current = null;
    setOpen(null);
    resolve?.(confirmed);
  };

  const approveOwn = useCallback(
    async <T,>(ask: OwnApprovalAsk, send: (idempotencyKey: string) => Promise<T>) => {
      const key = newIdempotencyKey();
      // Each own approval needs its own step-up: the dialog opens every time, never skipped.
      forgetConfirmation();
      if (!(await confirm(ask))) return null;
      try {
        return await send(key);
      } catch (e) {
        if (!needsStepUp(e)) throw e;
        forgetConfirmation();
        if (!(await confirm(ask))) return null;
        return send(key);
      }
    },
    [confirm],
  );

  const dialog = (
    <ConfirmItsYou
      detail={open?.detail ?? ""}
      isOpen={open !== null}
      what={open?.what ?? ""}
      why={t("marketing.ads.stepUp.why")}
      onCancel={() => settle(false)}
      onConfirmed={() => settle(true)}
    />
  );
  return { approveOwn, dialog };
}
