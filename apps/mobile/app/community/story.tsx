import { useCommunityOn } from "@/components/community/on";
import { useTrack } from "@academorix/analytics/native";
import { useCommunityStories, useViewStory } from "@academorix/api/react";
import { router, useLocalSearchParams } from "expo-router";
import { Eye, Flag, EllipsisVertical, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { I18nManager, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MediaCarousel } from "@/components/community/media";
import { AuthorAvatar, HeldNotice } from "@/components/community/post-card";
import { usePostMenu } from "@/components/community/post-menu";
import { Icon } from "@/components/ui/icon";
import { relativeFromNow } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { memberText } from "@/lib/member-text";

/*
 * Story viewer: full screen, one story at a time. Tap the end half to go on, the start half to go
 * back (mirrored in RTL); past the last story it closes. Seen is marked as each story shows. The
 * author sees how many members saw it, never who. No auto-advance: nothing moves unless you tap.
 */
export default function StoryViewer() {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const track = useTrack();
  const { scope } = useLocalSearchParams<{ scope: string }>();
  const stories = useCommunityStories(useCommunityOn());
  const view = useViewStory();
  const menu = usePostMenu();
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
      <View className="flex-1 items-center justify-center bg-black">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("mobile.community.close")}
          onPress={() => router.back()}
          className="rounded-full bg-black/60 border border-white/40 px-5 py-3"
        >
          <Text className="font-body-semibold text-white">
            {stories.isPending ? t("mobile.community.loading") : t("mobile.community.story.gone")}
          </Text>
        </Pressable>
      </View>
    );

  return (
    <View className="flex-1 bg-black" testID="community.story">
      <View className="absolute inset-0">
        {story.media.length ? (
          <MediaCarousel media={story.media} fill active wholePhotos />
        ) : (
          <View className="flex-1 items-center justify-center bg-surface-secondary px-8">
            <Text className="text-center font-heading-semibold text-3xl text-foreground">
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
        className="absolute inset-x-0 top-0 gap-3 bg-black/45 px-4 pb-4"
        style={{ paddingTop: insets.top + 8 }}
      >
        <View
          className="flex-row gap-1"
          accessible
          accessibilityLabel={t("mobile.community.story.position", { n: (index ?? 0) + 1, total })}
        >
          {group!.stories.map((s, i) => (
            <View
              key={s.id}
              className={`h-1 flex-1 rounded-full ${i <= (index ?? 0) ? "bg-accent" : "bg-muted/50"}`}
            />
          ))}
        </View>
        <View className="flex-row items-center gap-3">
          <AuthorAvatar author={story.author} className="size-9" />
          <View className="flex-1">
            <Text className="font-body-semibold text-sm text-white" numberOfLines={1}>
              {story.author.name}
            </Text>
            <Text className="font-body text-xs text-white/80" numberOfLines={1}>
              {story.audience.label} · {relativeFromNow(story.createdAt)}
            </Text>
          </View>
          <Pressable
            testID="community.story.menu"
            accessibilityRole="button"
            accessibilityLabel={t("mobile.community.menu.open")}
            hitSlop={10}
            onPress={() => menu.open(story)}
          >
            <Icon as={EllipsisVertical} size={22} rawColor="white" />
          </Pressable>
          <Pressable
            testID="community.story.close"
            accessibilityRole="button"
            accessibilityLabel={t("mobile.community.close")}
            hitSlop={10}
            onPress={() => router.back()}
          >
            <Icon as={X} size={24} rawColor="white" />
          </Pressable>
        </View>
      </View>

      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 bottom-0 gap-3 bg-black/45 px-4 pt-4"
        style={{ paddingBottom: insets.bottom + 12 }}
      >
        <HeldNotice post={story} />
        {story.body && story.media.length ? (
          <Text className="font-body text-base text-white">{memberText(story.body)}</Text>
        ) : null}
        <View className="flex-row items-center gap-3">
          {story.mine && story.viewCount !== null ? (
            <View
              className="flex-row items-center gap-1.5"
              accessible
              accessibilityLabel={t("mobile.community.story.views", { count: story.viewCount })}
            >
              <Icon as={Eye} size={16} rawColor="white" />
              <Text className="font-body-semibold text-sm text-white">
                {t("mobile.community.story.views", { count: story.viewCount })}
              </Text>
            </View>
          ) : null}
          <View className="flex-1" />
          {story.canReport ? (
            <Pressable
              testID="community.story.report"
              accessibilityRole="button"
              accessibilityLabel={t("mobile.community.menu.report")}
              onPress={() =>
                router.push({
                  pathname: "/community/report",
                  params: { targetType: "post", targetId: story.id, kind: "story" },
                })
              }
              className="flex-row items-center gap-1.5 rounded-full bg-black/60 border border-white/40 px-4 py-2"
            >
              <Icon as={Flag} size={16} rawColor="white" />
              <Text className="font-body-semibold text-sm text-white">
                {t("mobile.community.menu.report")}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {menu.element}
    </View>
  );
}
