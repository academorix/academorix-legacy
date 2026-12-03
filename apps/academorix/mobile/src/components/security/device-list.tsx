import type { SessionSummary } from "@academorix/identity";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { BusyButton } from "@/src/components/ui/busy-button";
import { LogOut, Smartphone } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { SecurityRow } from "@/src/components/security/security-row";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { useI18n } from "@/src/components/i18n/i18n";
import { identity } from "@/src/functions/identity.function";
import { useSessionsChanged } from "@/src/functions/security.function";
import { useToast } from "@/src/functions/toast.function";

import { coarseDeviceName } from "./device-name";

/*
 * Signed-in devices (identity sessions, high risk): each device with its coarse name and when it was
 * last active. This device is marked and cannot be signed out from here (sign out lives in Settings);
 * every other device has a sign-out control, and "Sign out everywhere else" ends all of them. Both
 * ask first, in the native alert, and both report the result in a toast. Nothing is optimistic: the
 * list is read again once the server has answered.
 */
export function DeviceList({ sessions }: { sessions: readonly SessionSummary[] }) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const changed = useSessionsChanged();
  const [removing, setRemoving] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const others = sessions.filter((s) => !s.current);

  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));

  // The identity client's own error text never reaches the screen: a fixed line stands in.
  // A refused revoke (the session already ended elsewhere) re-reads the list, so a stale row goes.
  const failed = (e: unknown) => {
    toastFailure(toast, t("auth.security.error"), e, { fallback: t("mobile.feedback.wentWrong") });
    void changed();
  };

  function signOutOne(s: SessionSummary, name: string) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      t("mobile.security.devices.signOutNamed", { name }),
      t("mobile.security.devices.signOutBody"),
      [
        { text: t("auth.security.cancel"), style: "cancel" },
        {
          text: t("auth.security.signOutDevice"),
          style: "destructive",
          onPress: () => {
            setRemoving(s.sessionId);
            void identity
              .revokeSession(s.sessionId)
              .then(async () => {
                toastSuccess(toast, t("mobile.security.devices.signedOut", { name }));
                await changed();
              })
              .catch(failed)
              .finally(() => setRemoving(null));
          },
        },
      ],
    );
  }

  function signOutOthers() {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("auth.security.signOutOthers"), t("mobile.security.devices.signOutOthersBody"), [
      { text: t("auth.security.cancel"), style: "cancel" },
      {
        text: t("auth.security.signOutDevice"),
        style: "destructive",
        onPress: () => {
          setAll(true);
          void identity
            .revokeOtherSessions()
            .then(async () => {
              toastSuccess(toast, t("auth.security.signedOutOthers"));
              await changed();
            })
            .catch(failed)
            .finally(() => setAll(false));
        },
      },
    ]);
  }

  return (
    <View className="gap-3" testID="security.devices">
      {sessions.map((s, i) => {
        const name = coarseDeviceName(s.device) ?? t("auth.security.unknownDevice");
        return (
          <SecurityRow
            key={s.sessionId}
            testID={s.current ? "security.device.current" : `security.device.${i}`}
            icon={Smartphone}
            title={name}
            subtitle={t("auth.security.lastActive", { date: date(s.lastActiveAt ?? s.createdAt) })}
            trailing={
              s.current ? (
                <Pill label={t("mobile.security.devices.thisDevice")} tone="accent" />
              ) : (
                <Pressable
                  testID={`security.device.signOut.${i}`}
                  accessibilityRole="button"
                  accessibilityLabel={t("mobile.security.devices.signOutNamed", { name })}
                  accessibilityState={{ busy: removing === s.sessionId, disabled: all }}
                  disabled={removing === s.sessionId || all}
                  hitSlop={8}
                  className="min-h-11 min-w-11 items-center justify-center"
                  onPress={() => signOutOne(s, name)}
                >
                  <Icon as={LogOut} size={20} color="danger" mirror />
                </Pressable>
              )
            }
          />
        );
      })}
      {others.length > 0 ? (
        <BusyButton
          busy={all}
          size="lg"
          variant="secondary"
          testID="security.devices.signOutOthers"
          accessibilityLabel={t("auth.security.signOutOthers")}
          isDisabled={all || removing !== null}
          onPress={signOutOthers}
        >
          <Button.Label className="font-body-semibold">
            {t("auth.security.signOutOthers")}
          </Button.Label>
        </BusyButton>
      ) : null}
    </View>
  );
}
