import { useTrack } from "@academorix/analytics/native";
import { isApiError } from "@academorix/api";
import { useRespondRsvp } from "@academorix/api/react";
import type { Id, RsvpStatus } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { useToast } from "heroui-native";
import { useCallback } from "react";

const DONE: Partial<Record<RsvpStatus, string>> = {
  confirmed: "is going",
  declined: "can't make it",
  cancelled: "is no longer going",
};

/**
 * One RSVP write with the app's feedback conventions: success haptic + toast,
 * server errors surfaced verbatim as a danger toast. The state machine is the
 * server's — callers only offer transitions `canTransitionRsvp` allows.
 */
export function useRsvpAction() {
  const m = useRespondRsvp();
  const { toast } = useToast();
  const track = useTrack();

  const respond = useCallback(
    async (input: {
      eventId: Id<"event">;
      athleteId: Id<"athlete">;
      athleteName: string;
      status: RsvpStatus;
      note?: string;
      /** "You" wording for the athlete persona. */
      self?: boolean;
      /** training / match / … — analytics only. */
      eventKind?: string;
    }) => {
      try {
        await m.mutateAsync({
          eventId: input.eventId,
          athleteId: input.athleteId,
          status: input.status,
          ...(input.note ? { note: input.note } : {}),
        });
        track("rsvp_answered", {
          event_id: input.eventId,
          response: input.status === "confirmed" ? "going" : "not_going",
          event_kind: input.eventKind ?? "unknown",
          persona: input.self ? "athlete" : "family",
        });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        const verb = DONE[input.status] ?? "updated";
        toast.show({
          variant: "success",
          label: input.self
            ? `You're ${input.status === "confirmed" ? "going" : input.status === "declined" ? "not going" : "no longer going"}`
            : `${input.athleteName} ${verb}`,
        });
        return true;
      } catch (e) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({
          variant: "danger",
          label: "Couldn't update RSVP",
          description: isApiError(e) || e instanceof Error ? e.message : "Something went wrong.",
        });
        return false;
      }
    },
    [m, toast, track],
  );

  return { respond, isPending: m.isPending, pendingVars: m.variables };
}
