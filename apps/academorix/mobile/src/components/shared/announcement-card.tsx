import type { Announcement } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { ChevronDown, Pin } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { GlassTag, MediaStage } from "@/src/components/ui/media-stage";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { relativeFromNow } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";

/**
 * One announcement: pinned flag, author, audience, relative time; tap expands the body.
 * A picture sits on a stage above the text when the caller has one (`pictureUri`, a signed URL as
 * the server returned it). Announcements carry no picture field today, so screens pass none and
 * the card is text only; nothing is drawn in the picture's place.
 */
export function AnnouncementCard({
  announcement: a,
  defaultExpanded = false,
  pictureUri,
  testID,
}: {
  announcement: Announcement;
  defaultExpanded?: boolean;
  pictureUri?: string | null;
  testID?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(defaultExpanded);
  const when = relativeFromNow(a.publishedAt);

  return (
    <PressableScale
      testID={testID ?? `announcement.${a.id}`}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={t("mobile.announcements.card.a11y", {
        pinned: a.pinned ? "yes" : "no",
        title: a.title,
        author: a.author,
        audience: a.audience,
        when,
      })}
      accessibilityHint={
        open ? t("mobile.announcements.card.collapse") : t("mobile.announcements.card.expand")
      }
      onPress={() => {
        void Haptics.selectionAsync();
        setOpen((o) => !o);
      }}
      className="overflow-hidden rounded-lg border border-border bg-surface"
    >
      {pictureUri ? (
        <MediaStage
          ratio="16:9"
          label={t("mobile.announcements.card.picture", { title: a.title })}
          uri={pictureUri}
          scrim={a.pinned}
          topStart={
            a.pinned ? (
              <GlassTag
                label={t("mobile.announcements.card.pinned")}
                leading={<Icon as={Pin} size={12} rawColor="white" />}
              />
            ) : undefined
          }
        />
      ) : null}
      <View className="gap-2 p-4">
        <View className="flex-row items-center gap-2">
          {a.pinned && !pictureUri ? (
            <Pill label={t("mobile.announcements.card.pinned")} icon={Pin} tone="accent" />
          ) : null}
          <Text className="flex-1 text-end font-body text-xs text-muted">{when}</Text>
        </View>
        <View className="flex-row items-start gap-2">
          <Text className="flex-1 font-heading-semibold text-base text-foreground">{a.title}</Text>
          <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}>
            <Icon as={ChevronDown} size={18} color="muted" />
          </View>
        </View>
        <Text
          numberOfLines={open ? undefined : 2}
          className="font-body text-sm leading-5 text-foreground/80"
        >
          {a.body}
        </Text>
        <View className="flex-row flex-wrap items-center gap-2 pt-1">
          <Text className="font-body-semibold text-xs text-muted">{a.author}</Text>
          <Pill label={a.audience} />
        </View>
      </View>
    </PressableScale>
  );
}
