import * as Haptics from "@/lib/haptics";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { MailX } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import { AuthFrame } from "@/components/auth/auth-frame";
import { TwoFactorStep } from "@/components/auth/two-factor-step";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { authErrorKey } from "@/lib/auth-errors";
import { identity } from "@/lib/identity";
import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";

/**
 * The emailed sign-in link, opened on this phone (`lib/magic-link.ts`). The token is single-use
 * and lives 15 minutes; it is spent exactly once here (a ref guards a re-render) and never logged.
 * Signed in: the stack swaps to the app. Two-step on: the code step. Used or expired: say so and
 * offer the sign-in screen. Already signed in (an old link): straight home, the token untouched.
 */
export default function MagicLink() {
  const t = useT();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { status, signInWith } = useSession();
  const spent = useRef(false);
  const [state, setState] = useState<"working" | "two_factor" | { error: string }>("working");

  useEffect(() => {
    if (status !== "signedOut" || spent.current || !token) return;
    spent.current = true;
    void signInWith("magic_link", () => identity.verifyMagicLink({ token }))
      .then((r) => {
        if (r === "two_factor") setState("two_factor");
        else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      })
      .catch((e: unknown) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        const key = authErrorKey(e, "magic_link");
        setState({
          error: t(
            key === "mobile.auth.error.credentials"
              ? "mobile.auth.error.linkExpired"
              : (key ?? "mobile.auth.error.linkExpired"),
          ),
        });
      });
  }, [status, token, signInWith, t]);

  if (status === "signedIn") return <Redirect href="/" />;
  const shown = token ? state : { error: t("mobile.auth.error.linkExpired") };
  if (state === "two_factor") return <TwoFactorStep onBack={() => router.replace("/sign-in")} />;

  return (
    <AuthFrame>
      {shown === "working" ? (
        <View
          className="items-center gap-4 pt-24"
          testID="magicLink.working"
          accessibilityLiveRegion="polite"
        >
          <ButtonSpinner />
          <Text className="font-body text-base text-muted">{t("mobile.auth.magic.working")}</Text>
        </View>
      ) : (
        <View className="gap-4 pt-10" testID="magicLink.error">
          <View className="size-14 items-center justify-center rounded-full bg-danger-soft">
            <Icon as={MailX} size={26} color="danger-soft-foreground" />
          </View>
          <Text
            accessibilityRole="header"
            className="font-display text-3xl uppercase text-foreground"
          >
            {t("mobile.auth.magic.failedTitle")}
          </Text>
          <Text className="font-body text-base leading-6 text-muted">
            {shown === "two_factor" ? "" : shown.error}
          </Text>
          <Button size="lg" testID="magicLink.back" onPress={() => router.replace("/sign-in")}>
            <Button.Label className="font-body-semibold">
              {t("mobile.auth.magic.back")}
            </Button.Label>
          </Button>
        </View>
      )}
    </AuthFrame>
  );
}
