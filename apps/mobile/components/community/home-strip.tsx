import { useCommunityHome, useCommunityStories, useLiveSessions } from "@academorix/api/react";
import { router } from "expo-router";
import { Radio } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";
import { useModuleOn } from "@/lib/modules";

import { StoryTray } from "./story-tray";
import { communityNativeReady } from "@/lib/community-native";

/**
 * A compact Community strip for each Home: the title with "See all", the stories rail and a
 * "Live now" pill while a session is on. Offered only while the `community` module is on; hidden
 * entirely when there is nothing to show and nothing to post.
 */
export function CommunityStrip() {
  const { t } = useI18n();
  const on = useModuleOn("community");
  const home = useCommunityHome(on);
  const stories = useCommunityStories(on);
  const sessions = useLiveSessions(on);
  // A binary without the community's native video module shows no entry (see lib/community-native).
  if (!on || !communityNativeReady() || !home.data) return null;
  const canPost = home.data.postPaths.length > 0;
  const live = sessions.data?.sessions.find((s) => s.state === "live");
  return (
    <View className="gap-1" testID="community.strip">
      <View className="flex-row items-center gap-2">
        <Text className="flex-1 font-heading-semibold text-lg text-foreground">
          {t("mobile.community.title")}
        </Text>
        {live ? (
          <Pressable
            testID="community.strip.live"
            accessibilityRole="button"
            accessibilityLabel={t("mobile.community.live.nowLabel")}
            hitSlop={6}
            onPress={() => router.push("/community/live")}
            className="flex-row items-center gap-1 rounded-full bg-danger px-2.5 py-1"
          >
            <Icon as={Radio} size={12} rawColor="white" />
            <Text className="font-body-bold text-xs uppercase text-white">
              {t("mobile.community.live.now")}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          testID="community.strip.seeAll"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.community.strip.seeAll")}
          hitSlop={8}
          onPress={() => router.push("/community")}
        >
          <Text className="font-body-semibold text-sm text-link">
            {t("mobile.community.strip.seeAll")}
          </Text>
        </Pressable>
      </View>
      <View className="-mx-4">
        <StoryTray groups={stories.data ?? []} canPost={canPost} />
      </View>
    </View>
  );
}
