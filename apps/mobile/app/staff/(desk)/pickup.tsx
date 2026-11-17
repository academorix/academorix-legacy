import {
  useDeskVerifyPickup,
  useEffectiveSettings,
  useReceptionBoard,
} from "@academorix/api/react";
import type { VerifyPickupResult } from "@academorix/api";
import { PICKUP_CODE_LENGTH, type Id } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { Button, Label } from "heroui-native";
import { CloudOff, QrCode, ShieldX } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { ChoiceChip } from "@/components/commerce/choice-chip";
import { toastFailure } from "@/components/commerce/feedback";
import { SlideToPayButton, useScreenReader } from "@/components/commerce/slide-to-pay-button";
import { QrScanner } from "@/components/safety/qr-scanner";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { CodeField } from "@/components/ui/code-field";
import type { CodeStatus } from "@/components/ui/code-field-logic";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { QueryPending } from "@/components/ui/screen";
import { SuccessTick } from "@/components/ui/success-tick";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { useIsOnline } from "@/lib/connectivity";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { pickupFallbackText } from "@/lib/pickup-fallback";
import { verticalScrollProps } from "@/lib/scroll";
import { useSharedDesk } from "@/lib/shared-desk";
import { deskActionAllowed } from "@/lib/shared-desk-policy";
import { useToast } from "@/lib/toast";

/*
 * Pickup at the desk (spec 054 wave 2, OD-5). Scan the collector's QR (or type the one-time code)
 * for a session; the server decides the release. Pickup is never queued: offline the screen
 * refuses and shows the academy's written fallback instruction instead, because a release made
 * "later" is no release at all.
 */
export default function DeskPickupScreen() {
  const { t } = useI18n();
  const online = useIsOnline();
  const allowedHere = deskActionAllowed(useSharedDesk(), "pickupRelease");
  const allowed = useCan("reception.checkin") && allowedHere;
  const board = useReceptionBoard(undefined, allowed);
  // The "user" Effective Set carries the academy's values and is what the shared-desk policy reads.
  const settings = useEffectiveSettings("user");
  const verify = useDeskVerifyPickup();
  const { toast } = useToast();
  const [eventId, setEventId] = useState<Id<"event"> | null>(null);
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<VerifyPickupResult | null>(null);
  // A wrong or refused code shows the field's own icon and words (calm: no shake).
  const [codeStatus, setCodeStatus] = useState<CodeStatus>("idle");
  const [codeError, setCodeError] = useState<string | undefined>(undefined);
  // A slide cannot be used with a screen reader on: the same release is then a plain button.
  const screenReader = useScreenReader();

  if (!allowedHere)
    return (
      <View className="flex-1 bg-background">
        <Empty
          calm
          illustration="primer-kiosk"
          testID="desk.pickup.actionOff"
          title={t("mobile.sharedDesk.actionOff")}
        />
      </View>
    );
  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          calm
          illustration="primer-kiosk"
          testID="desk.pickup.noAccess"
          title={t("mobile.frontDesk.noAccessTitle")}
          description={t("mobile.frontDesk.noAccessDescription")}
        />
      </View>
    );

  // Offline: refuse, never queue; the academy's written instruction is the fallback (OD-5).
  if (!online)
    return (
      <View className="flex-1 gap-4 bg-background px-5 pt-6" testID="desk.pickup.offline">
        <View
          accessibilityRole="alert"
          className="gap-3 rounded-md border-2 border-warning bg-warning-soft p-4"
        >
          <View className="flex-row items-center gap-2">
            <Icon as={CloudOff} size={22} color="warning-soft-foreground" />
            <Title className="flex-1 text-lg text-warning-soft-foreground">
              {t("mobile.desk.pickup.offlineTitle")}
            </Title>
          </View>
          <Text className="font-body text-base text-foreground">
            {t("mobile.desk.pickup.offlineBody")}
          </Text>
        </View>
        <View className="gap-2 rounded-md border border-border bg-surface p-4">
          <Eyebrow>{t("mobile.desk.pickup.fallbackHeading")}</Eyebrow>
          <Text testID="desk.pickup.fallback" className="font-body text-base text-foreground">
            {pickupFallbackText(settings.data?.entries)}
          </Text>
        </View>
      </View>
    );

  if (board.isPending) return <QueryPending query={board} rows={3} />;
  const sessions = (board.data?.sessions ?? []).filter((s) => s.canCheckIn && !s.cancelled);
  const chosen = sessions.find((s) => s.eventId === eventId) ?? sessions[0] ?? null;

  const submit = (presented: string) => {
    if (!chosen) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // A new attempt starts clean, so a second wrong code shows its error again.
    setCodeStatus("idle");
    setCodeError(undefined);
    verify.mutate(
      { eventId: chosen.eventId, presented: { kind: "code", code: presented } },
      {
        onSuccess: (r) => {
          void Haptics.notificationAsync(
            r.outcome === "released"
              ? Haptics.NotificationFeedbackType.Success
              : Haptics.NotificationFeedbackType.Error,
          );
          setResult(r);
        },
        onError: (e) => {
          setCodeError(e instanceof Error ? e.message : undefined);
          setCodeStatus("error");
          toastFailure(toast, t("mobile.safety.verify.couldntVerify"), e);
        },
      },
    );
  };

  if (result) {
    const released = result.outcome === "released";
    const state = t(released ? "mobile.safety.verify.released" : "mobile.safety.verify.blocked");
    return (
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="flex-grow items-center justify-center gap-6 px-6 py-10"
        testID="desk.pickup.result"
      >
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLabel={t("mobile.safety.verify.resultA11y", {
            state,
            athlete: result.athleteName ?? "",
            reason: result.reason,
          })}
          className={`w-full items-center gap-4 rounded-md border-2 p-6 ${released ? "border-success bg-success-soft" : "border-danger bg-danger-soft"}`}
        >
          {released ? (
            // The one moving piece: the success tick, drawn once.
            <SuccessTick size={72} label={state} testID="desk.pickup.releasedTick" />
          ) : (
            <Icon as={ShieldX} size={64} color="danger-soft-foreground" strokeWidth={2} />
          )}
          <Title
            className={`text-center text-4xl leading-[44px] ${released ? "text-success-soft-foreground" : "text-danger-soft-foreground"}`}
          >
            {state}
          </Title>
          {result.athleteName ? (
            <DataNum className="text-center text-xl">{result.athleteName}</DataNum>
          ) : null}
          <Text className="text-center font-body text-base text-foreground">{result.reason}</Text>
        </View>
        {!released ? (
          <Text className="text-center font-body-semibold text-base text-foreground">
            {t("mobile.safety.verify.keepChild")}
            {result.alerted ? ` ${t("mobile.safety.verify.alerted")}` : ""}
          </Text>
        ) : null}
        <Button
          size="lg"
          className="w-full"
          testID="desk.pickup.next"
          accessibilityLabel={t("mobile.safety.verify.next")}
          onPress={() => {
            setResult(null);
            setCode("");
            setCodeStatus("idle");
            setCodeError(undefined);
          }}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.safety.verify.next")}
          </Button.Label>
        </Button>
      </ScrollView>
    );
  }

  const ready = code.length === PICKUP_CODE_LENGTH;
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-background"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-4"
        keyboardShouldPersistTaps="handled"
      >
        {sessions.length ? (
          <View className="gap-2">
            <Eyebrow className="px-1">{t("mobile.desk.pickup.session")}</Eyebrow>
            <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
              {sessions.map((s) => (
                <ChoiceChip
                  key={s.eventId}
                  testID={`desk.pickup.session.${s.eventId}`}
                  label={`${s.teamName} · ${s.title}`}
                  selected={chosen?.eventId === s.eventId}
                  onPress={() => setEventId(s.eventId)}
                />
              ))}
            </View>
          </View>
        ) : (
          <Empty
            calm
            compact
            illustration="primer-kiosk"
            testID="desk.pickup.noSessions"
            title={t("mobile.frontDesk.emptyTitle")}
            description={t("mobile.frontDesk.emptyDescription")}
          />
        )}
        <Button
          size="lg"
          variant="secondary"
          isDisabled={!chosen || verify.isPending}
          accessibilityLabel={t("mobile.safety.verify.scanA11y")}
          testID="desk.pickup.scan"
          onPress={() => setScanning(true)}
        >
          <Icon as={QrCode} size={18} />
          <Button.Label className="font-body-semibold">
            {t("mobile.safety.verify.scan")}
          </Button.Label>
        </Button>
        <QrScanner
          visible={scanning}
          onClose={() => setScanning(false)}
          onCode={(scanned) => {
            setScanning(false);
            setCode(scanned);
            submit(scanned);
          }}
        />
        <View className="gap-2">
          <Label>{t("mobile.safety.verify.codeLabel")}</Label>
          <CodeField
            calm
            testID="desk.pickup.codeInput"
            length={PICKUP_CODE_LENGTH}
            value={code}
            status={codeStatus}
            {...(codeError !== undefined ? { errorMessage: codeError } : {})}
            label={t("mobile.safety.verify.codeA11y")}
            onChange={(v) => {
              setCode(v);
              setCodeStatus("idle");
            }}
          />
          <Text className="text-center font-body text-sm text-muted">
            {t("mobile.safety.verify.codeHint")}
          </Text>
        </View>
        {screenReader ? (
          <Button
            size="lg"
            isDisabled={!ready || !chosen || verify.isPending}
            accessibilityLabel={t("mobile.safety.verify.verifyCode")}
            testID="desk.pickup.verify"
            onPress={() => submit(code)}
          >
            {verify.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.verify.verifyCode")}
            </Button.Label>
          </Button>
        ) : (
          <View testID="desk.pickup.slide">
            <SlideToPayButton
              label={t("mobile.desk.pickup.slide")}
              disabled={!ready || !chosen || verify.isPending}
              onConfirm={() => submit(code)}
            />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
