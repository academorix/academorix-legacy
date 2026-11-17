import type { GateCheckInResult } from "@academorix/api";
import {
  useCheckInGates,
  useDeskBranch,
  useEffectiveSettings,
  useGateCheckIn,
} from "@academorix/api/react";
import { inDeskBranch } from "@academorix/domain";
import { useActiveScope, useCan } from "@academorix/tenancy";
import * as Haptics from "@/lib/haptics";
import { Button } from "heroui-native";
import { Nfc, QrCode } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Platform, Text, View } from "react-native";

import { DeskBranchPicker } from "@/components/front-desk/desk-branch-picker";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { PressableScale } from "@/components/ui/press";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { SuccessTick } from "@/components/ui/success-tick";
import { QrScanner } from "@/components/safety/qr-scanner";
import { credentialUid, OUTCOME, scannerVibrates } from "@/lib/gate-check-in";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";
import { cancelNfcRead, canReadNfc, readTagUid } from "@/modules/nfc-reader";

/*
 * Gate check-in on the staff phone (blueprint §13.7, owner decision D-8). Pick the gate, then
 * tap a member's band / card on the phone (Core NFC on iOS, reader mode on Android) or scan
 * their credential QR — the fallback on phones without NFC. Each read is one
 * `POST /attendance/check-in`; the server finds the holder's session, debounces repeat taps
 * and refuses lost / revoked bands. Fixed gate readers call the same endpoint with an academy
 * API key as a bearer token ("Front desk: Full", scoped to the gate's branch).
 */
export default function GateCheckInScreen() {
  const { t } = useI18n();
  const allowed = useCan("reception.checkin");
  const gates = useCheckInGates(allowed);
  // The desk's default branch (spec 057 V.28): its gates are the ones offered.
  const { selectable } = useActiveScope();
  const desk = useDeskBranch(selectable, allowed);
  const checkIn = useGateCheckIn();
  const { toast } = useToast();
  const [picked, setPicked] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [reading, setReading] = useState(false);
  const [last, setLast] = useState<GateCheckInResult | null>(null);
  // Counts reads, so the tick draws again for each fresh check-in.
  const [reads, setReads] = useState(0);
  const nfc = canReadNfc();
  const vibrates = scannerVibrates(
    useEffectiveSettings("user").data?.entries.find((e) => e.key === "frontDesk.scanner.feedback")
      ?.value,
  );
  const buzz = (type: Haptics.NotificationFeedbackType) =>
    vibrates ? void Haptics.notificationAsync(type) : undefined;

  // Leaving the screen stops a pending Android reader-mode wait.
  useEffect(() => () => void cancelNfcRead(), []);

  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          calm
          illustration="primer-kiosk"
          testID="gate.noAccess"
          title={t("mobile.frontDesk.noAccessTitle")}
          description={t("mobile.frontDesk.noAccessDescription")}
        />
      </View>
    );

  const submit = (gateId: string, raw: string) => {
    const uid = credentialUid(raw);
    if (!uid) {
      buzz(Haptics.NotificationFeedbackType.Error);
      toast.show({ variant: "danger", label: t("mobile.gate.unreadable") });
      return;
    }
    checkIn.mutate(
      { uid, gateId },
      {
        onSuccess: (r) => {
          setLast(r);
          setReads((n) => n + 1);
          buzz(
            r.outcome === "checked_in" || r.outcome === "already"
              ? Haptics.NotificationFeedbackType.Success
              : Haptics.NotificationFeedbackType.Warning,
          );
        },
        onError: (e) => {
          buzz(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.frontDesk.checkInFailed"),
            description: e instanceof Error ? e.message : undefined,
          });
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
      buzz(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: t("mobile.gate.nfcFailed"),
        description: e instanceof Error ? e.message : undefined,
      });
    } finally {
      setReading(false);
    }
  };

  return (
    <Screen onRefresh={() => gates.refetch()}>
      <DeskBranchPicker desk={desk} />
      <QueryState query={gates}>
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
                  <View accessibilityRole="tablist" className="flex-row flex-wrap gap-2">
                    {list.map((g) => {
                      const on = g.id === gate.id;
                      return (
                        <PressableScale
                          key={g.id}
                          testID={`gate.pick.${g.id}`}
                          accessibilityRole="tab"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={g.label}
                          onPress={() => {
                            void Haptics.selectionAsync();
                            setPicked(g.id);
                            setLast(null);
                          }}
                          className={`min-h-11 justify-center rounded-md border px-3 py-2 ${on ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
                        >
                          <Text className="font-body-semibold text-sm text-foreground">
                            {g.label}
                          </Text>
                        </PressableScale>
                      );
                    })}
                  </View>
                </Section>
              ) : null}

              <Card className="gap-3">
                <Text className="font-heading text-lg text-foreground">{gate.label}</Text>
                {nfc ? (
                  <>
                    <Button
                      testID="gate.tap"
                      size="lg"
                      isDisabled={busy}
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
                  isDisabled={busy}
                  accessibilityLabel={t("mobile.gate.scanQr")}
                  onPress={() => setScanning(true)}
                >
                  <Icon as={QrCode} size={20} color={nfc ? "foreground" : "accent-foreground"} />
                  <Button.Label className="font-body-semibold">
                    {t("mobile.gate.scanQr")}
                  </Button.Label>
                </Button>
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
