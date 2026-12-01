import { stableErrorCode, type WorkforceClockEvent } from "@academorix/api";
import {
  useClockWorkforceMutation,
  useProveWorkforcePresenceMutation,
  useRequestWorkforcePresenceChallengeMutation,
  useWorkforceClock,
} from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Button, LinkButton } from "heroui-native";
import { Clock3 } from "lucide-react-native";
import { useRef, useState } from "react";
import { Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { CalmNotice } from "@/src/components/security/calm-notice";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import {
  CLOCK_DONE_KEY,
  CLOCK_FLAG_KEY,
  CLOCK_REFUSAL_KEY,
  clockPlainKey,
  clockPurpose,
  clockRefusalOf,
  clockStatusKey,
  latestOwnClockEvent,
  nextClockKind,
  offerWithoutCheck,
  ownLatestClockQuery,
  shownClockFlags,
  type ClockRefusal,
} from "@/src/components/app-error-screen/workforce/clock-model";
import { PresenceProofButton } from "@/src/components/app-error-screen/workforce/presence-proof-button";
import { useWorkPhone } from "@/src/components/app-error-screen/workforce/use-work-phone";
import {
  isWorkPhoneHere,
  type WorkPhoneState,
} from "@/src/components/app-error-screen/workforce/work-phone-model";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { dayLabel, time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { useToast } from "@/src/functions/toast.function";

/*
 * Me › Clock in and out (ACA-1975, ACA-2486): the person's own clock from their phone. With an
 * approved work phone here, the press is "Clock in with Face ID": the phone's own check unlocks
 * the secure-chip key, the server verifies the signature, and the clock-in carries the proof id.
 * Without one (no phone set up, another phone, a phone that can't make the key) the person clocks
 * in without the check, unless the server answers that the academy requires it; a manager can then
 * enter the event with a reason. The next press (in or out) follows the person's latest event,
 * read with their own staff id (a manager is otherwise answered a colleague's latest event).
 *
 * No position is read here: the server keeps only at the venue yes / no from a reading, and this
 * build has no location reading, so the academy's location rule answers for itself.
 */

export default function ClockScreen() {
  const { t } = useI18n();
  const { me } = useSignedIn();
  const staffId = me.user.id;
  const phone = useWorkPhone();
  const latest = useWorkforceClock(ownLatestClockQuery(staffId));
  return (
    <>
      <Stack.Screen
        options={{ title: t("mobile.workforce.clock.title"), headerLargeTitle: true }}
      />
      <Screen
        contentClassName="gap-6"
        testID="clock.root"
        onRefresh={() =>
          Promise.all([latest.refetch(), phone.devices.refetch(), phone.refreshKey()])
        }
      >
        <QueryState query={latest} title={t("mobile.workforce.clock.title")}>
          {(page) => (
            <ClockBody
              last={latestOwnClockEvent(page.items, staffId)}
              phoneState={phone.state}
              capable={phone.capable}
            />
          )}
        </QueryState>
      </Screen>
    </>
  );
}

function ClockBody({
  last,
  phoneState,
  capable,
}: {
  last: WorkforceClockEvent | null;
  phoneState: WorkPhoneState | null;
  capable: boolean;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const challenge = useRequestWorkforcePresenceChallengeMutation();
  const prove = useProveWorkforcePresenceMutation();
  const clock = useClockWorkforceMutation();
  const [proofRequired, setProofRequired] = useState(false);
  const [refusal, setRefusal] = useState<ClockRefusal | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const kind = nextClockKind(last);
  const proofHere = capable && phoneState !== null && isWorkPhoneHere(phoneState);

  async function send(proofId?: string) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      const event = await clock.mutateAsync({
        kind,
        phoneSeenAt: new Date().toISOString(),
        ...(proofId ? { proofId } : {}),
      });
      toastSuccess(toast, t(CLOCK_DONE_KEY[kind], { time: time(event.at) }));
    } catch (e) {
      const why = clockRefusalOf(stableErrorCode(e));
      if (why === null) {
        toastFailure(toast, t("mobile.workforce.clock.failed"), e);
      } else {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        if (why === "proof_required") setProofRequired(true);
        setRefusal(why);
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const flags = last ? shownClockFlags(last.flags) : [];
  const plainLabel = t(clockPlainKey(kind, proofHere));
  return (
    <View className="gap-6">
      <Card className="gap-3 p-4">
        <View className="flex-row items-center gap-3">
          <Icon as={Clock3} size={24} color="muted" />
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.6}
            className="min-w-0 flex-1 font-body-semibold text-base text-foreground"
            testID="clock.status"
          >
            {last
              ? t(clockStatusKey(last), { time: time(last.at), day: dayLabel(last.at) })
              : t(clockStatusKey(last))}
          </Text>
        </View>
        {last?.proof?.verified ? (
          <Text maxFontSizeMultiplier={1.6} className="font-body text-sm text-muted">
            {t("mobile.workforce.clock.proved")}
          </Text>
        ) : null}
        {flags.length ? (
          <View className="flex-row flex-wrap gap-2" testID="clock.flags">
            {flags.map((f) => (
              <Pill key={f} label={t(CLOCK_FLAG_KEY[f])} tone="neutral" icon={null} />
            ))}
          </View>
        ) : null}
      </Card>

      {refusal ? (
        <Notice tone="warning" role="alert" liveRegion="polite" testID="clock.refusal">
          {t(CLOCK_REFUSAL_KEY[refusal])}
        </Notice>
      ) : null}

      {proofHere ? (
        <PresenceProofButton
          purpose={clockPurpose(kind)}
          requestChallenge={challenge.mutateAsync}
          submitProof={prove.mutateAsync}
          onProved={(proofId) => send(proofId)}
          isDisabled={busy}
          testID="clock.proof"
        />
      ) : (
        <View className="gap-2">
          <CalmNotice
            testID="clock.noPhone"
            text={
              capable
                ? t("mobile.workforce.clock.noPhone")
                : t("mobile.workforce.presence.unavailable")
            }
          />
          {capable ? (
            <LinkButton
              size="sm"
              testID="clock.setUpPhone"
              accessibilityLabel={t("mobile.workforce.clock.setUpPhone")}
              onPress={() => router.push("/staff/work-phone")}
              className="h-auto min-h-11 self-start px-1"
            >
              <LinkButton.Label className="font-body-semibold text-sm text-link">
                {t("mobile.workforce.clock.setUpPhone")}
              </LinkButton.Label>
            </LinkButton>
          ) : null}
        </View>
      )}

      {offerWithoutCheck(proofRequired) ? (
        <View className="gap-2">
          <Button
            size="lg"
            variant={proofHere ? "secondary" : "primary"}
            testID="clock.plain"
            accessibilityLabel={plainLabel}
            accessibilityState={{ busy, disabled: busy || !online }}
            isDisabled={busy || !online}
            onPress={() => void send()}
          >
            {busy ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">{plainLabel}</Button.Label>
          </Button>
          {!online ? (
            <Text maxFontSizeMultiplier={1.6} className="px-1 font-body text-sm text-muted">
              {t("mobile.workforce.clock.offline")}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
