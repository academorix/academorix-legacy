import { useMySecurity } from "@academorix/api/react";
import { BACKUP_CODE_COUNT, backupCodesView } from "@academorix/identity";
import { router } from "expo-router";
import { FileText, Fingerprint, ShieldCheck, Smartphone } from "lucide-react-native";
import { Text, View } from "react-native";

import { DeviceList } from "@/src/components/security/device-list";
import { RequirementNotice } from "@/src/components/security/requirement-notice";
import { SecurityRow } from "@/src/components/security/security-row";
import { TrustedDevices } from "@/src/components/security/trusted-device-list";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { useFactorsChanged, useSessions } from "@/src/functions/security.function";

/*
 * Sign-in and security home (board: MobileArrivalSecurity 1): what protects the account (passkeys,
 * two-step verification, backup codes, identity checks), the devices that are signed in and the
 * devices trusted to skip the sign-in's second step (ACA-2770). The status is
 * `GET /identity/me/security`; the devices are the identity sessions; the trusted ones
 * `GET /identity/me/trusted-devices`. Calm: no poster, no motion.
 */
export default function SecurityHome() {
  const { t } = useI18n();
  const status = useMySecurity();
  const sessions = useSessions();
  const changed = useFactorsChanged();
  const s = status.data;
  // ACA-2764: every account with a passkey or an app has backup codes; a nudge at 2 or fewer.
  const codes = backupCodesView({
    passkeys: s?.passkeys ?? 0,
    totp: s?.totp === true,
    backupCodesRemaining: s?.backupCodesRemaining,
  });

  return (
    <Screen contentClassName="gap-6" onRefresh={() => Promise.all([sessions.refetch(), changed()])}>
      <Text className="px-1 font-body text-base leading-6 text-muted">
        {t("mobile.security.home.body")}
      </Text>
      <RequirementNotice />

      <View className="gap-3">
        <Eyebrow className="px-1">{t("mobile.security.home.how")}</Eyebrow>
        <SecurityRow
          testID="security.home.passkeys"
          icon={Fingerprint}
          title={t("auth.security.passkeys")}
          subtitle={s ? t("mobile.security.home.passkeysCount", { count: s.passkeys }) : undefined}
          onPress={() => router.push("/security/passkeys")}
        />
        <SecurityRow
          testID="security.home.twoFactor"
          icon={Smartphone}
          title={t("auth.security.twoFactor")}
          trailing={
            s ? (
              <Pill
                label={t(s.totp ? "auth.security.on" : "auth.security.off")}
                tone={s.totp ? "success" : "neutral"}
              />
            ) : undefined
          }
          accessibilityLabel={
            s
              ? `${t("auth.security.twoFactor")}, ${t(s.totp ? "auth.security.on" : "auth.security.off")}`
              : t("auth.security.twoFactor")
          }
          onPress={() => router.push("/security/two-factor")}
        />
        {codes.hasFactor ? (
          <SecurityRow
            testID="security.home.backupCodes"
            icon={FileText}
            title={t("auth.security.backupCodes")}
            subtitle={
              codes.left !== null
                ? t("auth.security.backupOfLeftShort", {
                    left: codes.left,
                    total: BACKUP_CODE_COUNT,
                  })
                : undefined
            }
            trailing={
              codes.low ? (
                <Pill
                  label={t("auth.security.backupLowChip", { count: codes.left ?? 0 })}
                  tone="warning"
                />
              ) : undefined
            }
            onPress={() => router.push("/security/backup-codes")}
          />
        ) : null}
        <SecurityRow
          testID="security.home.identityChecks"
          icon={ShieldCheck}
          title={t("console.verification.mine.title")}
          onPress={() => router.push("/security/identity-checks")}
        />
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">{t("auth.security.sessions")}</Eyebrow>
        <Text className="px-1 font-body text-sm text-muted">{t("auth.security.sessionsBody")}</Text>
        <QueryState query={sessions}>{(rows) => <DeviceList sessions={rows} />}</QueryState>
      </View>

      <TrustedDevices />
    </Screen>
  );
}
