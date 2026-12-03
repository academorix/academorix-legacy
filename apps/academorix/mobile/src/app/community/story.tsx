import { useCommunityOn } from "@/src/components/community/on";
import { useTrack } from "@academorix/analytics/native";
import { useCommunityStories, useViewStory } from "@academorix/api/react";
import { router, useLocalSearchParams } from "expo-router";
import { Skeleton } from "heroui-native";
import { Eye, Flag, EllipsisVertical, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { I18nManager, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { myReaction, useReact } from "@/src/components/community/hooks";
import { MediaCarousel } from "@/src/components/community/media";
import { AuthorAvatar, HeldNotice } from "@/src/components/community/post-card";
import { usePostMenu } from "@/src/components/community/post-menu";
import {
  ChromeChip,
  ChromeIconButton,
  StoryReactions,
  StorySegments,
} from "@/src/components/story/chrome";
import { AlwaysDark, useChalk } from "@/src/components/story/dark";
import { ToneGround } from "@/src/components/ui/media-stage";
import { Icon } from "@/src/components/ui/icon";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { relativeFromNow } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

/*
 * Story viewer: full screen, one story at a time, always dark. Tap the end half to go on, the start
 * half to go back (mirrored in RTL); past the last story it closes. Seen is marked as each story
 * shows. The author sees how many members saw it, never who. No auto-advance: nothing moves unless
 * you tap. Who may react, report or open the menu is the server's answer on each story.
 */
export default function StoryViewer() {
  return (
    <AlwaysDark>
      <StoryViewerBody />
    </AlwaysDark>
  );
}

function StoryViewerBody() {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const online = useIsOnline();
  const chalk = useChalk();
  const track = useTrack();
  const { scope } = useLocalSearchParams<{ scope: string }>();
  const stories = useCommunityStories(useCommunityOn());
  const view = useViewStory();
  const menu = usePostMenu();
  const { react, quickAll } = useReact();
  const group = stories.data?.find((g) => g.audience.scopePath === scope);
  const [index, setIndex] = useState<number | null>(null);
  const marked = useRef(new Set<string>());

  useEffect(() => {
    if (group && index === null) {
      const firstUnseen = group.stories.findIndex((s) => !s.seen);
      setIndex(Math.max(firstUnseen, 0));
    }
  }, [group, index]);

  const story = group && index !== null ? group.stories[index] : undefined;
  useEffect(() => {
    if (!story || marked.current.has(story.id)) return;
    marked.current.add(story.id);
    track("community_story_viewed", { audience: story.audience.kind });
    if (!story.seen && !story.mine) view.mutate({ postId: story.id });
    // `view` and `track` are stable enough: this runs once per story shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id]);

  const total = group?.stories.length ?? 0;
  const step = (dir: 1 | -1) => {
    if (index === null) return;
    const next = index + dir;
    if (next < 0) return;
    if (next >= total) {
      router.back();
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setIndex(next);
  };
  const flip = I18nManager.isRTL ? -1 : 1;

  if (!story)
    return (
      <View
        className="flex-1 items-center justify-center gap-4 bg-night px-8"
        testID="community.story.empty"
      >
        {stories.isPending && online ? (
          <Skeleton
            testID="community.story.loading"
            accessibilityLabel={t("mobile.community.loading")}
            className="h-6 w-40 rounded-md"
          />
        ) : (
          <Text className="text-center font-body-semibold text-base text-chalk">
            {stories.isPending
              ? t("mobile.queryState.error.network")
              : stories.isError
                ? t("mobile.community.story.loadFailed")
                : t("mobile.community.story.gone")}
          </Text>
        )}
        <View className="flex-row gap-3">
          {stories.isError || (stories.isPending && !online) ? (
            <ChromeChip
              testID="community.story.retry"
              label={t("mobile.community.story.retry")}
              onPress={() => void stories.refetch()}
            />
          ) : null}
          <ChromeChip
            testID="community.story.close"
            icon={X}
            label={t("mobile.community.close")}
            onPress={() => router.back()}
          />
        </View>
      </View>
    );

  const programme = story.audience.sportKey ? programmeOf(story.audience.sportKey) : undefined;
  const mine = myReaction(story.reactions);

  return (
    <View className="flex-1 bg-night" testID="community.story">
      <View className="absolute inset-0">
        <ToneGround programme={programme} />
        {story.media.length ? (
          <MediaCarousel media={story.media} fill active wholePhotos noDiskCache />
        ) : (
          <View className="flex-1 items-center justify-center gap-5 px-8">
            <View className="h-1 w-12 rounded-full bg-accent" />
            <Text className="text-center font-heading-semibold text-3xl text-chalk">
              {memberText(story.body)}
            </Text>
          </View>
        )}
      </View>

      {/* Tap zones: start half back, end half forward. */}
      <View className="absolute inset-0 flex-row" style={{ direction: "ltr" }}>
        <Pressable
          className="flex-1"
          testID="community.story.prev"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.community.story.previous")}
          onPress={() => step(flip === 1 ? -1 : 1)}
        />
        <Pressable
          className="flex-1"
          testID="community.story.next"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.community.story.next")}
          onPress={() => step(flip === 1 ? 1 : -1)}
        />
      </View>

      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 top-0 gap-3 bg-ink/45 px-4 pb-4"
        style={{ paddingTop: insets.top + 8 }}
      >
        <StorySegments
          testID="community.story.segments"
          count={total}
          current={index ?? 0}
          label={t("mobile.community.story.position", { n: (index ?? 0) + 1, total })}
        />
        <View className="flex-row items-center gap-3">
          <AuthorAvatar author={story.author} className="size-10" />
          <View className="flex-1">
            <Text className="font-body-semibold text-base text-chalk" numberOfLines={1}>
              {memberText(story.author.name)}
            </Text>
            <Text className="font-body text-sm text-chalk/80" numberOfLines={1}>
              {memberText(story.audience.label)} · {relativeFromNow(story.createdAt)}
            </Text>
          </View>
          <ChromeIconButton
            testID="community.story.menu"
            icon={EllipsisVertical}
            label={t("mobile.community.menu.open")}
            onPress={() => menu.open(story)}
          />
          <ChromeIconButton
            testID="community.story.close"
            icon={X}
            label={t("mobile.community.close")}
            onPress={() => router.back()}
          />
        </View>
      </View>

      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 bottom-0 gap-3 bg-ink/45 px-4 pt-4"
        style={{ paddingBottom: insets.bottom + 12 }}
      >
        <HeldNotice post={story} />
        {story.body && story.media.length ? (
          <Text className="font-body text-base text-chalk">{memberText(story.body)}</Text>
        ) : null}
        {story.canReact ? (
          <StoryReactions
            testID="community.story.react"
            emojis={quickAll.slice(0, 5)}
            mine={mine}
            labelFor={(emoji, selected) =>
              selected
                ? t("mobile.community.emoji.remove", { emoji })
                : t("mobile.community.emoji.set", { emoji })
            }
            onPick={(emoji) => react("post", story.id, emoji, story.reactions)}
          />
        ) : null}
        <View className="flex-row items-center gap-3">
          {story.mine && story.viewCount !== null ? (
            <View
              testID="community.story.views"
              className="min-h-11 flex-row items-center gap-1.5"
              accessible
              accessibilityLabel={t("mobile.community.story.views", { count: story.viewCount })}
            >
              <Icon as={Eye} size={16} rawColor={chalk} />
              {/* The plural string says the whole thing ("Seen by 3"): no loose number beside a fixed word. */}
              <Text className="font-body-semibold text-sm text-chalk">
                {t("mobile.community.story.views", { count: story.viewCount })}
              </Text>
            </View>
          ) : null}
          <View className="flex-1" />
          {story.canReport ? (
            <ChromeChip
              testID="community.story.report"
              icon={Flag}
              label={t("mobile.community.menu.report")}
              onPress={() =>
                router.push({
                  pathname: "/community/report",
                  params: {
                    targetType: "post",
                    targetId: story.id,
                    kind: "story",
                    picture: story.media.length > 0 ? "1" : "0",
                  },
                })
              }
            />
          ) : null}
        </View>
      </View>
      {menu.element}
    </View>
  );
}
