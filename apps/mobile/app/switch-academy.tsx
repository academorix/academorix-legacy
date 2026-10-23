import { TenantList } from "@academorix/tenancy/native";
import * as Haptics from "@/lib/haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { ScrollView, Text } from "react-native";

import { useToast } from "@/lib/toast";
import { Eyebrow, Title } from "@/components/ui/typography";
import { setFirstRunFlag } from "@/lib/first-run-store";
import { PERSONAS } from "@/lib/persona";
import { useSignedIn } from "@/lib/session";
import { verticalScrollProps } from "@/lib/scroll";
import { useI18n } from "@/lib/i18n";
import { useLeaveGuard } from "@/lib/leave-guard";

/**
 * The academy switcher sheet, opened from the header lockup when the person belongs to more
 * than one academy (a guardian with children at two, a coach who works at both). The server
 * checks the choice against memberships; the app never picks a tenant on its own.
 *
 * `?firstRun=1` (spec 057 V.33): the first-run academy picker that `app/index.tsx` opens for a
 * member of two or more academies. Picking one (the current one too) records the device flag and
 * returns to `/`, which routes on.
 */
export default function SwitchAcademy() {
  const { t } = useI18n();
  const { persona, me } = useSignedIn();
  const { toast } = useToast();
  const { confirmLeave } = useLeaveGuard();
  const firstRun = useLocalSearchParams<{ firstRun?: string }>().firstRun === "1";
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-5 px-5 pb-10 pt-6"
      testID={firstRun ? "switchAcademy.firstRun" : undefined}
    >
      {firstRun ? (
        <Stack.Screen
          options={{ title: t("mobile.switchAcademy.firstRun.title"), gestureEnabled: false }}
        />
      ) : null}
      <Title>
        {t(firstRun ? "mobile.switchAcademy.firstRun.title" : "mobile.header.academies")}
      </Title>
      {firstRun ? (
        <Text className="font-body text-base text-muted">
          {t("mobile.switchAcademy.firstRun.body")}
        </Text>
      ) : (
        <Eyebrow>{t("mobile.switch.academy.switchTo")}</Eyebrow>
      )}
      <TenantList
        confirmSwitch={confirmLeave}
        describe={(m) =>
          m.personas.length
            ? m.personas
                .map((p) =>
                  PERSONAS[p as keyof typeof PERSONAS]
                    ? t(PERSONAS[p as keyof typeof PERSONAS].labelKey)
                    : p,
                )
                .join(" · ")
            : t("mobile.switch.academy.staff")
        }
        onError={(message) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.switch.academy.switchFailed"),
            description: message,
          });
        }}
        onSwitched={async () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          if (firstRun) {
            await setFirstRunFlag("academyPicked", me.user.id);
            return router.replace("/");
          }
          if (router.canDismiss()) router.dismiss();
          else router.replace(PERSONAS[persona].root);
        }}
      />
      <Text className="font-body text-sm text-muted">
        {t(firstRun ? "mobile.switchAcademy.firstRun.later" : "mobile.switch.academy.note")}
      </Text>
    </ScrollView>
  );
}
