import type { Id, Rsvp, RsvpStatus, ScheduledEvent } from "@academorix/domain";
import { canTransitionRsvp } from "@academorix/domain";
import { Button } from "heroui-native";
import { Check } from "lucide-react-native";
import { Alert, Platform, View } from "react-native";
import { router } from "expo-router";

import { MorphConfirmButton } from "@/components/ui/morph-confirm-button";
import { Pill } from "@/components/ui/pill";
import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";

import { useRsvpAction } from "./use-rsvp-action";

type RsvpRow = Pick<Rsvp, "athleteId" | "status" | "version"> & {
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
  const { t } = useI18n();
  const { respond, isPending, pendingVars, waitingFor } = useRsvpAction();
  const busy = isPending && pendingVars?.athleteId === rsvp.athleteId;
  const waiting = waitingFor(eventId, rsvp.athleteId);
  const name = rsvp.athlete.firstName;
  const whoKind = self ? "self" : "other";
  const cantTitle = t("mobile.family.rsvp.cantMakeItTitle", { who: whoKind, name });

  const send = (status: RsvpStatus, note?: string) =>
    void respond({
      eventId,
      athleteId: rsvp.athleteId,
      athleteName: name,
      status,
      self,
      ...(note ? { note } : {}),
      ...(rsvp.version !== undefined ? { expectedVersion: rsvp.version } : {}),
    });

  const askReason = () => {
    if (Platform.OS === "ios") {
      Alert.prompt(
        cantTitle,
        t("mobile.family.rsvp.letCoachesKnow"),
        [
          { text: t("mobile.family.rsvp.keepGoing"), style: "cancel" },
          {
            text: t("mobile.family.rsvp.cancelRsvp"),
            style: "destructive",
            onPress: (reason?: string) => {
              const r = reason?.trim();
              if (r) send("cancelled", r);
              else
                Alert.alert(
                  t("mobile.family.rsvp.reasonRequired"),
                  t("mobile.family.rsvp.reasonRequiredBody"),
                );
            },
          },
        ],
        "plain-text",
      );
    } else {
      router.push({
        pathname: "/rsvp-reason",
        params: { eventId, athleteId: rsvp.athleteId, self: self ? "1" : "0" },
      });
    }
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
      {waiting ? (
        <Pill label={t("mobile.sync.waiting", { count: 1 })} tone="neutral" />
      ) : (
        <>
          {canGo ? (
            <Button
              size={size}
              variant={emphasis === "primary" ? "primary" : "secondary"}
              isDisabled={busy}
              className="flex-1"
              testID={`home.rsvp.going.${eventId}`}
              accessibilityLabel={t("mobile.family.rsvp.markGoingA11y", { who: whoKind, name })}
              onPress={() => send("confirmed")}
            >
              {emphasis === "primary" ? null : <Icon as={Check} size={16} strokeWidth={2.25} />}
              <Button.Label className="font-body-semibold">
                {t("mobile.labels.rsvp.confirmed")}
              </Button.Label>
            </Button>
          ) : null}
          {canDecline ? (
            <MorphConfirmButton
              className="flex-1"
              testID={`home.rsvp.notGoing.${eventId}`}
              tone={declineTo === "cancelled" ? "danger" : "neutral"}
              direction="top"
              isDisabled={busy}
              label={t("mobile.family.rsvp.cantMakeIt")}
              accessibilityLabel={
                declineTo === "cancelled"
                  ? t("mobile.family.rsvp.cancelA11y", { who: whoKind, name })
                  : t("mobile.family.rsvp.markNotGoingA11y", { who: whoKind, name })
              }
              prompt={
                declineTo === "cancelled"
                  ? `${cantTitle} ${t("mobile.family.rsvp.letCoachesKnow")}`
                  : cantTitle
              }
              confirmLabel={
                declineTo === "cancelled"
                  ? t("mobile.family.rsvp.cancelRsvp")
                  : t("mobile.family.rsvp.cantMakeIt")
              }
              keepLabel={t("mobile.family.rsvp.keepGoing")}
              onConfirm={() => (declineTo === "cancelled" ? askReason() : send("declined"))}
            />
          ) : null}
        </>
      )}
    </View>
  );
}
