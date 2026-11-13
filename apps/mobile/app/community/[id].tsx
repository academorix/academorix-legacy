import { useCommunityOn } from "@/components/community/on";
import type { Id } from "@academorix/domain";
import { useCommunityPost } from "@academorix/api/react";
import { Stack, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { CommentsPanel } from "@/components/community/comments";
import { PostCard } from "@/components/community/post-card";
import { usePostMenu } from "@/components/community/post-menu";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";

/** One post with its comments and replies. */
export default function CommunityPostScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const post = useCommunityPost(id as Id<"communityPost">, useCommunityOn());
  const menu = usePostMenu();
  return (
    <Screen onRefresh={() => post.refetch()} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t("mobile.community.post.title") }} />
      <QueryState query={post}>
        {(p) => (
          <View className="gap-6">
            <PostCard post={p} onMenu={menu.open} />
            <CommentsPanel
              target={{ targetType: "post", targetId: p.id }}
              canComment={p.canComment}
              blockedText={p.commentBlocked}
            />
          </View>
        )}
      </QueryState>
      {menu.element}
    </Screen>
  );
}
