import type { Announcement } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { PressableFeedback } from "heroui-native";
import { ChevronDown, Pin } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { relativeFromNow } from "@/lib/format";
import { useT } from "@/lib/i18n";

/** One announcement: pinned flag, author, audience, relative time; tap expands the body. */
export function AnnouncementCard({
  announcement: a,
  defaultExpanded = false,
}: {
  announcement: Announcement;
  defaultExpanded?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(defaultExpanded);
  const when = relativeFromNow(a.publishedAt);

  return (
    <PressableFeedback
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
      className={`gap-2 rounded-md border bg-surface p-4 border-border`}
    >
      <View className="flex-row items-center gap-2">
        {a.pinned ? (
          <View className="flex-row items-center gap-1">
            <Icon as={Pin} size={13} color="muted" />
            <Text className="font-body-semibold text-xs uppercase tracking-wider text-muted">
              {t("mobile.announcements.card.pinned")}
            </Text>
          </View>
        ) : null}
        <Text className="flex-1 text-right font-body text-xs text-muted">{when}</Text>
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
    </PressableFeedback>
  );
}
