import { useCommunityHome, useCommunityStories, useLiveSessions } from "@academorix/api/react";
import { router } from "expo-router";
import { Radio } from "lucide-react-native";
import { LinkButton } from "heroui-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";

import { StoryTray } from "./story-tray";
import { communityNativeReady } from "@/src/functions/community-native.function";

/**
 * A compact Community strip for each Home: the title with "See all", the stories rail and a
 * "Live now" pill while a session is on. Offered only while the `community` module is on; hidden
 * entirely when there is nothing to show and nothing to post. Given an `index` it arrives in order
 * with the rest of its screen (`Rise`); it is hidden as a whole, so no empty slot is left behind.
 */
export function CommunityStrip({ index }: { index?: number } = {}) {
  const { t } = useI18n();
  const on = useModuleOn("community");
  const home = useCommunityHome(on);
  const stories = useCommunityStories(on);
  const sessions = useLiveSessions(on);
  // A binary without the community's native video module shows no entry (see lib/community-native).
  if (!on || !communityNativeReady() || !home.data) return null;
  const canPost = home.data.postPaths.length > 0;
  const live = sessions.data?.sessions.find((s) => s.state === "live");
  const strip = (
    <View className="gap-1" testID="community.strip">
      <View className="flex-row items-center gap-2">
        <Text className="flex-1 font-heading-semibold text-lg text-foreground">
          {t("mobile.community.title")}
        </Text>
        {live ? (
          <PressableScale
            testID="community.strip.live"
            accessibilityRole="button"
            accessibilityLabel={t("mobile.community.live.nowLabel")}
            hitSlop={8}
            onPress={() => router.push("/community/live")}
            className="flex-row items-center gap-1 rounded-full bg-danger px-2.5 py-1"
          >
            <Icon as={Radio} size={12} rawColor="white" />
            <Text className="font-body-bold text-xs uppercase text-white">
              {t("mobile.community.live.now")}
            </Text>
          </PressableScale>
        ) : null}
        <LinkButton
          size="sm"
          testID="community.strip.seeAll"
          accessibilityLabel={t("mobile.community.strip.seeAll")}
          hitSlop={8}
          className="h-auto min-h-11 px-0"
          onPress={() => router.push("/community")}
        >
          <LinkButton.Label className="font-body-semibold text-sm text-link">
            {t("mobile.community.strip.seeAll")}
          </LinkButton.Label>
        </LinkButton>
      </View>
      <View className="-mx-4">
        <StoryTray groups={stories.data ?? []} canPost={canPost} />
      </View>
    </View>
  );
  return index === undefined ? strip : <Rise index={index}>{strip}</Rise>;
}
