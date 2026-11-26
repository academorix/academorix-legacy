import { useCommunityOn } from "@/components/community/on";
import type { Id } from "@academorix/domain";
import { useCommunityPost } from "@academorix/api/react";
import { Stack, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { CommentsPanel } from "@/components/community/comments";
import { PostCard } from "@/components/community/post-card";
import { usePostMenu } from "@/components/community/post-menu";
import { Rise } from "@/components/ui/rise";
import { QueryState, Screen } from "@/components/ui/screen";
import { ToneGlow } from "@/components/ui/tone-glow";
import { useI18n } from "@/lib/i18n";
import { programmeOf } from "@/lib/programme";

/** One post with its comments and replies. */
export default function CommunityPostScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const post = useCommunityPost(id as Id<"communityPost">, useCommunityOn());
  const menu = usePostMenu();
  return (
    <Screen onRefresh={() => post.refetch()} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t("mobile.community.post.title") }} />
      <QueryState query={post} title={t("mobile.queryState.title.post")}>
        {(p) => (
          <View className="gap-6">
            {/* The post opens on a quiet pool of its team's tone (the academy accent when it has none). */}
            <View pointerEvents="none" className="absolute -inset-x-4 -top-2 h-72">
              <ToneGlow
                testID="community.post.glow"
                programme={p.audience.sportKey ? programmeOf(p.audience.sportKey) : undefined}
              />
            </View>
            <Rise index={0}>
              <PostCard post={p} onMenu={menu.open} />
            </Rise>
            <Rise index={1}>
              <CommentsPanel
                target={{ targetType: "post", targetId: p.id }}
                canComment={p.canComment}
                blockedText={p.commentBlocked}
              />
            </Rise>
          </View>
        )}
      </QueryState>
      {menu.element}
    </Screen>
  );
}
