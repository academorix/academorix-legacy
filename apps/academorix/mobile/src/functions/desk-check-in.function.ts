import type { DeskStage, Id } from "@academorix/domain";
import { useCallback } from "react";

import { toastFailure } from "@/src/components/commerce/feedback";
import { useT } from "../components/i18n/i18n";
import { useQueue } from "../components/queue-runtime/queue-runtime";
import { useToast } from "./toast.function";

/** One queue entry covers at most this many athletes (the validator in mutation-queue.ts). */
const CHUNK = 100;

/**
 * Desk check-ins always go through the offline queue (spec 054 D8, row 15.50): each call
 * enqueues `desk.checkIn` with the time the desk saw it (`observedAt`) and starts a flush, so
 * a connected desk sends at once and an offline one sends on reconnect. Resolves `true` when
 * everything was queued.
 */
export function useQueuedCheckIn() {
  const { enqueue, flush } = useQueue();
  const { toast } = useToast();
  const t = useT();
  return useCallback(
    async (
      eventId: Id<"event">,
      athleteIds: readonly Id<"athlete">[],
      stage: DeskStage = "checked_in",
    ): Promise<boolean> => {
      const observedAt = new Date().toISOString();
      try {
        for (let i = 0; i < athleteIds.length; i += CHUNK) {
          await enqueue({
            kind: "desk.checkIn",
            eventId,
            athleteIds: athleteIds.slice(i, i + CHUNK) as Id<"athlete">[],
            stage,
            observedAt,
          });
        }
        void flush();
        return true;
      } catch (e) {
        toastFailure(toast, t("mobile.desk.board.queueFailed"), e, {
          fallback: t("mobile.feedback.wentWrong"),
        });
        return false;
      }
    },
    [enqueue, flush, toast, t],
  );
}
