import { useMySecurity } from "@academorix/api/react";
import { Redirect, router, useFocusEffect } from "expo-router";
import { Button } from "heroui-native";
import { KeyRound, ShieldCheck, Smartphone } from "lucide-react-native";
import { useCallback } from "react";
import { Text, View } from "react-native";

import { AuthFrame } from "@/components/auth/auth-frame";
import { RequirementNotice } from "@/components/security/requirement-notice";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { useT } from "@/lib/i18n";
import { passkeysSupported } from "@/lib/passkey";
import { useSession } from "@/lib/session";

/**
 * Enrolment required (spec 044, 7.4): the active academy's Security Policy covers one of the
 * member's roles there and the grace period is over (`GET /identity/me/security` →
 * `enrolmentDue`). The app opens only after a passkey or two-step verification is added — the
 * server decides; this screen only routes. The factors offered are the policy's `accepted` ones;
 * a passkey needs a device that can hold one. Until then the server answers every academy request
 * as for a member without access (BL 3.1); sign-out and switching academy stay available.
 */
export default function SecurityRequired() {
  const t = useT();
  const { signOut, me } = useSession();
  const security = useMySecurity();
  const s = security.data;
  const { refetch } = security;

  // Back from an enrolment screen: read the status again.
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  if (security.isLoading)
    return (
      <AuthFrame>
        <View className="items-center pt-24">
          <ButtonSpinner />
        </View>
      </AuthFrame>
    );
  const enrolled = !!s && (s.passkeys > 0 || s.totp);
  if (!s || !s.enrolmentDue || enrolled) return <Redirect href="/" />;

  const passkey = s.accepted.includes("passkey") && passkeysSupported();
  const totp = s.accepted.includes("totp");

  return (
    <AuthFrame gap="gap-6">
      <View className="gap-4 pt-6" testID="security.required">
        <View className="size-14 items-center justify-center rounded-full bg-warning-soft">
          <Icon as={ShieldCheck} size={26} color="warning-soft-foreground" />
        </View>
        <Text
          accessibilityRole="header"
          className="font-display text-3xl uppercase text-foreground"
        >
          {t("mobile.security.required.title")}
        </Text>
        <Text className="font-body text-base leading-6 text-muted">
          {t("mobile.security.required.body")}
        </Text>
        <RequirementNotice />
      </View>
      <View className="gap-3">
        {passkey ? (
          <Button
            size="lg"
            testID="security.required.passkey"
            onPress={() => router.push("/security/passkeys")}
          >
            <Icon as={KeyRound} size={18} color="accent-foreground" />
            <Button.Label className="font-body-semibold">
              {t("mobile.security.required.passkey")}
            </Button.Label>
          </Button>
        ) : null}
        {totp ? (
          <Button
            size="lg"
            variant={passkey ? "secondary" : "primary"}
            testID="security.required.totp"
            onPress={() => router.push("/security/two-factor")}
          >
            <Icon as={Smartphone} size={18} />
            <Button.Label className="font-body-semibold">
              {t("mobile.security.required.totp")}
            </Button.Label>
          </Button>
        ) : null}
        {(me?.memberships.length ?? 0) >= 2 ? (
          <Button
            size="lg"
            variant="ghost"
            testID="security.required.switchAcademy"
            onPress={() => router.push("/switch-academy")}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.security.required.switchAcademy")}
            </Button.Label>
          </Button>
        ) : null}
        <Button
          size="lg"
          variant="ghost"
          testID="security.required.signOut"
          onPress={() => void signOut()}
        >
          <Button.Label className="font-body-semibold">{t("mobile.me.signOut")}</Button.Label>
        </Button>
      </View>
    </AuthFrame>
  );
}
