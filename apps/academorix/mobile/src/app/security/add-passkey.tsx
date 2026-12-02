import { isPasskeyCeremonyFailure } from "@academorix/identity";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { Illustration } from "@/src/components/brand/illustration";
import { toastSuccess } from "@/src/components/commerce/feedback";
import { dismissPasskeyNudge } from "@/src/components/auth/passkey-nudge";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CalmNotice } from "@/src/components/security/calm-notice";
import { Title } from "@/src/components/ui/typography";
import { authErrorKey, passkeyCancelled } from "@/src/functions/auth-errors.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { holdBackupCodes } from "@/src/functions/backup-codes-hold.function";
import { identity } from "@/src/functions/identity.function";
import { reportPasskeyFailure } from "@/src/functions/passkey-report.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useFactorsChanged } from "@/src/functions/security.function";
import { useSession } from "@/src/components/session/session";

/**
 * "Add a passkey" — offered once after a password sign-in (`PasskeyNudge`): the platform sheet
 * (Face ID / Touch ID / fingerprint / device PIN) creates it, identity stores it. "Not now"
 * closes the sheet for this time; "Don't ask again" stops the offer for good on this device.
 */
export default function AddPasskey() {
  const { t } = useI18n();
  const { toast } = useToast();
  const { me } = useSession();
  const changed = useFactorsChanged();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const added = await identity.registerPasskey();
      await changed();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toastSuccess(toast, t("auth.security.passkeyAdded"));
      if (me) await dismissPasskeyNudge(me.user.id);
      // ACA-2764: the backup codes issued with it are shown once, on their own screen.
      if (added.backupCodes.length > 0) {
        holdBackupCodes(added.backupCodes);
        return router.replace("/security/backup-codes");
      }
      router.back();
    } catch (e) {
      // Declining the system sheet declines the offer: carry on where the person was going,
      // quietly, as "Not now" does (ui.md 5g.8).
      if (isPasskeyCeremonyFailure(e)) reportPasskeyFailure(e, "register");
      if (passkeyCancelled(e)) return router.back();
      // A real failure: one plain sentence from the shared map, no error name (ACA-2765).
      const key = authErrorKey(e, "passkey", "register");
      if (key) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setError(t(key === "mobile.auth.error.passkey" ? "auth.security.error" : key));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-8 pt-6">
      <View className="items-center">
        <Illustration name="primer-biometric" width={120} />
      </View>
      <View accessible accessibilityRole="header">
        <Title>{t("mobile.passkeyNudge.title")}</Title>
      </View>
      <Text className="font-body text-base leading-6 text-muted">
        {t("mobile.passkeyNudge.body")}
      </Text>
      {error ? <CalmNotice kind="danger" testID="passkeyNudge.error" text={error} /> : null}
      <View className="gap-2">
        <Button
          size="lg"
          testID="passkeyNudge.add"
          accessibilityLabel={t("mobile.passkeyNudge.add")}
          isDisabled={busy}
          onPress={() => void add()}
        >
          {busy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{t("mobile.passkeyNudge.add")}</Button.Label>
        </Button>
        <Button
          size="lg"
          variant="ghost"
          testID="passkeyNudge.later"
          accessibilityLabel={t("mobile.passkeyNudge.later")}
          isDisabled={busy}
          onPress={() => router.back()}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.passkeyNudge.later")}
          </Button.Label>
        </Button>
        <Button
          size="lg"
          variant="ghost"
          testID="passkeyNudge.never"
          accessibilityLabel={t("mobile.passkeyNudge.never")}
          isDisabled={busy}
          onPress={() => {
            if (me) void dismissPasskeyNudge(me.user.id);
            router.back();
          }}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.passkeyNudge.never")}
          </Button.Label>
        </Button>
      </View>
    </ScrollView>
  );
}
