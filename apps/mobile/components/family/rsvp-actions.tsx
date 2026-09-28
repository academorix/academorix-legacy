import type { Id, Rsvp, RsvpStatus, ScheduledEvent } from "@academorix/domain";
import { canTransitionRsvp } from "@academorix/domain";
import { Button } from "heroui-native";
import { Check } from "lucide-react-native";
import { useState } from "react";
import { Alert, Platform, View } from "react-native";

import { Icon } from "@/components/ui/icon";

import { ReasonSheet } from "./reason-sheet";
import { useRsvpAction } from "./use-rsvp-action";

type RsvpRow = Pick<Rsvp, "athleteId" | "status"> & {
  athlete: { firstName: string; lastName: string };
};

/** RSVPs are open while the event is scheduled and hasn't started (the server re-checks). */
export function rsvpOpen(event: Pick<ScheduledEvent, "status" | "startsAt">): boolean {
  return event.status === "scheduled" && new Date(event.startsAt).getTime() > Date.now();
}

/**
 * The RSVP buttons for one invitation, following the state machine:
 * pending → Going / Can't make it · going → Can't make it (with a reason) ·
 * not going / cancelled → Going. Only transitions `canTransitionRsvp` allows are offered.
 * "Going" is volt only when it is the screen's one primary action (`emphasis="primary"`);
 * in lists it is a neutral button with a check.
 */
export function RsvpActions({
  eventId,
  rsvp,
  self = false,
  size = "sm",
  emphasis = "neutral",
}: {
  eventId: Id<"event">;
  rsvp: RsvpRow;
  self?: boolean;
  size?: "sm" | "md";
  emphasis?: "primary" | "neutral";
}) {
  const { respond, isPending, pendingVars } = useRsvpAction();
  const [reasonOpen, setReasonOpen] = useState(false);
  const busy = isPending && pendingVars?.athleteId === rsvp.athleteId;
  const name = rsvp.athlete.firstName;
  const who = self ? "you" : name;

  const send = (status: RsvpStatus, note?: string) =>
    void respond({
      eventId,
      athleteId: rsvp.athleteId,
      athleteName: name,
      status,
      self,
      ...(note ? { note } : {}),
    });

  const askReason = () => {
    if (Platform.OS === "ios") {
      Alert.prompt(
        self ? "Can't make it?" : `${name} can't make it?`,
        "Let the coaches know why.",
        [
          { text: "Keep going", style: "cancel" },
          {
            text: "Cancel RSVP",
            style: "destructive",
            onPress: (reason?: string) => {
              const r = reason?.trim();
              if (r) send("cancelled", r);
              else Alert.alert("A reason is required", "Please add a short reason to cancel.");
            },
          },
        ],
        "plain-text",
      );
    } else setReasonOpen(true);
  };

  const from = rsvp.status;
  const canGo = canTransitionRsvp(from, "confirmed");
  // From "going", stepping back needs a reason (cancelled); from pending it's a plain decline.
  const declineTo: RsvpStatus | null =
    from === "pending" ? "declined" : from === "confirmed" ? "cancelled" : null;
  const canDecline = declineTo !== null && canTransitionRsvp(from, declineTo);

  if (!canGo && !canDecline) return null;

  return (
    <View className="flex-row gap-2">
      {canGo ? (
        <Button
          size={size}
          variant={emphasis === "primary" ? "primary" : "secondary"}
          isDisabled={busy}
          className="flex-1"
          accessibilityLabel={`Mark ${who} as going`}
          onPress={() => send("confirmed")}
        >
          {emphasis === "primary" ? null : <Icon as={Check} size={16} strokeWidth={2.25} />}
          <Button.Label className="font-body-semibold">Going</Button.Label>
        </Button>
      ) : null}
      {canDecline ? (
        <Button
          size={size}
          variant={declineTo === "cancelled" ? "danger-soft" : "tertiary"}
          isDisabled={busy}
          className="flex-1"
          accessibilityLabel={
            declineTo === "cancelled"
              ? `Cancel ${self ? "your" : `${name}'s`} RSVP`
              : `Mark ${who} as not going`
          }
          onPress={() => (declineTo === "cancelled" ? askReason() : send("declined"))}
        >
          <Button.Label className="font-body-semibold">Can't make it</Button.Label>
        </Button>
      ) : null}
      {Platform.OS !== "ios" ? (
        <ReasonSheet
          isOpen={reasonOpen}
          onOpenChange={setReasonOpen}
          title={self ? "Can't make it?" : `${name} can't make it?`}
          description="Let the coaches know why."
          confirmLabel="Cancel RSVP"
          onSubmit={(r) => send("cancelled", r)}
        />
      ) : null}
    </View>
  );
}
