import { useCommunityOn } from "@/components/community/on";
import type { Id } from "@academorix/domain";
import { useCommunityPost } from "@academorix/api/react";
import { router, useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { ModerationActions } from "@/components/community/moderation-actions";
import { PostCard } from "@/components/community/post-card";
import { Title } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";

/** Moderate one item from its menu (only offered when the server says `canModerate`). */
export default function DecideSheet() {
  const { t } = useI18n();
  const { targetType, targetId } = useLocalSearchParams<{
    targetType: "post" | "comment" | "live";
    targetId: string;
  }>();
  const post = useCommunityPost(
    targetType === "post" ? (targetId as Id<"communityPost">) : null,
    useCommunityOn(),
  );
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-4 px-5 pb-10 pt-6">
      <Title>{t("mobile.community.moderation.decide")}</Title>
      <Text className="font-body text-sm text-muted">
        {t("mobile.community.moderation.decideBody")}
      </Text>
      {post.data ? <PostCard post={post.data} onMenu={() => undefined} /> : null}
      <View>
        <ModerationActions
          targetType={targetType}
          targetId={targetId}
          onDone={() => router.back()}
        />
      </View>
    </ScrollView>
  );
}
