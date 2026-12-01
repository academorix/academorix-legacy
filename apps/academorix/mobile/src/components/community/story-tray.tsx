import type { CommunityStoryGroup } from "@academorix/api";
import { router } from "expo-router";
import { Camera } from "lucide-react-native";
import { ScrollView, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { StoryRing } from "@/src/components/ui/story-ring";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

import { AuthorAvatar } from "./post-card";

/**
 * The story rail: one ring per audience, unseen first (the server orders them). An unseen group
 * has a thick programme-toned ring and a bold name, a seen one a thin hairline, and the spoken
 * label says how many are new, so colour is not the only signal. "Add" is the dashed own ring with
 * a plus; it opens the composer in story mode only when the server lets the member post.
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
      contentContainerClassName="gap-3 px-4 py-2"
      testID="community.stories"
    >
      {canPost ? (
        <StoryRing
          testID="community.stories.add"
          state="own"
          stateLabel={t("mobile.community.story.add")}
          caption={t("mobile.community.story.add")}
          onPress={() => router.push({ pathname: "/community/compose", params: { kind: "story" } })}
        >
          <View
            testID="community.stories.add.badge"
            className="size-16 items-center justify-center rounded-full bg-surface"
          >
            <Icon as={Camera} size={24} color="muted" />
          </View>
        </StoryRing>
      ) : null}
      {groups.map((g) => {
        const first = g.stories[0];
        if (!first) return null;
        const unseen = g.unseen > 0;
        return (
          <StoryRing
            key={g.audience.scopePath}
            testID={`community.stories.${g.audience.scopePath}`}
            state={unseen ? "unseen" : "seen"}
            stateLabel={
              unseen
                ? t("mobile.community.story.openNew", {
                    audience: g.audience.label,
                    count: g.unseen,
                  })
                : t("mobile.community.story.openSeen", { audience: g.audience.label })
            }
            {...(g.audience.sportKey ? { programme: programmeOf(g.audience.sportKey) } : {})}
            caption={g.audience.label}
            onPress={() =>
              router.push({ pathname: "/community/story", params: { scope: g.audience.scopePath } })
            }
          >
            <AuthorAvatar author={first.author} className="size-16" />
          </StoryRing>
        );
      })}
    </ScrollView>
  );
}
