import { useMySecurity } from "@academorix/api/react";
import { Redirect, router, useFocusEffect } from "expo-router";
import { Button } from "heroui-native";
import { FileText, KeyRound, Smartphone } from "lucide-react-native";
import { useCallback } from "react";
import { Text, View } from "react-native";

import { Illustration } from "@/src/components/brand/illustration";
import { AuthFrame } from "@/src/components/auth/auth-frame";
import { RequirementNotice } from "@/src/components/security/requirement-notice";
import { Icon } from "@/src/components/ui/icon";
import { QueryPending } from "@/src/components/ui/screen";
import { Title } from "@/src/components/ui/typography";
import { useT } from "@/src/components/i18n/i18n";
import { passkeysSupported } from "@/src/functions/passkey.function";
import { useSession } from "@/src/components/session/session";

/**
 * Enrolment required (spec 044, 7.4): the active academy's Security Policy covers one of the
 * member's roles there and the grace period is over (`GET /identity/me/security` →
 * `enrolmentDue`). The app opens only after a passkey or two-step verification is added — the
 * server decides; this screen only routes. The factors offered are the policy's `accepted` ones;
 * a passkey needs a device that can hold one. Until then the server answers every academy request
 * as for a member without access (BL 3.1); sign-out and switching academy stay available.
 * ACA-2764: backup codes are part of the requirement; a member with a factor but none left is
 * sent to make new ones (`backupCodesNeeded`).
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
      <AuthFrame calm>
        <QueryPending query={security} rows={2} />
      </AuthFrame>
    );
  const enrolled = !!s && (s.passkeys > 0 || s.totp);
  if (!s || !s.enrolmentDue || (enrolled && !s.backupCodesNeeded)) return <Redirect href="/" />;
  const codesOnly = enrolled && s.backupCodesNeeded;

  const passkey = s.accepted.includes("passkey") && passkeysSupported();
  const totp = s.accepted.includes("totp");

  return (
    <AuthFrame gap="gap-6" calm>
      <View className="gap-4 pt-6" testID="security.required">
        <View className="items-center">
          <Illustration name="primer-biometric" width={120} />
        </View>
        <Title>{t("mobile.security.required.title")}</Title>
        <Text className="font-body text-base leading-6 text-muted">
          {t(codesOnly ? "mobile.security.required.codesBody" : "mobile.security.required.body")}
        </Text>
        <RequirementNotice />
      </View>
      <View className="gap-3">
        {codesOnly ? (
          <Button
            size="lg"
            testID="security.required.codes"
            accessibilityLabel={t("auth.security.makeNewCodes")}
            onPress={() => router.push("/security/backup-codes")}
          >
            <Icon as={FileText} size={18} color="accent-foreground" />
            <Button.Label className="font-body-semibold">
              {t("auth.security.makeNewCodes")}
            </Button.Label>
          </Button>
        ) : null}
        {passkey && !codesOnly ? (
          <Button
            size="lg"
            testID="security.required.passkey"
            accessibilityLabel={t("mobile.security.required.passkey")}
            onPress={() => router.push("/security/passkeys")}
          >
            <Icon as={KeyRound} size={18} color="accent-foreground" />
            <Button.Label className="font-body-semibold">
              {t("mobile.security.required.passkey")}
            </Button.Label>
          </Button>
        ) : null}
        {totp && !codesOnly ? (
          <Button
            size="lg"
            variant={passkey ? "secondary" : "primary"}
            testID="security.required.totp"
            accessibilityLabel={t("mobile.security.required.totp")}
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
            accessibilityLabel={t("mobile.security.required.switchAcademy")}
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
          accessibilityLabel={t("mobile.me.signOut")}
          onPress={() => void signOut()}
        >
          <Button.Label className="font-body-semibold">{t("mobile.me.signOut")}</Button.Label>
        </Button>
      </View>
    </AuthFrame>
  );
}
