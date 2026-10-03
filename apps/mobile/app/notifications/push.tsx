import { isApiError } from "@academorix/api";
import { useRegisterPushDevice } from "@academorix/api/react";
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
import { dismissPrimer, push } from "@/lib/push";
import { verticalScrollProps } from "@/lib/scroll";

const REASONS: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: CalendarClock,
    title: "Schedule changes",
    body: "Moved or cancelled sessions, the moment they happen.",
  },
  { icon: ShieldCheck, title: "Safety notices", body: "Pickup confirmations and welfare updates." },
  {
    icon: CreditCard,
    title: "Payments",
    body: "Reminders before something is due — never marketing unless you opt in.",
  },
];

/**
 * The push permission primer (formSheet): explains the value first, then — only on "Turn on" —
 * triggers the OS prompt through the push adapter and registers the device. Quiet hours and
 * per-category choices still apply after this.
 */
export default function PushPrimer() {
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
        toast.show({ variant: "success", label: "Push notifications are on" });
        router.back();
      } else if (permission === "denied") {
        toast.show({ label: "You can turn them on later in your phone's Settings." });
        router.back();
      } else {
        toast.show({
          label:
            "Push arrives with the next app update. You'll still see everything in your inbox.",
        });
        router.back();
      }
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: isApiError(e) ? e.message : "Couldn't turn on push. Try again.",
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
        <Title className="text-center">Stay in the loop</Title>
        <Text className="text-center font-body text-sm text-muted">
          We only send what matters. You choose the rest, and quiet hours keep nights quiet.
        </Text>
      </View>

      <View className="gap-4">
        {REASONS.map((r) => (
          <View
            key={r.title}
            className="flex-row gap-3"
            accessible
            accessibilityLabel={`${r.title}. ${r.body}`}
          >
            <Icon as={r.icon} size={22} color="muted" />
            <View className="flex-1">
              <Text className="font-body-semibold text-base text-foreground">{r.title}</Text>
              <Text className="font-body text-sm text-muted">{r.body}</Text>
            </View>
          </View>
        ))}
      </View>

      <View className="gap-2">
        <Button
          size="lg"
          isDisabled={busy}
          onPress={() => void turnOn()}
          accessibilityLabel="Turn on notifications"
        >
          {busy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">Turn on notifications</Button.Label>
        </Button>
        <Button
          size="lg"
          variant="ghost"
          onPress={() => {
            void dismissPrimer();
            router.back();
          }}
          accessibilityLabel="Not now"
        >
          <Button.Label className="font-body-semibold">Not now</Button.Label>
        </Button>
      </View>
    </ScrollView>
  );
}
