import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { KeyRound } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { toastSuccess } from "@/components/commerce/feedback";
import { dismissPasskeyNudge } from "@/components/auth/passkey-nudge";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Title } from "@/components/ui/typography";
import { authErrorKey } from "@/lib/auth-errors";
import { useI18n } from "@/lib/i18n";
import { identity } from "@/lib/identity";
import { verticalScrollProps } from "@/lib/scroll";
import { useFactorsChanged } from "@/lib/security";
import { useSession } from "@/lib/session";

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
      await identity.registerPasskey();
      await changed();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toastSuccess(toast, t("auth.security.passkeyAdded"));
      if (me) await dismissPasskeyNudge(me.user.id);
      router.back();
    } catch (e) {
      const key = authErrorKey(e, "passkey");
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
      <View className="size-14 items-center justify-center rounded-full bg-accent-soft">
        <Icon as={KeyRound} size={26} />
      </View>
      <View accessible accessibilityRole="header">
        <Title>{t("mobile.passkeyNudge.title")}</Title>
      </View>
      <Text className="font-body text-base leading-6 text-muted">
        {t("mobile.passkeyNudge.body")}
      </Text>
      {error ? (
        <Text className="font-body text-sm text-danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <View className="gap-2">
        <Button size="lg" testID="passkeyNudge.add" isDisabled={busy} onPress={() => void add()}>
          {busy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">{t("mobile.passkeyNudge.add")}</Button.Label>
        </Button>
        <Button
          size="lg"
          variant="ghost"
          testID="passkeyNudge.later"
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
