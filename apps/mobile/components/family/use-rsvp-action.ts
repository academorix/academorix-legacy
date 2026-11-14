import { useTrack } from "@academorix/analytics/native";
import { isApiError } from "@academorix/api";
import { useRespondRsvp } from "@academorix/api/react";
import type { Id, RsvpStatus } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { useCallback, useMemo } from "react";

import { useToast } from "@/lib/toast";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { useQueue } from "@/lib/queue-runtime";
import { useIsOnline } from "@/lib/connectivity";

const DONE: Partial<Record<RsvpStatus, AcademorixMessageKey>> = {
  confirmed: "mobile.labels.rsvp.toast.isGoing",
  declined: "mobile.labels.rsvp.toast.cantMakeIt",
  cancelled: "mobile.labels.rsvp.toast.noLongerGoing",
};

/**
 * One RSVP write with the app's feedback conventions: success haptic + toast,
 * server errors surfaced verbatim as a danger toast. The state machine is the
 * server's — callers only offer transitions `canTransitionRsvp` allows. `expectedVersion` is
 * the invitation's version the screen showed: if someone else answered since (the other
 * guardian, another device), the server refuses with `aborted` and the screen reloads.
 */
export function useRsvpAction() {
  const m = useRespondRsvp();
  const { toast } = useToast();
  const track = useTrack();
  const { t } = useI18n();
  const { enqueue, pending } = useQueue();
  const isOnline = useIsOnline();

  const respond = useCallback(
    async (input: {
      eventId: Id<"event">;
      athleteId: Id<"athlete">;
      athleteName: string;
      status: RsvpStatus;
      note?: string;
      /** The invitation's `version` as shown (`Rsvp.version`). */
      expectedVersion?: number;
      /** "You" wording for the athlete persona. */
      self?: boolean;
      /** training / match / … — analytics only. */
      eventKind?: string;
    }) => {
      // Offline path: enqueue instead of calling the mutation
      if (!isOnline) {
        await enqueue({
          kind: "rsvp.respond",
          eventId: input.eventId,
          athleteId: input.athleteId,
          status: input.status,
          note: input.note ?? null,
          ...(input.expectedVersion !== undefined
            ? { expectedVersion: input.expectedVersion }
            : {}),
        });
        track("rsvp_answered", {
          event_id: input.eventId,
          response: input.status === "confirmed" ? "going" : "not_going",
          event_kind: input.eventKind ?? "unknown",
          persona: input.self ? "athlete" : "family",
        });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({
          variant: "success",
          label: t("mobile.sync.rsvpSavedOffline"),
        });
        return true;
      }

      // Online path: unchanged
      try {
        await m.mutateAsync({
          eventId: input.eventId,
          athleteId: input.athleteId,
          status: input.status,
          ...(input.note ? { note: input.note } : {}),
          ...(input.expectedVersion !== undefined
            ? { expectedVersion: input.expectedVersion }
            : {}),
        });
        track("rsvp_answered", {
          event_id: input.eventId,
          response: input.status === "confirmed" ? "going" : "not_going",
          event_kind: input.eventKind ?? "unknown",
          persona: input.self ? "athlete" : "family",
        });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({
          variant: "success",
          label: input.self
            ? t(
                input.status === "confirmed"
                  ? "mobile.labels.rsvp.toast.youGoing"
                  : input.status === "declined"
                    ? "mobile.labels.rsvp.toast.youNotGoing"
                    : "mobile.labels.rsvp.toast.youNoLongerGoing",
              )
            : t(DONE[input.status] ?? "mobile.labels.rsvp.toast.updated", {
                name: input.athleteName,
              }),
        });
        return true;
      } catch (e) {
        if (isApiError(e, "aborted")) {
          // Answered elsewhere first: the write hook has already asked for the fresh invitation.
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          toast.show({ variant: "warning", label: t("mobile.labels.error.aborted") });
          return false;
        }
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({
          variant: "danger",
          label: t("mobile.labels.rsvp.toast.failed"),
          description:
            isApiError(e) || e instanceof Error
              ? e.message
              : t("mobile.labels.rsvp.toast.genericError"),
        });
        return false;
      }
    },
    [m, toast, track, t, enqueue, isOnline],
  );

  /**
   * True when there's a pending `rsvp.respond` queued for this event and athlete.
   */
  const waitingFor = useCallback(
    (eventId: Id<"event">, athleteId: Id<"athlete">): boolean => {
      return pending.some(
        (e) =>
          e.payload.kind === "rsvp.respond" &&
          e.payload.eventId === eventId &&
          e.payload.athleteId === athleteId,
      );
    },
    [pending],
  );

  return { respond, isPending: m.isPending, pendingVars: m.variables, waitingFor };
}
