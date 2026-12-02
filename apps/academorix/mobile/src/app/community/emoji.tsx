import { COMMUNITY_EMOJI_GROUPS, searchCommunityEmoji } from "@academorix/domain";
import { useSetReaction } from "@academorix/api/react";
import { router, useLocalSearchParams } from "expo-router";
import { Search } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { Empty } from "@/src/components/ui/empty";
import { PressableScale } from "@/src/components/ui/press";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { playCommunitySound } from "@/src/functions/community-sound.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";

import type { AcademorixMessageKey } from "@/src/types/message.type";
import { FormField } from "@/src/components/ui/form-field";

const GROUP_LABEL: Record<(typeof COMMUNITY_EMOJI_GROUPS)[number]["key"], AcademorixMessageKey> = {
  cheer: "mobile.community.emoji.group.cheer",
  faces: "mobile.community.emoji.group.faces",
  sport: "mobile.community.emoji.group.sport",
  awards: "mobile.community.emoji.group.awards",
  hands: "mobile.community.emoji.group.hands",
  hearts: "mobile.community.emoji.group.hearts",
};

/*
 * Emoji picker (a bottom sheet): a search field and the domain's emoji groups in a grid. Tapping
 * sets my reaction; tapping my current one removes it. Built from HeroUI parts, no third-party
 * picker (apps/academorix/docs/src/internal/standards/ui.md).
 */
export default function EmojiPicker() {
  const { t } = useI18n();
  const { toast } = useToast();
  const { targetType, targetId, current } = useLocalSearchParams<{
    targetType: "post" | "comment" | "live";
    targetId: string;
    current?: string;
  }>();
  const set = useSetReaction();
  const [q, setQ] = useState("");
  const searching = q.trim().length > 0;
  const results = searching ? searchCommunityEmoji(q) : [];

  const pick = (emoji: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (current !== emoji) playCommunitySound("react");
    set
      .mutateAsync({ targetType, targetId, emoji: current === emoji ? null : emoji })
      .then(() => router.back())
      .catch((e: unknown) => {
        toastFailure(toast, t("mobile.feedback.wentWrong"), e);
      });
  };

  // The emoji being sent: dimmed until the server has answered.
  const busyEmoji = set.isPending ? (set.variables?.emoji ?? current ?? null) : null;

  const grid = (list: readonly { emoji: string }[]) => (
    <View className="flex-row flex-wrap gap-1">
      {list.map((x) => (
        <PressableScale
          key={x.emoji}
          testID={`community.emoji.${x.emoji}`}
          accessibilityRole="button"
          accessibilityState={{ selected: current === x.emoji, busy: busyEmoji === x.emoji }}
          accessibilityLabel={
            current === x.emoji
              ? t("mobile.community.emoji.remove", { emoji: x.emoji })
              : t("mobile.community.emoji.set", { emoji: x.emoji })
          }
          onPress={() => pick(x.emoji)}
          className={`size-12 items-center justify-center rounded-md ${
            current === x.emoji ? "border-2 border-foreground bg-accent-soft" : ""
          } ${busyEmoji === x.emoji ? "opacity-50" : ""}`}
        >
          <Text className="text-3xl">{x.emoji}</Text>
        </PressableScale>
      ))}
    </View>
  );

  return (
    <ScrollView
      {...verticalScrollProps()}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 px-5 pb-10 pt-6"
    >
      <Title>{t("mobile.community.emoji.title")}</Title>
      <FormField
        label={t("mobile.community.emoji.search")}
        hideLabel
        testID="community.emoji.search"
        value={q}
        onChangeText={setQ}
        placeholder={t("mobile.community.emoji.search")}
        inputClassName="font-body"
      />
      {searching ? (
        results.length ? (
          grid(results)
        ) : (
          <Empty compact icon={Search} title={t("mobile.community.emoji.none")} />
        )
      ) : (
        COMMUNITY_EMOJI_GROUPS.map((g) => (
          <View key={g.key} className="gap-2">
            <Eyebrow>{t(GROUP_LABEL[g.key])}</Eyebrow>
            {grid(g.emoji)}
          </View>
        ))
      )}
    </ScrollView>
  );
}
