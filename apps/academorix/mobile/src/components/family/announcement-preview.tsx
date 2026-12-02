import type { Announcement } from "@academorix/domain";
import { router } from "expo-router";
import { Megaphone, Pin } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { GlassTag } from "@/src/components/ui/media-stage";
import { PhotoCard } from "@/src/components/ui/photo-card";
import { PressableScale } from "@/src/components/ui/press";
import { relativeFromNow } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

/**
 * A one-card teaser of the latest (pinned first) announcement, opening the announcements list.
 * With a picture (`pictureUri`, as the server returned it) it is a photo card; announcements
 * carry no picture field today, so the home passes none and the teaser is the text card.
 */
export function AnnouncementPreview({
  announcement,
  pictureUri,
}: {
  announcement: Announcement;
  pictureUri?: string | null;
}) {
  const t = useT();
  const open = () => router.push("/announcements");
  const meta = `${announcement.author} · ${relativeFromNow(announcement.publishedAt)}`;
  const word = announcement.pinned
    ? t("mobile.announcements.pinned")
    : t("mobile.announcements.latest");
  const label = t("mobile.family.announcementPreview.a11y", {
    pinned: announcement.pinned ? "yes" : "no",
    title: announcement.title,
  });

  if (pictureUri)
    return (
      <PhotoCard
        testID="home.announcement"
        title={memberText(announcement.title)}
        subtitle={meta}
        pictureLabel={t("mobile.announcements.card.picture", { title: announcement.title })}
        uri={pictureUri}
        scrim
        topStart={<GlassTag label={word} />}
        onPress={open}
        accessibilityLabel={label}
      />
    );

  return (
    <PressableScale
      testID="home.announcement"
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={open}
      className="gap-2 rounded-lg border border-border bg-surface p-4"
    >
      <View className="flex-row items-center gap-2">
        <Icon as={announcement.pinned ? Pin : Megaphone} size={14} color="muted" />
        <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
          {word}
        </Text>
        <Text numberOfLines={1} className="flex-1 font-body text-xs text-muted">
          · {meta}
        </Text>
      </View>
      <Text className="font-heading-semibold text-base text-foreground">
        {memberText(announcement.title)}
      </Text>
      <Text numberOfLines={2} className="font-body text-sm text-muted">
        {memberText(announcement.body)}
      </Text>
    </PressableScale>
  );
}
