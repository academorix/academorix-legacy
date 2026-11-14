import type { CommunityStoryGroup } from "@academorix/api";
import { router } from "expo-router";
import { Camera, Plus } from "lucide-react-native";
import { Pressable, ScrollView, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";

import { AuthorAvatar } from "./post-card";

/**
 * The story rail: one bubble per audience, unseen first (the server orders them). An unseen group
 * has a thick ring AND a "new" count badge, so colour is not the only signal. "Add" opens the
 * composer in story mode when the member may post.
 */
export function StoryTray({
  groups,
  canPost,
}: {
  groups: readonly CommunityStoryGroup[];
  canPost: boolean;
}) {
  const { t } = useI18n();
  if (!groups.length && !canPost) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="gap-4 px-4 py-2"
      testID="community.stories"
    >
      {canPost ? (
        <Pressable
          testID="community.stories.add"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.community.story.add")}
          onPress={() => router.push({ pathname: "/community/compose", params: { kind: "story" } })}
          className="w-[72px] items-center gap-1"
        >
          <View className="size-16 items-center justify-center rounded-full border border-dashed border-border bg-surface">
            <Icon as={Camera} size={24} color="muted" />
            <View
              testID="community.stories.add.badge"
              className="absolute -bottom-0.5 -end-0.5 size-6 items-center justify-center rounded-full border-2 border-background bg-accent"
            >
              <Icon as={Plus} size={14} color="accent-foreground" />
            </View>
          </View>
          <Text className="font-body text-xs text-muted" numberOfLines={1}>
            {t("mobile.community.story.add")}
          </Text>
        </Pressable>
      ) : null}
      {groups.map((g) => {
        const first = g.stories[0];
        if (!first) return null;
        const unseen = g.unseen > 0;
        return (
          <Pressable
            key={g.audience.scopePath}
            testID={`community.stories.${g.audience.scopePath}`}
            accessibilityRole="button"
            accessibilityLabel={
              unseen
                ? t("mobile.community.story.openNew", {
                    audience: g.audience.label,
                    count: g.unseen,
                  })
                : t("mobile.community.story.openSeen", { audience: g.audience.label })
            }
            onPress={() =>
              router.push({ pathname: "/community/story", params: { scope: g.audience.scopePath } })
            }
            className="w-[72px] items-center gap-1"
          >
            <View
              className={`size-16 items-center justify-center rounded-full ${
                unseen ? "border-[3px] border-accent" : "border border-border"
              }`}
            >
              <AuthorAvatar author={first.author} className="size-[52px]" />
              {unseen ? (
                <View className="absolute -end-1 -top-1 min-w-5 items-center rounded-full bg-accent px-1">
                  <Text className="font-body-bold text-[11px] text-accent-foreground">
                    {g.unseen}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              className={`text-xs text-foreground ${unseen ? "font-body-bold" : "font-body"}`}
              numberOfLines={1}
            >
              {g.audience.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
