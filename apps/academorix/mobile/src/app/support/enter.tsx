import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Spinner } from "heroui-native";
import { CircleAlert } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { useT } from "@/src/components/i18n/i18n";
import { SupportEnterError, useSession } from "@/src/components/session/session";
import {
  clearSupportToken,
  peekSupportToken,
  supportTokenFrom,
} from "@/src/functions/support-session.function";

/**
 * `academorix://support/enter#token=…` — the operator-signed deep link from the Operator Console
 * (spec 046, criterion 3.8), the only way a support session reaches the app. The token is pinned
 * in memory on the API client by the session (never stored, never logged), the server must report
 * an Acting-For Marker, and the app then opens at its root with the Impersonation Banner showing
 * from the first screen. ACA-2989: the token rides in the link's fragment; `+native-intent.tsx` holds it
 * in memory and this screen reads it and clears it, so no path or query ever carries it. The older
 * `?token=` form is still read for operator builds from before the move. This route is replaced
 * straight away, so nothing stays in the history.
 */
export default function SupportEnter() {
  const t = useT();
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const { enterSupportSession } = useSession();
  // Read once: the param is cleared straight after, so later renders never see the token.
  const [token] = useState(() => peekSupportToken() ?? supportTokenFrom(params.token));
  const [failure, setFailure] = useState<SupportEnterError["reason"] | null>(
    token ? null : "invalid",
  );
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Take the token out of the route's params as soon as it has been read.
    router.setParams({ token: undefined });
    clearSupportToken();
    if (!token) return;
    void enterSupportSession(token).then(
      () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.replace("/");
      },
      (e: unknown) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setFailure(e instanceof SupportEnterError ? e.reason : "invalid");
      },
    );
  }, [token, enterSupportSession]);

  if (!failure)
    return (
      <View
        className="flex-1 items-center justify-center gap-4 bg-background px-8"
        accessible
        accessibilityLabel={t("support.mobile.enter.opening")}
      >
        <Spinner />
        <Text className="text-center font-body text-base text-muted">
          {t("support.mobile.enter.opening")}
        </Text>
      </View>
    );

  const message =
    failure === "console_only"
      ? t("support.mobile.enter.consoleOnly")
      : t("support.mobile.enter.invalid");
  return (
    <View className="flex-1 items-center justify-center gap-5 bg-background px-8">
      <View accessible accessibilityRole="alert" className="items-center gap-3">
        <Icon as={CircleAlert} size={32} color="danger" />
        <Text className="text-center font-body-semibold text-base text-foreground">{message}</Text>
      </View>
      <Button
        variant="secondary"
        onPress={() => router.replace("/")}
        accessibilityLabel={t("support.mobile.done")}
      >
        <Button.Label className="font-body-semibold">{t("support.mobile.done")}</Button.Label>
      </Button>
    </View>
  );
}
