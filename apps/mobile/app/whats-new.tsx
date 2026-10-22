import { CHANGELOG_PATH, latestRelease, WHATS_NEW_ID } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Sparkles } from "lucide-react-native";
import { useEffect } from "react";
import { Linking, ScrollView, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Title } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { verticalScrollProps } from "@/lib/scroll";
import { siteUrl } from "@/lib/site-url";
import { useStories } from "@/walkthroughs/use-stories";

/**
 * "What's new" (row 15.49): the newest release's app highlights from the changelog, as a form
 * sheet. Presented once per release by `usePersonaTabStory`; however it closes (Got it, swipe
 * down), the release is recorded in the person's Tours Key so no other device shows it again.
 */
export default function WhatsNew() {
  const { t, locale } = useI18n();
  const { markSeen } = useStories();
  const note = latestRelease("mobile");
  // TanStack's `mutate` is stable, so this cleanup runs once: when the sheet closes, however.
  const { mutate } = markSeen;
  const release = note?.release;
  useEffect(() => {
    if (!release) return;
    return () => mutate({ storyId: WHATS_NEW_ID, version: release, outcome: "completed" });
  }, [mutate, release]);

  if (!note) return null;
  const changelog = siteUrl(
    `${locale === "ar" || locale === "ru" ? `/${locale}` : ""}${CHANGELOG_PATH}`,
  );

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <View className="items-center gap-3">
        <View className="size-16 items-center justify-center rounded-full bg-accent-soft">
          <Icon as={Sparkles} size={30} />
        </View>
        <Title className="text-center">{t("whatsNew.title")}</Title>
        <Text className="text-center font-body text-sm text-muted">
          {t("whatsNew.subtitle", { version: note.version })}
        </Text>
      </View>
      <View className="gap-4">
        {note.items.mobile.map((i) => (
          <View key={i.title} className="gap-1">
            <Text className="font-body-semibold text-base text-foreground">
              {t(i.title as AcademorixMessageKey)}
            </Text>
            <Text className="font-body text-sm text-muted">
              {t(i.body as AcademorixMessageKey)}
            </Text>
          </View>
        ))}
      </View>
      <View className="gap-2">
        <Button
          size="lg"
          testID="whats-new.done"
          accessibilityLabel={t("whatsNew.done")}
          onPress={() => {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            router.back();
          }}
        >
          <Button.Label className="font-body-semibold">{t("whatsNew.done")}</Button.Label>
        </Button>
        {changelog ? (
          <Button
            size="lg"
            variant="ghost"
            testID="whats-new.changelog"
            accessibilityRole="link"
            accessibilityLabel={t("whatsNew.changelog")}
            onPress={() => void Linking.openURL(changelog)}
          >
            <Button.Label className="font-body-semibold">{t("whatsNew.changelog")}</Button.Label>
          </Button>
        ) : null}
      </View>
    </ScrollView>
  );
}
