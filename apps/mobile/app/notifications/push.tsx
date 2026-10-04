import { isApiError } from "@academorix/api";
import { useRegisterPushDevice } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { Button, useToast } from "heroui-native";
import {
  BellRing,
  CalendarClock,
  CreditCard,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Title } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { dismissPrimer, push } from "@/lib/push";
import { verticalScrollProps } from "@/lib/scroll";

const REASONS: {
  icon: LucideIcon;
  titleKey: AcademorixMessageKey;
  bodyKey: AcademorixMessageKey;
}[] = [
  {
    icon: CalendarClock,
    titleKey: "mobile.notifications.push.reasonScheduleTitle",
    bodyKey: "mobile.notifications.push.reasonScheduleBody",
  },
  {
    icon: ShieldCheck,
    titleKey: "mobile.notifications.push.reasonSafetyTitle",
    bodyKey: "mobile.notifications.push.reasonSafetyBody",
  },
  {
    icon: CreditCard,
    titleKey: "mobile.notifications.push.reasonPaymentsTitle",
    bodyKey: "mobile.notifications.push.reasonPaymentsBody",
  },
];

/**
 * The push permission primer (formSheet): explains the value first, then — only on "Turn on" —
 * triggers the OS prompt through the push adapter and registers the device. Quiet hours and
 * per-category choices still apply after this.
 */
export default function PushPrimer() {
  const { t } = useI18n();
  const register = useRegisterPushDevice();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const turnOn = async () => {
    setBusy(true);
    try {
      const permission = await push.requestPermission();
      if (permission === "granted") {
        const token = await push.getToken();
        if (token) await register.mutateAsync({ platform: push.platform, token });
        // No push server yet (no APNs key): a local notification confirms the permission works.
        void push.sendTestNotification({ delaySeconds: 2 });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({ variant: "success", label: t("mobile.notifications.push.enabled") });
        router.back();
      } else if (permission === "denied") {
        toast.show({ label: t("mobile.notifications.push.denied") });
        router.back();
      } else {
        toast.show({
          label: t("mobile.notifications.push.unavailable"),
        });
        router.back();
      }
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: isApiError(e) ? e.message : t("mobile.notifications.push.failed"),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <View className="items-center gap-3">
        <View className="size-16 items-center justify-center rounded-full bg-accent-soft">
          <Icon as={BellRing} size={30} />
        </View>
        <Title className="text-center">{t("mobile.notifications.push.title")}</Title>
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.notifications.push.intro")}
        </Text>
      </View>

      <View className="gap-4">
        {REASONS.map((r) => (
          <View
            key={r.titleKey}
            className="flex-row gap-3"
            accessible
            accessibilityLabel={t("mobile.notifications.push.reasonA11y", {
              title: t(r.titleKey),
              body: t(r.bodyKey),
            })}
          >
            <Icon as={r.icon} size={22} color="muted" />
            <View className="flex-1">
              <Text className="font-body-semibold text-base text-foreground">{t(r.titleKey)}</Text>
              <Text className="font-body text-sm text-muted">{t(r.bodyKey)}</Text>
            </View>
          </View>
        ))}
      </View>

      <View className="gap-2">
        <Button
          size="lg"
          isDisabled={busy}
          onPress={() => void turnOn()}
          accessibilityLabel={t("mobile.notifications.push.turnOn")}
        >
          {busy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {t("mobile.notifications.push.turnOn")}
          </Button.Label>
        </Button>
        <Button
          size="lg"
          variant="ghost"
          onPress={() => {
            void dismissPrimer();
            router.back();
          }}
          accessibilityLabel={t("mobile.notifications.push.notNow")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.notifications.push.notNow")}
          </Button.Label>
        </Button>
      </View>
    </ScrollView>
  );
}
