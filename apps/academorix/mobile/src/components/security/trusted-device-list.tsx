import { isApiError, type TrustedDevice } from "@academorix/api";
import {
  useFlag,
  useForgetMyTrustedDevice,
  useForgetMyTrustedDevices,
  useMyTrustedDevices,
} from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { BusyButton } from "@/src/components/ui/busy-button";
import { Monitor, Smartphone, Trash2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { SecurityRow } from "@/src/components/security/security-row";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { QueryState } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { identity } from "@/src/functions/identity.function";
import { useToast } from "@/src/functions/toast.function";

import {
  trustedDeviceKind,
  trustedDeviceMeta,
  trustedDevicesEmptyKey,
  trustedDevicesInOrder,
} from "./trusted-device-model";

/*
 * Trusted devices (ACA-2770; board MobileArrivalSecurity, the signed-in devices' rows): the devices
 * that skip the sign-in's second step until their date, with "Forget" for one and "Forget all
 * devices". The list holds coarse labels and dates only. This phone shows its own token (from
 * SecureStore, only to identity) so its row is marked; forgetting this phone, or all, also clears
 * the stored token. Both ask first in the native alert and report in a toast; nothing is optimistic.
 * Shown while identity.trustedDevices is on or a device is listed (a listed device stays forgettable).
 */
export function TrustedDevices() {
  // This phone's token, read once: the list is asked for only after it is known.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void identity
      .trustedDeviceToken()
      .catch(() => null)
      .then((v) => {
        if (live) setToken(v);
      });
    return () => {
      live = false;
    };
  }, []);
  if (token === undefined) return null;
  return <TrustedDeviceSection token={token} />;
}

function TrustedDeviceSection({ token }: { token: string | null }) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const on = useFlag("identity.trustedDevices") === true;
  const list = useMyTrustedDevices(token ? { deviceToken: token } : undefined);
  const forgetOne = useForgetMyTrustedDevice();
  const forgetAll = useForgetMyTrustedDevices();
  const [pending, setPending] = useState<string | null>(null);
  const devices = list.data?.devices ?? [];
  // In a support session the list is the member's own and is refused: the section is not shown.
  if (isApiError(list.error, "permission_denied")) return null;
  if (!on && devices.length === 0) return null;

  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));

  const failed = (e: unknown) =>
    toastFailure(toast, t("auth.security.error"), e, { fallback: t("mobile.feedback.wentWrong") });

  function nameOf(d: TrustedDevice): string {
    return d.os ? t("auth.security.deviceName", { browser: d.browser, os: d.os }) : d.browser;
  }

  function forget(d: TrustedDevice) {
    const name = nameOf(d);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      t("mobile.security.trusted.forgetNamed", { name }),
      t("mobile.security.trusted.forgetBody"),
      [
        { text: t("auth.security.cancel"), style: "cancel" },
        {
          text: t("auth.security.trusted.forget"),
          style: "destructive",
          onPress: () => {
            setPending(d.id);
            void forgetOne
              .mutateAsync({ id: d.id })
              .then(async () => {
                if (d.current) await identity.forgetTrustedDeviceToken();
                toastSuccess(toast, t("auth.security.trusted.forgotten"));
              })
              .catch(failed)
              .finally(() => setPending(null));
          },
        },
      ],
    );
  }

  function forgetEvery() {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("auth.security.trusted.forgetAll"), t("mobile.security.trusted.forgetAllBody"), [
      { text: t("auth.security.cancel"), style: "cancel" },
      {
        text: t("auth.security.trusted.forget"),
        style: "destructive",
        onPress: () => {
          setPending("all");
          void forgetAll
            .mutateAsync({})
            .then(async () => {
              await identity.forgetTrustedDeviceToken();
              toastSuccess(toast, t("auth.security.trusted.allForgotten"));
            })
            .catch(failed)
            .finally(() => setPending(null));
        },
      },
    ]);
  }

  return (
    <View className="gap-3" testID="security.trusted">
      <Eyebrow className="px-1">{t("auth.security.trusted.title")}</Eyebrow>
      <Text className="px-1 font-body text-sm text-muted">{t("auth.security.trusted.body")}</Text>
      <QueryState query={list}>
        {(answer) =>
          answer.devices.length === 0 ? (
            <Text className="px-1 font-body text-sm text-muted">
              {t(trustedDevicesEmptyKey(answer.offerDays))}
            </Text>
          ) : (
            <View className="gap-3">
              {trustedDevicesInOrder(answer.devices).map((d, i) => {
                const name = nameOf(d);
                const meta = trustedDeviceMeta(d);
                return (
                  <SecurityRow
                    key={d.id}
                    testID={d.current ? "security.trusted.current" : `security.trusted.${i}`}
                    icon={trustedDeviceKind(d) === "mobile" ? Smartphone : Monitor}
                    title={name}
                    subtitle={[
                      t("auth.security.trusted.added", { date: date(meta.added) }),
                      meta.lastUsed
                        ? t("auth.security.trusted.lastUsed", { date: date(meta.lastUsed) })
                        : t("auth.security.trusted.notUsed"),
                      t("auth.security.trusted.until", { date: date(meta.until) }),
                    ].join(" · ")}
                    trailing={
                      <View className="flex-row items-center gap-2">
                        {d.current ? (
                          <Pill label={t("mobile.security.devices.thisDevice")} tone="accent" />
                        ) : null}
                        <Pressable
                          testID={`security.trusted.forget.${i}`}
                          accessibilityRole="button"
                          accessibilityLabel={t("mobile.security.trusted.forgetNamed", { name })}
                          accessibilityState={{
                            busy: pending === d.id,
                            disabled: pending !== null,
                          }}
                          disabled={pending !== null}
                          hitSlop={8}
                          className="min-h-11 min-w-11 items-center justify-center"
                          onPress={() => forget(d)}
                        >
                          <Icon as={Trash2} size={20} color="danger" />
                        </Pressable>
                      </View>
                    }
                  />
                );
              })}
              <BusyButton
                busy={pending === "all"}
                size="lg"
                variant="secondary"
                testID="security.trusted.forgetAll"
                accessibilityLabel={t("auth.security.trusted.forgetAll")}
                isDisabled={pending !== null}
                onPress={forgetEvery}
              >
                <Button.Label className="font-body-semibold">
                  {t("auth.security.trusted.forgetAll")}
                </Button.Label>
              </BusyButton>
            </View>
          )
        }
      </QueryState>
    </View>
  );
}
