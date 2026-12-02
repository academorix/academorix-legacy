import { useEvent } from "@academorix/api/react";
import { type Id } from "@academorix/domain";
import { Button, TextArea } from "heroui-native";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";

import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { sendReason } from "@/src/components/family/rsvp-reason-model";
import { useRsvpAction } from "@/src/components/family/use-rsvp-action";
import { QueryPending } from "@/src/components/ui/screen";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Face } from "@/src/components/ui/staff-avatar";
import { dayLabel, time } from "@/src/functions/format.function";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * Native formSheet route for the RSVP cancellation reason on Android.
 * (iOS uses Alert.prompt). Looks up the athlete's first name from
 * useEvent(eventId).data?.rsvps and calls useRsvpAction().respond()
 * with status "cancelled" and the note.
 *
 * Route params: eventId, athleteId, self ("1" or "0").
 */
export default function RsvpReasonRoute() {
  const { t } = useI18n();
  const { eventId, athleteId, self } = useLocalSearchParams<{
    eventId: string;
    athleteId: string;
    self: string;
  }>();

  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.family.rsvp.cancelRsvp"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.55, 0.9],
          sheetGrabberVisible: true,
          headerShown: false,
        }}
      />
      <RsvpReasonForm
        eventId={eventId as Id<"event">}
        athleteId={athleteId as Id<"athlete">}
        self={self === "1"}
      />
    </>
  );
}

function RsvpReasonForm({
  eventId,
  athleteId,
  self,
}: {
  eventId: Id<"event">;
  athleteId: Id<"athlete">;
  self: boolean;
}) {
  const { t } = useI18n();
  const q = useEvent(eventId);
  // Find the athlete's RSVP to get the first name
  const rsvp = q.data?.rsvps.find((r) => r.athleteId === athleteId);
  const firstName = rsvp?.athlete.firstName ?? "…";
  const whoKind = self ? "self" : "other";
  const cantTitle = t("mobile.family.rsvp.cantMakeItTitle", { who: whoKind, name: firstName });

  const [saved, setSaved] = useState(false);
  // The sheet closes a moment after the tick, so the answer is seen to be saved.
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  if (!q.data) return <QueryPending query={q} rows={2} title={t("mobile.queryState.title.rsvp")} />;
  const event = q.data.event;

  return (
    <View className="gap-4 overflow-hidden p-6 pb-8">
      <ToneGlow programme={event.sportKey} height={200} />
      <SheetHeader title={cantTitle} subtitle={t("mobile.family.rsvp.letCoachesKnow")} />
      <StripeRow
        testID="rsvp-reason.context"
        programme={programmeOf(event.sportKey)}
        title={event.title}
        subtitle={`${dayLabel(event.startsAt)} · ${time(event.startsAt)}`}
        leading={
          rsvp ? (
            <Face
              kind="athlete"
              size="sm"
              firstName={rsvp.athlete.firstName}
              lastName={rsvp.athlete.lastName}
              photoUrl={rsvp.athlete.photoUrl}
              seed={rsvp.athlete.id}
              sportKey={event.sportKey}
            />
          ) : undefined
        }
      />
      {saved ? (
        <View testID="rsvp-reason.saved" className="items-center gap-3 py-6">
          <SuccessTick
            size={72}
            label={t("mobile.event.reason.saved")}
            onDone={() => {
              closeTimer.current = setTimeout(() => router.back(), 600);
            }}
          />
          <Text className="font-body-semibold text-base text-foreground">
            {t("mobile.event.reason.saved")}
          </Text>
        </View>
      ) : (
        <ReasonField
          eventId={eventId}
          athleteId={athleteId}
          firstName={firstName}
          self={self}
          version={rsvp?.version}
          onSaved={() => setSaved(true)}
        />
      )}
    </View>
  );
}

function ReasonField({
  eventId,
  athleteId,
  firstName,
  self,
  version,
  onSaved,
}: {
  eventId: Id<"event">;
  athleteId: Id<"athlete">;
  firstName: string;
  self: boolean;
  /** The invitation's version when this sheet opened. */
  version: number | undefined;
  /** The answer was sent (or queued offline): the sheet shows it saved, then closes. */
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const { respond } = useRsvpAction();
  const { toast } = useToast();
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const valid = reason.trim().length > 0;

  const submit = () => {
    if (!valid || sending) return;
    setSending(true);
    // A failed write keeps the sheet open (the toast says why) and the button enabled again, with
    // the typed reason kept, so a retry sends the same request (F12).
    void sendReason(
      reason,
      (note) =>
        respond({
          eventId,
          athleteId,
          athleteName: firstName,
          status: "cancelled",
          note,
          self,
          ...(version !== undefined ? { expectedVersion: version } : {}),
        }),
      (e) => toastFailure(toast, t("mobile.labels.rsvp.toast.failed"), e),
    ).then((outcome) => {
      setSending(false);
      if (outcome === "saved") onSaved();
    });
  };

  return (
    <View className="gap-4">
      <TextArea
        value={reason}
        onChangeText={setReason}
        placeholder={t("mobile.ui.reason.sharedPlaceholder")}
        accessibilityLabel={t("mobile.ui.reason.label")}
        testID="rsvp-reason-input"
        numberOfLines={3}
        autoFocus
        className="font-body"
      />
      <Button
        variant="danger"
        isDisabled={!valid || sending}
        onPress={submit}
        testID="rsvp-reason-submit"
        accessibilityLabel={t("mobile.family.rsvp.cancelRsvp")}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.family.rsvp.cancelRsvp")}
        </Button.Label>
      </Button>
    </View>
  );
}
