import { useMySecurity } from "@academorix/api/react";
import { BACKUP_CODE_COUNT, backupCodesView, isIdentityError } from "@academorix/identity";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { FileText } from "lucide-react-native";
import { useState } from "react";
import { AccessibilityInfo, Alert, Text } from "react-native";

import { toastSuccess } from "@/src/components/commerce/feedback";
import { BackupCodes } from "@/src/components/security/backup-codes";
import { RequirementNotice } from "@/src/components/security/requirement-notice";
import { SecurityRow } from "@/src/components/security/security-row";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { Screen } from "@/src/components/ui/screen";
import { takeHeldBackupCodes } from "@/src/functions/backup-codes-hold.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { identity } from "@/src/functions/identity.function";
import { useFactorsChanged } from "@/src/functions/security.function";
import { useToast } from "@/src/functions/toast.function";

/*
 * Backup codes (ACA-2764; boards MobileArrivalSecurity 5 and Account's "Backup codes" row): every
 * account with a passkey or an authenticator app has ten single-use codes. This screen shows how
 * many are left (the server's count), nudges at two or fewer, and makes a new set: a native confirm
 * first (the old set stops working), then the codes, shown once behind "I saved these codes". A
 * passkey just added hands its codes here in memory (functions/backup-codes-hold.function.ts) and they are shown
 * the same way. New codes need a second step proved in the last few minutes (the server's rule):
 * when the session has none the screen says to sign in again with a passkey or the app.
 */
export default function BackupCodesScreen() {
  const { t } = useI18n();
  const { toast } = useToast();
  const status = useMySecurity();
  const changed = useFactorsChanged();
  // Codes a passkey just brought with it are taken once, on the first render.
  const [codes, setCodes] = useState<readonly string[]>(() => takeHeldBackupCodes());
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const view = backupCodesView({
    passkeys: status.data?.passkeys ?? 0,
    totp: status.data?.totp === true,
    backupCodesRemaining: status.data?.backupCodesRemaining,
  });

  async function makeNew() {
    setBusy(true);
    setRefusal(null);
    try {
      const made = await identity.regenerateBackupCodes({});
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toastSuccess(toast, t("auth.security.newCodesMade"));
      AccessibilityInfo.announceForAccessibility(t("auth.security.newCodesMade"));
      setCodes(made);
      await changed();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setRefusal(
        isIdentityError(e, "second_factor_required")
          ? t("mobile.security.backupCodes.signInAgain")
          : t("auth.security.error"),
      );
    } finally {
      setBusy(false);
    }
  }

  function confirmNew() {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("auth.security.makeNewCodesTitle"), t("auth.security.makeNewCodesBody"), [
      { text: t("auth.security.cancel"), style: "cancel" },
      { text: t("auth.security.makeNewCodes"), onPress: () => void makeNew() },
    ]);
  }

  if (codes.length > 0)
    return (
      <Screen contentClassName="gap-6">
        <BackupCodes
          codes={codes}
          tickLabel={t("auth.security.newCodesMade")}
          onSaved={() => setCodes([])}
        />
      </Screen>
    );

  const subtitle = !view.hasFactor
    ? t("auth.security.backupNoFactor")
    : view.left === null
      ? t("auth.security.backupCodesBody")
      : t("auth.security.backupOfLeft", { left: view.left, total: BACKUP_CODE_COUNT });

  return (
    <Screen contentClassName="gap-6" onRefresh={() => changed()}>
      <Text className="px-1 font-body text-base leading-6 text-muted">
        {t("auth.security.backupCodesBody")}
      </Text>
      <RequirementNotice />
      <SecurityRow
        testID="backupCodes.status"
        icon={FileText}
        title={t("auth.security.backupCodes")}
        subtitle={subtitle}
        trailing={
          view.low ? (
            <Pill
              label={t("auth.security.backupLowChip", { count: view.left ?? 0 })}
              tone="warning"
            />
          ) : undefined
        }
      />
      {view.low ? (
        <Notice tone="warning" role="alert" liveRegion="polite" testID="backupCodes.low">
          {t("auth.security.backupLowNudge", { count: view.left ?? 0 })}
        </Notice>
      ) : null}
      {refusal ? (
        <Notice tone="danger" role="alert" liveRegion="polite" testID="backupCodes.refused">
          {refusal}
        </Notice>
      ) : null}
      {view.hasFactor ? (
        <Button
          size="lg"
          variant={view.low ? "primary" : "secondary"}
          testID="backupCodes.makeNew"
          accessibilityLabel={t("auth.security.makeNewCodes")}
          isDisabled={busy}
          onPress={confirmNew}
        >
          {busy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {t("auth.security.makeNewCodes")}
          </Button.Label>
        </Button>
      ) : null}
    </Screen>
  );
}
