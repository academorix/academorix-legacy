import { CHANGELOG_PATH, latestRelease, slideWords, WHATS_NEW_ID } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { useEffect } from "react";
import { Linking, ScrollView, Text, View } from "react-native";

import { Illustration } from "@/src/components/brand/illustration";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { siteUrl } from "@/src/functions/site-url.function";
import { useStories } from "@/src/components/walkthroughs/use-stories";

/**
 * "What's new" (row 15.49): the newest release's app highlights from the changelog, as a form
 * sheet. Presented once per release by `usePersonaTabStory`; however it closes (Got it, swipe
 * down), the release is recorded in the person's Tours Key so no other device shows it again.
 */
export default function WhatsNew() {
  const { t, locale } = useI18n();
  const { markSeen, releaseNotes } = useStories();
  const note = latestRelease("mobile", releaseNotes);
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
        <Illustration name="news-feed" width={160} />
        <Title className="text-center">{t("whatsNew.title")}</Title>
        <Text className="text-center font-body text-sm text-muted">
          {t("whatsNew.subtitle", { version: note.version })}
        </Text>
      </View>
      <View className="gap-4">
        {note.items.mobile.map((i) => {
          const words = slideWords(i, (k) => t(k as AcademorixMessageKey));
          return (
            <View key={`${i.title}|${words.title}`} className="gap-1">
              <Text className="font-body-semibold text-base text-foreground">{words.title}</Text>
              <Text className="font-body text-sm text-muted">{words.body}</Text>
            </View>
          );
        })}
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
