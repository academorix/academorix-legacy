import { useEvent } from "@academorix/api/react";
import { type Id } from "@academorix/domain";
import { Button, TextArea } from "heroui-native";
import { useState } from "react";
import { View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";

import { useI18n } from "@/lib/i18n";
import { useRsvpAction } from "@/components/family/use-rsvp-action";
import { QueryPending } from "@/components/ui/screen";
import { SheetHeader } from "@/components/ui/sheet-header";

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
  const { respond, isPending } = useRsvpAction();

  // Find the athlete's RSVP to get the first name
  const rsvp = q.data?.rsvps.find((r) => r.athleteId === athleteId);
  const firstName = rsvp?.athlete.firstName ?? "…";
  const whoKind = self ? "self" : "other";
  const cantTitle = t("mobile.family.rsvp.cantMakeItTitle", { who: whoKind, name: firstName });

  if (!q.data) return <QueryPending query={q} rows={2} />;

  return (
    <View className="gap-4 p-6 pb-8">
      <SheetHeader title={cantTitle} subtitle={t("mobile.family.rsvp.letCoachesKnow")} />
      <ReasonField
        eventId={eventId}
        athleteId={athleteId}
        firstName={firstName}
        self={self}
        version={rsvp?.version}
      />
    </View>
  );
}

function ReasonField({
  eventId,
  athleteId,
  firstName,
  self,
  version,
}: {
  eventId: Id<"event">;
  athleteId: Id<"athlete">;
  firstName: string;
  self: boolean;
  /** The invitation's version when this sheet opened. */
  version: number | undefined;
}) {
  const { t } = useI18n();
  const { respond } = useRsvpAction();
  const [reason, setReason] = useState("");
  const valid = reason.trim().length > 0;

  const submit = () => {
    if (!valid) return;
    void respond({
      eventId,
      athleteId,
      athleteName: firstName,
      status: "cancelled",
      note: reason.trim(),
      self,
      ...(version !== undefined ? { expectedVersion: version } : {}),
    });
    router.back();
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
        isDisabled={!valid}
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
