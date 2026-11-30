import {
  isIdentityError,
  isPasskeyCeremonyFailure,
  passkeyFailure,
  type PasskeySummary,
} from "@academorix/identity";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Fingerprint, Trash2 } from "lucide-react-native";
import { useRef, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { CalmNotice } from "@/components/security/calm-notice";
import { RequirementNotice } from "@/components/security/requirement-notice";
import { SecurityRow } from "@/components/security/security-row";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { passkeyCancelled } from "@/lib/auth-errors";
import { holdBackupCodes } from "@/lib/backup-codes-hold";
import { identity } from "@/lib/identity";
import { passkeysSupported } from "@/lib/passkey";
import { reportPasskeyFailure } from "@/lib/passkey-report";
import { useFactorsChanged, usePasskeys } from "@/lib/security";
import { FormField } from "@/components/ui/form-field";

/*
 * Settings → Passkeys (spec 044, 6.1; L.37): the account's passkeys (every device, not only this
 * one), add one with the platform passkey sheet (Face ID / Touch ID / fingerprint / device PIN),
 * remove one. A build without the native module, or a device that can't hold passkeys, says so
 * instead of offering the button.
 */
export default function PasskeysScreen() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const list = usePasskeys();
  const changed = useFactorsChanged();
  const supported = passkeysSupported();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const adding = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  async function add() {
    // The keyboard's "done" and the button can both fire: one registration at a time.
    if (adding.current) return;
    adding.current = true;
    setBusy(true);
    setError(null);
    try {
      const added = await identity.registerPasskey(name.trim() ? { name: name.trim() } : undefined);
      setName("");
      toastSuccess(toast, t("auth.security.passkeyAdded"));
      await changed();
      // ACA-2764: codes issued with it (the account had none left) are shown once, next.
      if (added.backupCodes.length > 0) {
        holdBackupCodes(added.backupCodes);
        router.push("/security/backup-codes");
      }
    } catch (e) {
      // Every ceremony failure is reported value-free (ACA-2765), a closed sheet too.
      if (isPasskeyCeremonyFailure(e)) reportPasskeyFailure(e, "register");
      // A closed, cancelled or timed-out sheet is not an error: nothing is said (ui.md 5g.8).
      if (passkeyCancelled(e)) return;
      // A real failure: one plain sentence from the shared map, no error name.
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(
        isIdentityError(e, "method_unavailable")
          ? t("mobile.security.passkeyNotConfigured")
          : isPasskeyCeremonyFailure(e)
            ? t(
                passkeyFailure(e, { ceremony: "register", otherWay: false, surface: "app" })
                  .copyKey,
              )
            : t("auth.security.error"),
      );
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }

  function remove(p: PasskeySummary, label: string) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("auth.security.removeNamed", { name: label }), t("mobile.security.removeBody"), [
      { text: t("auth.security.cancel"), style: "cancel" },
      {
        text: t("auth.security.remove"),
        style: "destructive",
        onPress: () => {
          setRemoving(p.id);
          void identity
            .removePasskey(p.id)
            .then(async () => {
              toastSuccess(toast, t("auth.security.passkeyRemoved"));
              await changed();
            })
            .catch((e: unknown) =>
              toastFailure(toast, t("auth.security.error"), e, {
                fallback: t("mobile.feedback.wentWrong"),
              }),
            )
            .finally(() => setRemoving(null));
        },
      },
    ]);
  }

  const date = (iso: string) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso)) : "";

  return (
    <Screen contentClassName="gap-6" onRefresh={() => Promise.all([list.refetch(), changed()])}>
      <Text className="px-1 font-body text-base leading-6 text-muted">
        {t("auth.security.passkeysBody")}
      </Text>
      <RequirementNotice />

      <View className="gap-3">
        <Eyebrow className="px-1">{t("auth.security.passkeys")}</Eyebrow>
        <QueryState query={list}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty
                compact
                calm
                illustration="security"
                testID="passkeys.empty"
                title={t("auth.security.noPasskeys")}
              />
            ) : (
              <View className="gap-3" testID="passkeys.list">
                {rows.map((p) => {
                  const label = p.name ?? t("auth.security.passkeyUnnamed");
                  return (
                    <SecurityRow
                      key={p.id}
                      testID={`passkeys.row.${p.id}`}
                      icon={Fingerprint}
                      title={label}
                      subtitle={t("auth.security.addedOn", { date: date(p.createdAt) })}
                      trailing={
                        <Pressable
                          testID={`passkeys.remove.${p.id}`}
                          accessibilityRole="button"
                          accessibilityLabel={t("auth.security.removeNamed", { name: label })}
                          accessibilityState={{ busy: removing === p.id }}
                          disabled={removing === p.id}
                          hitSlop={8}
                          className="min-h-11 min-w-11 items-center justify-center"
                          onPress={() => remove(p, label)}
                        >
                          <Icon as={Trash2} size={20} color="danger" />
                        </Pressable>
                      }
                    />
                  );
                })}
              </View>
            )
          }
        </QueryState>
      </View>

      {supported ? (
        <View className="gap-3">
          <Eyebrow className="px-1">{t("auth.security.addPasskey")}</Eyebrow>
          <FormField
            label={t("auth.security.passkeyName")}
            labelClassName="font-body-semibold"
            error={error}
            testID="passkeys.name"
            accessibilityLabel={t("auth.security.passkeyName")}
            value={name}
            placeholder={t("mobile.security.passkeyNameHint")}
            onChangeText={(v) => {
              setName(v);
              setError(null);
            }}
            inputClassName="font-body"
            inputProps={{
              maxLength: 60,
              returnKeyType: "done",
              onSubmitEditing: () => void add(),
            }}
          />
          <Button
            size="lg"
            testID="passkeys.add"
            accessibilityLabel={t("auth.security.addPasskey")}
            isDisabled={busy}
            onPress={() => void add()}
          >
            {busy ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("auth.security.addPasskey")}
            </Button.Label>
          </Button>
        </View>
      ) : (
        <CalmNotice testID="passkeys.unavailable" text={t("mobile.security.passkeysUnavailable")} />
      )}
    </Screen>
  );
}
