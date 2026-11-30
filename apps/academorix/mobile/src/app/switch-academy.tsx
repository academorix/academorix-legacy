import * as Haptics from "@/src/functions/haptics.function";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { AcademyList } from "@/src/components/settings/academy-list";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { setFirstRunFlag } from "@/src/functions/first-run-store.function";
import { PERSONAS } from "@/src/functions/persona.function";
import { useSignedIn } from "@/src/components/session/session";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useLeaveGuard } from "@/src/functions/leave-guard.function";

/**
 * The academy switcher sheet, opened from the header lockup when the person belongs to more
 * than one academy (a guardian with children at two, a coach who works at both). The server
 * checks the choice against memberships; the app never picks a tenant on its own.
 *
 * `?firstRun=1` (spec 057 V.33): the first-run academy picker that `src/app/index.tsx` opens for a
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
    <View className="flex-1 bg-background">
      {firstRun ? null : <ToneGlow testID="switchAcademy.glow" height={240} />}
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
        {firstRun ? (
          <HeroPoster
            index={0}
            testID="switchAcademy.poster"
            eyebrow={t("mobile.header.academies")}
            title={t("mobile.switchAcademy.firstRun.title")}
          />
        ) : (
          <Rise index={0} className="gap-2">
            <Title>{t("mobile.header.academies")}</Title>
            <Eyebrow>{t("mobile.switch.academy.switchTo")}</Eyebrow>
          </Rise>
        )}
        {firstRun ? (
          <Text className="font-body text-base text-muted">
            {t("mobile.switchAcademy.firstRun.body")}
          </Text>
        ) : null}
        <AcademyList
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
    </View>
  );
}
