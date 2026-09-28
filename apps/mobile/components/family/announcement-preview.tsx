import type { Announcement } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { Megaphone, Pin } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { relativeFromNow } from "@/lib/format";

/** A one-card teaser of the latest (pinned first) announcement → the announcements list. */
export function AnnouncementPreview({ announcement }: { announcement: Announcement }) {
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${announcement.pinned ? "Pinned announcement" : "Announcement"}: ${announcement.title}. Opens all announcements`}
      onPress={() => router.push("/announcements")}
      className="gap-2 rounded-md border border-border bg-surface p-4"
    >
      <View className="flex-row items-center gap-2">
        <Icon as={announcement.pinned ? Pin : Megaphone} size={14} color="muted" />
        <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
          {announcement.pinned ? "Pinned" : "Latest"}
        </Text>
        <Text className="font-body text-xs text-muted">
          · {announcement.author} · {relativeFromNow(announcement.publishedAt)}
        </Text>
      </View>
      <Text className="font-heading-semibold text-base text-foreground">{announcement.title}</Text>
      <Text numberOfLines={2} className="font-body text-sm text-muted">
        {announcement.body}
      </Text>
    </PressableFeedback>
  );
}
