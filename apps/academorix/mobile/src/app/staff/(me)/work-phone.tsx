import type { WorkforceDevicePlatform } from "@academorix/api";
import {
  useAskWorkforceDeviceMutation,
  useRevokeWorkforceDeviceMutation,
} from "@academorix/api/react";
import { Stack } from "expo-router";
import { Button } from "heroui-native";
import { Smartphone } from "lucide-react-native";
import { useRef, useState } from "react";
import { Alert, Platform, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { CalmNotice } from "@/src/components/security/calm-notice";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormField } from "@/src/components/ui/form-field";
import { Icon } from "@/src/components/ui/icon";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { Eyebrow } from "@/src/components/ui/typography";
import { useWorkPhone } from "@/src/components/app-error-screen/workforce/use-work-phone";
import {
  DEFAULT_LABEL_KEY,
  LABEL_MAX,
  PHONE_LABEL_PROBLEM_KEY,
  canSetUpHere,
  canStopHere,
  formatFingerprint,
  phoneLabelProblem,
  workPhoneState,
  workPhoneStatusKey,
  workPhoneWordKey,
  type WorkPhoneState,
} from "@/src/components/app-error-screen/workforce/work-phone-model";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";
import { createPresenceKey, deletePresenceKey } from "@/modules/presence-key";

/*
 * Me › Work phone (W5, ACA-1975, ACA-2486): bind this phone to the person's account so it can
 * prove they are here with their own Face ID or fingerprint at clock-in, clock-out and an
 * inspector's visit. "Set up this phone" makes a key inside the phone's secure chip and sends only
 * its public half; a manager approves it in the console. The face or fingerprint never leaves the
 * phone and is never read by the app: the OS checks it and the chip signs.
 *
 * What the screen shows is the server's list of the person's own phones and its answers
 * (`canRevoke`); "this phone" is the one whose key fingerprint matches. A calm screen: no poster,
 * no entrance motion.
 */

const WORD_TONE: Record<WorkPhoneState["kind"], Tone> = {
  none: "neutral",
  rejected: "danger",
  waiting: "warning",
  active: "success",
};

const platformOf = (): WorkforceDevicePlatform => (Platform.OS === "ios" ? "ios" : "android");

export default function WorkPhoneScreen() {
  const { t } = useI18n();
  const phone = useWorkPhone();
  return (
    <>
      <Stack.Screen
        options={{ title: t("mobile.workforce.phone.title"), headerLargeTitle: true }}
      />
      <Screen
        contentClassName="gap-6"
        testID="workPhone.root"
        onRefresh={() => Promise.all([phone.devices.refetch(), phone.refreshKey()])}
      >
        <Text className="px-1 font-body text-base leading-6 text-muted">
          {t("mobile.workforce.phone.intro")}
        </Text>
        <QueryState query={phone.devices} title={t("mobile.workforce.phone.title")}>
          {(data) => (
            <PhoneBody
              state={workPhoneState(data.items, phone.fingerprint)}
              capable={phone.capable}
              onChanged={phone.refreshKey}
            />
          )}
        </QueryState>
      </Screen>
    </>
  );
}

function PhoneBody({
  state,
  capable,
  onChanged,
}: {
  state: WorkPhoneState;
  capable: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const ask = useAskWorkforceDeviceMutation();
  const revoke = useRevokeWorkforceDeviceMutation();
  const platform = platformOf();
  const [label, setLabel] = useState(() => t(DEFAULT_LABEL_KEY[platform]));
  const [labelError, setLabelError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const device = state.kind === "none" ? null : state.device;

  async function setUp() {
    if (running.current) return;
    const problem = phoneLabelProblem(label);
    if (problem) {
      setLabelError(t(PHONE_LABEL_PROBLEM_KEY[problem]));
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const key = await createPresenceKey();
      await ask.mutateAsync({
        label: label.trim(),
        platform: key.platform,
        publicKey: key.publicKey,
      });
      await onChanged();
      toastSuccess(toast, t("mobile.workforce.phone.sent"), t("mobile.workforce.phone.sentBody"));
    } catch (e) {
      toastFailure(toast, t("mobile.workforce.phone.sendFailed"), e, {
        fallback: t("mobile.workforce.phone.keyFailed"),
      });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function stop(id: string) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("mobile.workforce.phone.stop.title"), t("mobile.workforce.phone.stop.body"), [
      { text: t("mobile.workforce.phone.stop.keep"), style: "cancel" },
      {
        text: t("mobile.workforce.phone.stop.confirm"),
        style: "destructive",
        onPress: () => {
          void revoke
            .mutateAsync({ id })
            .then(async () => {
              await deletePresenceKey();
              await onChanged();
              toastSuccess(toast, t("mobile.workforce.phone.stopped"));
            })
            .catch((e: unknown) => toastFailure(toast, t("mobile.workforce.phone.stopFailed"), e));
        },
      },
    ]);
  }

  const setUpOffered = canSetUpHere(state, capable);
  const word = t(workPhoneWordKey(state));
  return (
    <View className="gap-6">
      <Card className="gap-3 p-4">
        <View className="flex-row items-center gap-3">
          <Icon as={Smartphone} size={24} color="muted" />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={1.6}
              className="font-body-semibold text-base text-foreground"
              testID="workPhone.label"
            >
              {device ? device.label : t("mobile.workforce.phone.noneTitle")}
            </Text>
            {device ? (
              <Text maxFontSizeMultiplier={1.6} className="font-body text-sm text-muted">
                {t("mobile.workforce.phone.askedOn", { date: shortDate(device.requestedAt) })}
              </Text>
            ) : null}
          </View>
          <Pill label={word} tone={WORD_TONE[state.kind]} icon={null} />
        </View>
        <Text
          maxFontSizeMultiplier={1.6}
          className="font-body text-sm leading-5 text-foreground"
          testID="workPhone.status"
        >
          {t(workPhoneStatusKey(state))}
        </Text>
        {device ? (
          <Text
            maxFontSizeMultiplier={1.6}
            className="font-body text-sm text-muted"
            testID="workPhone.fingerprint"
          >
            {t("mobile.workforce.phone.fingerprint", {
              fingerprint: `⁦${formatFingerprint(device.fingerprint)}⁩`,
            })}
          </Text>
        ) : null}
        {device?.decisionNote && state.kind === "rejected" ? (
          <Text
            maxFontSizeMultiplier={1.6}
            className="font-body text-sm leading-5 text-foreground"
            testID="workPhone.note"
          >
            {t("mobile.workforce.phone.managerNote", { note: device.decisionNote })}
          </Text>
        ) : null}
      </Card>

      {!capable && !(state.kind === "active" && state.here) ? (
        <CalmNotice
          testID="workPhone.unavailable"
          text={t("mobile.workforce.presence.unavailable")}
        />
      ) : null}

      {setUpOffered ? (
        <View className="gap-3">
          <Eyebrow className="px-1">
            {state.kind === "active"
              ? t("mobile.workforce.phone.replaceTitle")
              : t("mobile.workforce.phone.setUpTitle")}
          </Eyebrow>
          <FormField
            label={t("mobile.workforce.phone.label.name")}
            labelClassName="font-body-semibold"
            error={labelError}
            testID="workPhone.name"
            accessibilityLabel={t("mobile.workforce.phone.label.name")}
            value={label}
            onChangeText={(v) => {
              setLabel(v);
              setLabelError(null);
            }}
            inputClassName="font-body"
            inputProps={{
              maxLength: LABEL_MAX,
              returnKeyType: "done",
              onSubmitEditing: () => void setUp(),
            }}
          />
          <Text maxFontSizeMultiplier={1.6} className="px-1 font-body text-sm leading-5 text-muted">
            {t("mobile.workforce.phone.setUpBody")}
          </Text>
          <Button
            size="lg"
            testID="workPhone.setUp"
            accessibilityLabel={
              state.kind === "active"
                ? t("mobile.workforce.phone.replace")
                : t("mobile.workforce.phone.setUp")
            }
            accessibilityState={{ busy, disabled: busy || !online }}
            isDisabled={busy || !online}
            onPress={() => void setUp()}
          >
            {busy ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {state.kind === "active"
                ? t("mobile.workforce.phone.replace")
                : t("mobile.workforce.phone.setUp")}
            </Button.Label>
          </Button>
          {!online ? (
            <Text maxFontSizeMultiplier={1.6} className="px-1 font-body text-sm text-muted">
              {t("mobile.workforce.phone.offline")}
            </Text>
          ) : null}
        </View>
      ) : null}

      {device && canStopHere(state) ? (
        <Button
          variant="danger-soft"
          testID="workPhone.stop"
          accessibilityLabel={t("mobile.workforce.phone.stop.action")}
          accessibilityState={{ busy: revoke.isPending, disabled: revoke.isPending || !online }}
          isDisabled={revoke.isPending || !online}
          onPress={() => stop(device.id)}
        >
          {revoke.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {t("mobile.workforce.phone.stop.action")}
          </Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
