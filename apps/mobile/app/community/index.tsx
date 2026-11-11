import type { CommunityPostView } from "@academorix/api";
import { useCommunityFeed, useCommunityHome, useCommunityStories } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { Ellipsis, LayoutList, Rows3, SquarePen, Radio } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, FlatList, RefreshControl, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { useActionMenu } from "@/components/community/action-menu";
import { asQuery, useRulesGate } from "@/components/community/hooks";
import { ImmersiveItem } from "@/components/community/immersive-item";
import { PostCard } from "@/components/community/post-card";
import { usePostMenu } from "@/components/community/post-menu";
import { StoryTray } from "@/components/community/story-tray";
import { headerAction } from "@/components/header-toolbar";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { ListScreen, QueryState } from "@/components/ui/screen";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";

/*
 * Community (spec 055): the academy's members-only feed. Default view is immersive (one post per
 * screen, snap paging, action rail); "List" is the compact card feed, which is also what a screen
 * reader gets. Stories sit on top of both. Every action shows what the server's flags allow.
 */
export default function CommunityFeed() {
  const { t } = useI18n();
  const home = useCommunityHome();
  const [filter, setFilter] = useState<"all" | "following">("all");
  const [mode, setMode] = useState<"immersive" | "list">("immersive");
  const feed = useCommunityFeed({ filter });
  const stories = useCommunityStories();
  const postMenu = usePostMenu();
  const moreMenu = useActionMenu();
  const guard = useRulesGate();
  const [height, setHeight] = useState(0);
  const lastPage = useRef(0);
  const [activeId, setActiveId] = useState<string | null>(null);

  // A screen reader gets the list: swipe paging and gestures are not reachable there.
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then((on) => on && setMode("list"));
  }, []);

  const items = useMemo(
    () =>
      feed.data?.pages.flatMap((p) => p.items.filter((i) => i.kind === "post")) as
        | CommunityPostView[]
        | undefined,
    [feed.data],
  );
  const canPost = (home.data?.postPaths.length ?? 0) > 0;
  const more = () => {
    if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
  };
  const refresh = () => Promise.all([feed.refetch(), stories.refetch(), home.refetch()]);

  const openMore = () =>
    moreMenu.open(t("mobile.community.title"), [
      {
        key: "live",
        label: t("mobile.community.live.title"),
        run: () => router.push("/community/live"),
      },
      {
        key: "blocked",
        label: t("mobile.community.blocked.title"),
        run: () => router.push("/community/blocked"),
      },
      ...(home.data?.canModerate
        ? [
            {
              key: "moderation",
              label: t("mobile.community.moderation.title"),
              run: () => router.push("/community/moderation"),
            },
          ]
        : []),
    ]);

  const controls = (
    <View className="gap-1">
      <View className="flex-row flex-wrap items-center gap-2 px-4 pt-2">
        <FilterChip
          label={t("mobile.community.filter.all")}
          selected={filter === "all"}
          onPress={() => setFilter("all")}
        />
        <FilterChip
          label={t("mobile.community.filter.following")}
          selected={filter === "following"}
          onPress={() => setFilter("following")}
        />
        <View className="flex-1" />
        <Button
          variant="secondary"
          size="sm"
          testID="community.live"
          accessibilityLabel={t("mobile.community.live.title")}
          onPress={() => router.push("/community/live")}
        >
          <Icon as={Radio} size={16} />
          <Button.Label className="font-body-semibold">
            {t("mobile.community.live.title")}
          </Button.Label>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          isIconOnly
          testID="community.viewToggle"
          accessibilityLabel={
            mode === "immersive"
              ? t("mobile.community.view.toList")
              : t("mobile.community.view.toImmersive")
          }
          onPress={() => {
            void Haptics.selectionAsync();
            setMode(mode === "immersive" ? "list" : "immersive");
          }}
        >
          <Icon as={mode === "immersive" ? LayoutList : Rows3} size={20} />
        </Button>
      </View>
      <StoryTray groups={stories.data ?? []} canPost={canPost} />
    </View>
  );

  const empty = (
    <Empty
      illustration="team-pennant"
      title={
        filter === "following"
          ? t("mobile.community.empty.followingTitle")
          : t("mobile.community.empty.title")
      }
      description={
        filter === "following"
          ? t("mobile.community.empty.followingBody")
          : canPost
            ? t("mobile.community.empty.postBody")
            : t("mobile.community.empty.readBody")
      }
      actionLabel={canPost && filter === "all" ? t("mobile.community.compose.open") : undefined}
      onAction={canPost ? () => guard(() => router.push("/community/compose")) : undefined}
    />
  );

  return (
    <>
      <Stack.Toolbar placement="right">
        {headerAction({
          sf: "square.and.pencil",
          icon: SquarePen,
          label: t("mobile.community.compose.open"),
          hidden: !canPost,
          onPress: () => guard(() => router.push("/community/compose")),
        })}
        {headerAction({
          sf: "ellipsis.circle",
          icon: Ellipsis,
          label: t("mobile.community.more"),
          onPress: openMore,
        })}
      </Stack.Toolbar>

      {mode === "list" ? (
        <ListScreen
          testID="community.feed"
          data={items}
          keyExtractor={(p) => p.id}
          renderItem={(p) => <PostCard post={p} onMenu={postMenu.open} />}
          onRefresh={refresh}
          onEndReached={more}
          header={controls}
          pending={<QueryState query={asQuery(feed)}>{() => null}</QueryState>}
          empty={empty}
        />
      ) : (
        <View className="flex-1 bg-background">
          {controls}
          <View className="flex-1" onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
            {items === undefined ? (
              <QueryState query={asQuery(feed)}>{() => null}</QueryState>
            ) : items.length === 0 ? (
              empty
            ) : height > 0 ? (
              <FlatList
                testID="community.feed"
                data={items}
                keyExtractor={(p) => p.id}
                renderItem={({ item }) => (
                  <ImmersiveItem
                    post={item}
                    height={height}
                    active={(activeId ?? items[0]?.id) === item.id}
                    onMenu={postMenu.open}
                  />
                )}
                pagingEnabled
                snapToInterval={height}
                decelerationRate="fast"
                showsVerticalScrollIndicator={false}
                windowSize={3}
                maxToRenderPerBatch={2}
                initialNumToRender={1}
                removeClippedSubviews
                getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
                onEndReached={more}
                onEndReachedThreshold={1.5}
                onMomentumScrollEnd={(e) => {
                  const page = Math.round(e.nativeEvent.contentOffset.y / height);
                  setActiveId(items[page]?.id ?? null);
                  if (page !== lastPage.current) {
                    lastPage.current = page;
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }
                }}
                {...verticalScrollProps({ refreshable: true })}
                refreshControl={<RefreshControlFor onRefresh={refresh} />}
              />
            ) : null}
          </View>
        </View>
      )}
      {postMenu.element}
      {moreMenu.element}
    </>
  );
}

function RefreshControlFor({ onRefresh }: { onRefresh: () => Promise<unknown> }) {
  const [refreshing, setRefreshing] = useState(false);
  return (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void onRefresh().finally(() => setRefreshing(false));
      }}
    />
  );
}
