import type { GateCheckInResult } from "@academorix/api";
import {
  useCheckInGates,
  useDeskBranch,
  useEffectiveSettings,
  useGateCheckIn,
} from "@academorix/api/react";
import { inDeskBranch } from "@academorix/domain";
import { useActiveScope, useCan } from "@academorix/tenancy";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { ToggleButton, ToggleButtonGroup } from "heroui-native-pro";
import { Nfc, QrCode } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Platform, Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { DeskBranchPicker } from "@/src/components/front-desk/desk-branch-picker";
import { Empty } from "@/src/components/ui/empty";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { PermissionGateState, usePermissionGate } from "@/src/components/ui/permission-gate";
import { gateWaits } from "@/src/components/ui/permission-gate-model";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { QrScanner } from "@/src/components/safety/qr-scanner";
import { useIsOnline } from "@/src/functions/connectivity.function";
import {
  credentialUid,
  OUTCOME,
  outcomeSound,
  scannerSounds,
  scannerVibrates,
} from "@/src/functions/gate-check-in.function";
import {
  playScanSound,
  preloadScanSounds,
  type ScanSound,
} from "@/src/functions/scanner-sound.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";
import { cancelNfcRead, canReadNfc, readTagUid } from "@/src/build/modules/nfc-reader";

/*
 * Gate check-in on the staff phone (blueprint §13.7, owner decision D-8). Pick the gate, then
 * tap a member's band / card on the phone (Core NFC on iOS, reader mode on Android) or scan
 * their credential QR — the fallback on phones without NFC. Each read is one
 * `POST /attendance/check-in`; the server finds the holder's session, debounces repeat taps
 * and refuses lost / revoked bands. Fixed gate readers call the same endpoint with an academy
 * API key as a bearer token ("Front desk: Full", scoped to the gate's branch).
 */
const HAPTIC: Record<ScanSound, Haptics.NotificationFeedbackType> = {
  success: Haptics.NotificationFeedbackType.Success,
  warning: Haptics.NotificationFeedbackType.Warning,
  error: Haptics.NotificationFeedbackType.Error,
};

export default function GateCheckInScreen() {
  const { t } = useI18n();
  const allowed = useCan("reception.checkin");
  // A permission read that failed is "can't reach", never "your role can't" (ACA-2933).
  const permissionGate = usePermissionGate(allowed);
  const gates = useCheckInGates(allowed);
  // The desk's default branch (spec 057 V.28): its gates are the ones offered.
  const { selectable } = useActiveScope();
  const desk = useDeskBranch(selectable, allowed);
  const checkIn = useGateCheckIn({ networkMode: "always" });
  const online = useIsOnline();
  const { toast } = useToast();
  const [picked, setPicked] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [reading, setReading] = useState(false);
  const [last, setLast] = useState<GateCheckInResult | null>(null);
  // Counts reads, so the tick draws again for each fresh check-in.
  const [reads, setReads] = useState(0);
  const nfc = canReadNfc();
  const feedback = useEffectiveSettings("user").data?.entries.find(
    (e) => e.key === "frontDesk.scanner.feedback",
  )?.value;
  const vibrates = scannerVibrates(feedback);
  const sounds = scannerSounds(feedback);
  // A read's feedback: a buzz and / or a sound, as the member chose (the result line always shows).
  const buzz = (kind: ScanSound) => {
    if (vibrates) void Haptics.notificationAsync(HAPTIC[kind]);
    if (sounds) playScanSound(kind);
  };

  // Warm the players while the gate is picked, so the first read's sound isn't late.
  useEffect(() => {
    if (sounds) preloadScanSounds();
  }, [sounds]);

  // Leaving the screen stops a pending Android reader-mode wait.
  useEffect(() => () => void cancelNfcRead(), []);

  if (gateWaits(permissionGate.view))
    return <PermissionGateState gate={permissionGate} title={t("mobile.queryState.title.gates")} />;
  if (!allowed)
    return (
      <MessageScreen
        shell="plain"
        calm
        illustration="primer-kiosk"
        testID="gate.noAccess"
        title={t("mobile.frontDesk.noAccessTitle")}
        description={t("mobile.frontDesk.noAccessDescription")}
      />
    );

  const submit = (gateId: string, raw: string) => {
    const uid = credentialUid(raw);
    if (!uid) {
      buzz("error");
      toast.show({ variant: "danger", label: t("mobile.gate.unreadable") });
      return;
    }
    checkIn.mutate(
      { uid, gateId },
      {
        onSuccess: (r) => {
          setLast(r);
          setReads((n) => n + 1);
          buzz(outcomeSound(r.outcome));
        },
        onError: (e) => {
          buzz("error");
          toastFailure(toast, t("mobile.frontDesk.checkInFailed"), e, { haptic: false });
        },
      },
    );
  };

  const tap = async (gateId: string) => {
    setReading(true);
    try {
      const uid = await readTagUid(t("mobile.gate.nfcPrompt"));
      if (uid) submit(gateId, uid);
    } catch (e) {
      buzz("error");
      toastFailure(toast, t("mobile.gate.nfcFailed"), e, { haptic: false });
    } finally {
      setReading(false);
    }
  };

  return (
    <Screen onRefresh={() => gates.refetch()}>
      <DeskBranchPicker desk={desk} />
      <QueryState query={gates} title={t("mobile.queryState.title.gates")}>
        {(all) => {
          // A branch without a gate of its own still offers the academy's, so a tap is never stuck.
          const mine = all.filter((g) => inDeskBranch(g.scopePath, desk.branch?.path));
          const list = mine.length ? mine : all;
          if (!list.length)
            return (
              <Empty
                calm
                illustration="primer-kiosk"
                testID="gate.noGates"
                title={t("mobile.gate.noGatesTitle")}
                description={t("mobile.gate.noGatesDescription")}
              />
            );
          const gate = list.find((g) => g.id === picked) ?? list[0]!;
          const busy = checkIn.isPending || reading;
          const outcome = last ? OUTCOME[last.outcome] : null;
          return (
            <>
              {list.length > 1 ? (
                <Section title={t("mobile.gate.gate")}>
                  <ToggleButtonGroup
                    selectionMode="single"
                    isDetached
                    disallowEmptySelection
                    selectedKeys={[gate.id]}
                    onSelectionChange={(keys: Iterable<unknown>) => {
                      const next = [...keys][0];
                      if (next === undefined || String(next) === gate.id) return;
                      void Haptics.selectionAsync();
                      setPicked(String(next));
                      setLast(null);
                    }}
                    accessibilityRole="tablist"
                    className="flex-row flex-wrap gap-2"
                  >
                    {list.map((g) => (
                      <ToggleButton
                        key={g.id}
                        id={g.id}
                        testID={`gate.pick.${g.id}`}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: g.id === gate.id }}
                        accessibilityLabel={g.label}
                        className="min-h-11"
                      >
                        <ToggleButton.Label className="font-body-semibold text-sm">
                          {g.label}
                        </ToggleButton.Label>
                      </ToggleButton>
                    ))}
                  </ToggleButtonGroup>
                </Section>
              ) : null}

              <Card className="gap-3">
                <Text className="font-heading text-lg text-foreground">{gate.label}</Text>
                {nfc ? (
                  <>
                    <Button
                      testID="gate.tap"
                      size="lg"
                      isDisabled={busy || !online}
                      accessibilityLabel={t("mobile.gate.tapBand")}
                      onPress={() => void tap(gate.id)}
                    >
                      <Icon as={Nfc} size={20} color="accent-foreground" />
                      <Button.Label className="font-body-semibold">
                        {reading && Platform.OS === "android"
                          ? t("mobile.gate.holdNear")
                          : t("mobile.gate.tapBand")}
                      </Button.Label>
                    </Button>
                    {reading && Platform.OS === "android" ? (
                      <Button
                        testID="gate.stopReading"
                        variant="ghost"
                        accessibilityLabel={t("mobile.gate.stopReading")}
                        onPress={() => void cancelNfcRead()}
                      >
                        <Button.Label>{t("mobile.gate.stopReading")}</Button.Label>
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <Text className="font-body text-sm text-muted">{t("mobile.gate.noNfc")}</Text>
                )}
                <Button
                  testID="gate.scanQr"
                  size="lg"
                  variant={nfc ? "secondary" : "primary"}
                  isDisabled={busy || !online}
                  accessibilityLabel={t("mobile.gate.scanQr")}
                  onPress={() => setScanning(true)}
                >
                  <Icon as={QrCode} size={20} color={nfc ? "foreground" : "accent-foreground"} />
                  <Button.Label className="font-body-semibold">
                    {t("mobile.gate.scanQr")}
                  </Button.Label>
                </Button>
                {!online ? (
                  <Text className="font-body text-sm text-muted" testID="gate.offline">
                    {t("mobile.offline.needsConnection")}
                  </Text>
                ) : null}
              </Card>

              {last && outcome ? (
                <View accessibilityLiveRegion="polite" testID="gate.result">
                  <Card className="gap-2">
                    <View className="flex-row items-center gap-3">
                      {/* The tick only for a fresh check-in; every outcome also has its word. */}
                      {last.outcome === "checked_in" ? (
                        <SuccessTick key={reads} size={24} label={t(outcome.label)} />
                      ) : null}
                      <Pill label={t(outcome.label)} tone={outcome.tone} />
                    </View>
                    <Text className="font-body text-sm text-muted">
                      {t(
                        last.holderKind === "staff"
                          ? "mobile.gate.holder.staff"
                          : "mobile.gate.holder.athlete",
                      )}
                    </Text>
                  </Card>
                </View>
              ) : null}

              <QrScanner
                visible={scanning}
                onClose={() => setScanning(false)}
                parse={credentialUid}
                pointText={t("mobile.gate.qrPoint")}
                invalidText={t("mobile.gate.qrInvalid")}
                onCode={(uid) => {
                  setScanning(false);
                  submit(gate.id, uid);
                }}
              />
            </>
          );
        }}
      </QueryState>
    </Screen>
  );
}
