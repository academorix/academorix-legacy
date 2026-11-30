import { useTrack } from "@academorix/analytics/native";
import { useNotificationPreferences, useRegisterPushDevice } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import * as Haptics from "@/src/functions/haptics.function";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { Button } from "heroui-native";
import {
  CalendarClock,
  Check,
  ClipboardCheck,
  CreditCard,
  Megaphone,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { Illustration } from "@/src/components/brand/illustration";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import {
  dismissPrimer,
  primerDismissedRecently,
  push,
  type PushPermission,
} from "@/src/functions/push.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useSession } from "@/src/components/session/session";

/*
 * THE push primer (spec 053 Requirement 9; TASKLIST 5.5): the one component that explains why
 * the app wants to notify before the phone asks, and the only place that calls the system
 * permission prompt (the push adapter's requestPermission; `push-primer.test.ts` fails if any
 * other module does). Used by the onboarding notifications step (inline), the /notifications/push
 * sheet (inbox banner, settings) and the offer after a first tab story.
 *
 * After iOS has answered "denied" the system prompt never shows again, so "Turn on" becomes
 * "Open Settings".
 */

export type PrimerTrigger = "onboarding" | "inbox" | "story" | "settings";

type Reason = { icon: LucideIcon; title: AcademorixMessageKey; body: AcademorixMessageKey };
const R = {
  schedule: {
    icon: CalendarClock,
    title: "mobile.notifications.push.reasonScheduleTitle",
    body: "mobile.notifications.push.reasonScheduleBody",
  },
  safety: {
    icon: ShieldCheck,
    title: "mobile.notifications.push.reasonSafetyTitle",
    body: "mobile.notifications.push.reasonSafetyBody",
  },
  payments: {
    icon: CreditCard,
    title: "mobile.notifications.push.reasonPaymentsTitle",
    body: "mobile.notifications.push.reasonPaymentsBody",
  },
  register: {
    icon: ClipboardCheck,
    title: "mobile.notifications.push.reasonRegisterTitle",
    body: "mobile.notifications.push.reasonRegisterBody",
  },
  teamNews: {
    icon: Megaphone,
    title: "mobile.notifications.push.reasonTeamNewsTitle",
    body: "mobile.notifications.push.reasonTeamNewsBody",
  },
} satisfies Record<string, Reason>;

const REASONS_BY_PERSONA = {
  coach: [R.schedule, R.register],
  family: [R.schedule, R.safety, R.payments],
  athlete: [R.schedule, R.teamNews],
  staff: [R.schedule, R.safety, R.payments],
} as const;

/**
 * Offers the primer sheet when it makes sense: the OS has not been asked, "Not now" was not
 * pressed in the last 14 days and no push device is registered. Resolves without doing
 * anything otherwise.
 */
export function usePrimerOffer() {
  const prefs = useNotificationPreferences();
  const devices = prefs.data?.pushDevices ?? 0;
  return useCallback(
    async (trigger: PrimerTrigger) => {
      const [permission, dismissed] = await Promise.all([
        push.getPermission(),
        primerDismissedRecently(),
      ]);
      if (permission !== "undetermined" || dismissed || devices > 0) return;
      router.push({ pathname: "/notifications/push", params: { trigger } });
    },
    [devices],
  );
}

export function PushPrimer({
  variant = "sheet",
  trigger,
  idempotencyKey,
  onPermission,
}: {
  /** "sheet" is the full screen content; "inline" is the compact card inside onboarding. */
  variant?: "sheet" | "inline";
  trigger: PrimerTrigger;
  /** Onboarding passes its step's write key so a retry registers the device once. */
  idempotencyKey?: string;
  onPermission?: (permission: PushPermission) => void;
}) {
  const { t } = useI18n();
  const { persona } = useSession();
  const register = useRegisterPushDevice();
  const { toast } = useToast();
  const online = useIsOnline();
  const track = useTrack();
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [busy, setBusy] = useState(false);
  const sheet = variant === "sheet";

  useEffect(() => {
    void push.getPermission().then((p) => {
      setPermission(p);
      onPermission?.(p);
      if (p === "undetermined" || p === "denied")
        track("push_primer_shown", { trigger, permission: p });
    });
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    if (sheet) router.back();
  };

  const answer = (choice: "turn_on" | "not_now" | "open_settings", result: PushPermission) =>
    track("push_primer_answered", { trigger, choice, result });

  const turnOn = async () => {
    setBusy(true);
    try {
      const result = await push.requestPermission();
      setPermission(result);
      onPermission?.(result);
      answer("turn_on", result);
      if (result === "granted") {
        const token = await push.getToken();
        if (token)
          await register.mutateAsync({
            platform: push.platform,
            token,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          });
        // No push server yet (no APNs key): a local notification confirms the permission works.
        if (sheet) void push.sendTestNotification({ delaySeconds: 2 });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        if (sheet)
          toast.show({ variant: "success", label: t("mobile.notifications.push.enabled") });
        close();
      } else if (sheet) {
        toast.show({
          label: t(
            result === "denied"
              ? "mobile.notifications.push.denied"
              : "mobile.notifications.push.unavailable",
          ),
        });
        close();
      }
    } catch (e) {
      toastFailure(toast, t("mobile.notifications.push.failed"), e);
    } finally {
      setBusy(false);
    }
  };

  const openSettings = () => {
    answer("open_settings", "denied");
    void Linking.openSettings();
    close();
  };

  const notNow = () => {
    answer("not_now", permission ?? "undetermined");
    void dismissPrimer();
    close();
  };

  const denied = permission === "denied";
  const granted = permission === "granted";
  const action = denied ? (
    <Button
      size={sheet ? "lg" : "md"}
      onPress={openSettings}
      testID="push-primer.open-settings"
      accessibilityLabel={t("mobile.notifications.push.openSettings")}
    >
      <Button.Label className="font-body-semibold">
        {t("mobile.notifications.push.openSettings")}
      </Button.Label>
    </Button>
  ) : (
    <View className="gap-2">
      <Button
        size={sheet ? "lg" : "md"}
        isDisabled={busy || !online}
        onPress={() => void turnOn()}
        testID="push-primer.turn-on"
        accessibilityLabel={t("mobile.notifications.push.turnOn")}
      >
        {busy ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t("mobile.notifications.push.turnOn")}
        </Button.Label>
      </Button>
      {!online ? (
        <Text
          testID="push-primer.offlineNote"
          className="font-body text-xs text-muted"
          accessibilityLiveRegion="polite"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </View>
  );

  if (!sheet) {
    if (permission === null || permission === "unavailable") return null;
    return granted ? (
      <View className="flex-row items-center gap-2 px-1">
        <Icon as={Check} size={18} color="success" />
        <Text className="font-body text-sm text-foreground">
          {t("mobile.onb.notifications.on")}
        </Text>
      </View>
    ) : (
      <View className="gap-3 rounded-lg bg-accent-soft p-4">
        <Text className="font-body-semibold text-base text-foreground">
          {t("mobile.onb.notifications.primerTitle")}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t(
            denied ? "mobile.notifications.push.deniedBody" : "mobile.onb.notifications.primerBody",
          )}
        </Text>
        {action}
      </View>
    );
  }

  const reasons = REASONS_BY_PERSONA[persona ?? "family"] ?? REASONS_BY_PERSONA.family;
  // The look (mobile revamp B3, `MobileArrivalInvite` frames 9 and 10): the tone pool, the reasons on
  // tiles, blocks arriving in order once. The words and the one OS prompt (behind "Turn on") are as before.
  return (
    <View className="flex-1 bg-background">
      <ToneGlow testID="push-primer.glow" height={260} />
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-6 px-5 pb-10 pt-8"
        testID="push-primer.screen"
      >
        <Rise index={0} className="items-center gap-3">
          <Illustration name="notifications" width={160} />
          <Title className="text-center">{t("mobile.notifications.push.title")}</Title>
          <Text className="text-center font-body text-sm text-muted">
            {t(denied ? "mobile.notifications.push.deniedBody" : "mobile.notifications.push.intro")}
          </Text>
        </Rise>

        <Rise index={1}>
          <View className="gap-4 rounded-lg border border-border bg-surface p-4">
            {reasons.map((r) => (
              <View
                key={r.title}
                testID={`push-primer.reason.${r.title}`}
                className="flex-row items-start gap-3"
                accessible
                accessibilityLabel={t("mobile.notifications.push.reasonA11y", {
                  title: t(r.title),
                  body: t(r.body),
                })}
              >
                <View className="size-10 items-center justify-center rounded-md bg-accent-soft">
                  <Icon as={r.icon} size={20} color="foreground" />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="font-body-semibold text-base text-foreground">{t(r.title)}</Text>
                  <Text className="font-body text-sm text-muted">{t(r.body)}</Text>
                </View>
              </View>
            ))}
          </View>
        </Rise>

        <Rise index={2} className="gap-2">
          {granted ? null : action}
          <Button
            size="lg"
            variant="ghost"
            onPress={granted ? close : notNow}
            testID="push-primer.not-now"
            accessibilityLabel={t(granted ? "mobile.ui.close" : "mobile.notifications.push.notNow")}
          >
            <Button.Label className="font-body-semibold">
              {t(granted ? "mobile.ui.close" : "mobile.notifications.push.notNow")}
            </Button.Label>
          </Button>
        </Rise>
      </ScrollView>
    </View>
  );
}
