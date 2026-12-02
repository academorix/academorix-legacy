import { stableErrorCode } from "@academorix/api";
import { Button } from "heroui-native";
import { CircleAlert, FingerprintPattern, ScanFace } from "lucide-react-native";
import { useCallback, useMemo, useRef, useState } from "react";
import { Platform, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { biometricName, useBiometrics } from "@/src/components/biometrics/biometrics";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { canMakePresenceKey, signPresence } from "@/modules/presence-key";

import {
  PRESENCE_ACTION_KEY,
  PRESENCE_FAILURE_KEY,
  provePresence,
  type PresenceFailure,
  type PresenceProofSteps,
  type PresencePurpose,
} from "./presence-proof";

/*
 * The one control that makes a presence proof (ACA-1975): "Clock in with Face ID", "Confirm the
 * visit with fingerprint". It asks the server for a challenge, lets the phone's own biometric
 * check unlock the bound key to sign it, sends the signature, and hands the proof id to
 * `onProved` — the screen then sends it with the clock-in (`proofId`) or the inspection confirm
 * (`presenceProofId`). The two server calls come in as the screen's mutation hooks
 * (`mutateAsync`), so this never calls the network itself.
 *
 * A phone that can't make the key (no secure chip, no strong biometrics, an older build) shows why
 * and points to the manager's manual entry instead of a button. Offline it is disabled: a challenge
 * needs the server.
 */
export function PresenceProofButton({
  purpose,
  subject,
  requestChallenge,
  submitProof,
  onProved,
  isDisabled = false,
  testID = "presence-proof",
}: {
  purpose: PresencePurpose;
  /** The thing the proof is for, when the phone knows it before asking (never a handshake code). */
  subject?: string;
  requestChallenge: PresenceProofSteps["requestChallenge"];
  submitProof: PresenceProofSteps["submitProof"];
  onProved: (proofId: string) => void | Promise<void>;
  isDisabled?: boolean;
  testID?: string;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const { kind } = useBiometrics();
  const capable = useMemo(() => canMakePresenceKey(), []);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<PresenceFailure | null>(null);
  const running = useRef(false);

  const method = biometricName(kind, t);
  const label = busy
    ? t("mobile.workforce.presence.busy")
    : t(PRESENCE_ACTION_KEY[purpose], { method });

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailure(null);
    const outcome = await provePresence(
      {
        requestChallenge,
        submitProof,
        sign: (text) =>
          signPresence(text, {
            prompt: t("mobile.workforce.presence.prompt"),
            cancel: t("mobile.workforce.presence.cancel"),
          }),
        codeOf: stableErrorCode,
      },
      purpose,
      subject,
    );
    running.current = false;
    setBusy(false);
    if (outcome.kind === "proved") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await onProved(outcome.proofId);
    } else if (outcome.kind === "failed") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setFailure(outcome.reason);
    }
  }, [onProved, purpose, requestChallenge, subject, submitProof, t]);

  if (!capable)
    return (
      <PresenceNote
        text={t("mobile.workforce.presence.unavailable")}
        testID={`${testID}-unavailable`}
      />
    );

  return (
    <View className="gap-2">
      <Button
        isDisabled={isDisabled || busy || !online}
        accessibilityLabel={label}
        accessibilityState={{ busy, disabled: isDisabled || busy || !online }}
        onPress={() => void run()}
        testID={testID}
      >
        <Icon
          as={kind === "fingerprint" || Platform.OS === "android" ? FingerprintPattern : ScanFace}
          size={20}
          color="accent-foreground"
        />
        <Button.Label>{label}</Button.Label>
      </Button>
      {failure ? (
        <PresenceNote text={t(PRESENCE_FAILURE_KEY[failure])} testID={`${testID}-failure`} />
      ) : null}
    </View>
  );
}

/** A short reason line with an icon (the words carry the meaning, never the colour alone). */
function PresenceNote({ text, testID }: { text: string; testID: string }) {
  return (
    <View
      className="flex-row items-start gap-2"
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={text}
      testID={testID}
    >
      <Icon as={CircleAlert} size={18} color="warning" />
      <Text maxFontSizeMultiplier={1.4} className="font-body min-w-0 flex-1 text-sm text-muted">
        {text}
      </Text>
    </View>
  );
}
