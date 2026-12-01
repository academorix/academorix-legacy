import { useCommunityOn } from "@/src/components/community/on";
import type { Id } from "@academorix/domain";
import { useCommunityPost } from "@academorix/api/react";
import { useLocalSearchParams } from "expo-router";
import { ScrollView, View } from "react-native";

import { CommentsPanel } from "@/src/components/community/comments";
import { QueryState } from "@/src/components/ui/screen";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";

/*
 * Comments as a bottom sheet over the immersive feed: the post stays visible behind the first
 * detent. Same panel as the post detail.
 */
export default function CommentsSheet() {
  const { t } = useI18n();
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const post = useCommunityPost(postId as Id<"communityPost">, useCommunityOn());
  return (
    <ScrollView
      {...verticalScrollProps()}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 px-5 pb-10 pt-6"
    >
      <Title>{t("mobile.community.comments.title")}</Title>
      <View>
        <QueryState query={post} title={t("mobile.queryState.title.post")}>
          {(p) => (
            <CommentsPanel
              target={{ targetType: "post", targetId: p.id }}
              canComment={p.canComment}
              blockedText={p.commentBlocked}
            />
          )}
        </QueryState>
      </View>
    </ScrollView>
  );
}
