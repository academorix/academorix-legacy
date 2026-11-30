import type { CommunityPostView } from "@academorix/api";
import {
  useCommunityFeed,
  useCommunityHome,
  useCommunityStories,
  useLiveSessions,
} from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { Tabs } from "heroui-native";
import { Ellipsis, LayoutList, Radio, Rows3, SquarePen } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  FlatList,
  I18nManager,
  RefreshControl,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScopedTheme } from "uniwind";

import { useActionMenu } from "@/src/components/community/action-menu";
import { asQuery, useRulesGate } from "@/src/components/community/hooks";
import { useCommunityOn } from "@/src/components/community/on";
import { ImmersiveItem } from "@/src/components/community/immersive-item";
import { CommunityPausedNotice } from "@/src/components/community/paused-notice";
import { PostCard } from "@/src/components/community/post-card";
import { usePostMenu } from "@/src/components/community/post-menu";
import { StoryTray } from "@/src/components/community/story-tray";
import { headerAction } from "@/src/components/header-toolbar/header-toolbar";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { LivePulse } from "@/src/components/ui/live-pulse";
import { PressableScale } from "@/src/components/ui/press";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { panGesture } from "@/src/functions/gestures.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { verticalScrollProps } from "@/src/functions/scroll.function";

const TABS = ["forYou", "following", "teams"] as const;

/*
 * Community (spec 055): the academy's members-only feed. Default view is immersive (one post per
 * screen, snap paging, action rail); "List" is the compact card feed, which is also what a screen
 * reader gets. Stories sit on top of both. Every action shows what the server's flags allow.
 */
export default function CommunityFeed() {
  const { t } = useI18n();
  const communityOn = useCommunityOn();
  const home = useCommunityHome();
  // "My teams" is the same query as "Following" for now: the server has no separate team feed.
  const [tab, setTab] = useState<(typeof TABS)[number]>("forYou");
  const filter = tab === "forYou" ? "all" : "following";
  const sessions = useLiveSessions(communityOn);
  const anyLive = sessions.data?.sessions.some((x) => x.state === "live") ?? false;
  const [mode, setMode] = useState<"immersive" | "list">("immersive");
  const feed = useCommunityFeed({ filter, enabled: communityOn });
  const stories = useCommunityStories(communityOn);
  const postMenu = usePostMenu();
  const moreMenu = useActionMenu();
  const guard = useRulesGate();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  // The page is the whole screen: media runs under the transparent header and the home indicator.
  const { height } = useWindowDimensions();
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

  const immersive = mode === "immersive";
  // Native header (44) + the floating bar (48). Stories live in the list view and on Home.
  const topChrome = insets.top + 44 + 48;

  const swipe = panGesture()
    .runOnJS(true)
    .activeOffsetX([-30, 30])
    .failOffsetY([-25, 25])
    .onEnd((e) => {
      if (Math.abs(e.translationX) < 60) return;
      const dir = (e.translationX < 0 ? 1 : -1) * (I18nManager.isRTL ? -1 : 1);
      const next = TABS[Math.min(TABS.length - 1, Math.max(0, TABS.indexOf(tab) + dir))]!;
      if (next !== tab) {
        void Haptics.selectionAsync();
        setTab(next);
      }
    });

  // Library Tabs (secondary look). On the black feed the row sits in the dark theme scope, so the
  // theme tokens, not classes, give the white labels.
  const tabList = (
    <Tabs
      variant="secondary"
      value={tab}
      onValueChange={(next) => {
        if (next === tab) return;
        void Haptics.selectionAsync();
        setTab(next as (typeof TABS)[number]);
      }}
      animation={reduceMotion ? "disable-all" : undefined}
    >
      <Tabs.List className="self-center">
        <Tabs.Indicator />
        {TABS.map((k) => (
          <Tabs.Trigger
            key={k}
            value={k}
            testID={`community.tab.${k}`}
            accessibilityLabel={t(`mobile.community.tab.${k}`)}
            hitSlop={6}
            className="min-h-11 px-3"
          >
            <Tabs.Label className="font-body-semibold">{t(`mobile.community.tab.${k}`)}</Tabs.Label>
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs>
  );
  const tabsRow = immersive ? <ScopedTheme theme="dark">{tabList}</ScopedTheme> : tabList;
  const bar = (
    <View className="flex-row items-center gap-2 px-3 pt-2">
      <PressableScale
        testID="community.live"
        accessibilityRole="button"
        accessibilityLabel={
          anyLive ? t("mobile.community.live.nowLabel") : t("mobile.community.live.title")
        }
        hitSlop={8}
        onPress={() => router.push("/community/live")}
        className="size-10 items-center justify-center"
      >
        <Icon as={Radio} size={24} {...(immersive ? { rawColor: "white" } : {})} />
        {anyLive ? (
          <View className="absolute end-1.5 top-1.5">
            <LivePulse size={10} testID="community.live.pulse" />
          </View>
        ) : null}
      </PressableScale>
      <View className="flex-1 items-center">{tabsRow}</View>
      <PressableScale
        testID="community.viewToggle"
        accessibilityRole="button"
        accessibilityLabel={
          mode === "immersive"
            ? t("mobile.community.view.toList")
            : t("mobile.community.view.toImmersive")
        }
        hitSlop={8}
        onPress={() => {
          void Haptics.selectionAsync();
          setMode(mode === "immersive" ? "list" : "immersive");
        }}
        className="size-10 items-center justify-center"
      >
        <Icon
          as={immersive ? LayoutList : Rows3}
          size={22}
          {...(immersive ? { rawColor: "white" } : {})}
        />
      </PressableScale>
    </View>
  );
  const controls = (
    <View className="gap-1">
      {/* The tab root opens with the poster; the one accent action is writing a post, only where the server allows it. */}
      <View className="px-4 pb-2 pt-1">
        <HeroPoster
          testID="community.poster"
          index={0}
          eyebrow={t("mobile.community.title")}
          title={t(`mobile.community.tab.${tab}`)}
          {...(canPost
            ? {
                action: {
                  label: t("mobile.community.compose.open"),
                  testID: "community.poster.compose",
                  onPress: () => guard(() => router.push("/community/compose")),
                },
              }
            : {})}
        />
      </View>
      {bar}
      <CommunityPausedNotice className="mx-3" />
      <StoryTray groups={stories.data ?? []} canPost={canPost} />
    </View>
  );

  const emptyFor = (withAction: boolean) => (
    <Empty
      illustration="team-pennant"
      title={
        tab !== "forYou"
          ? t("mobile.community.empty.followingTitle")
          : t("mobile.community.empty.title")
      }
      description={
        tab !== "forYou"
          ? t("mobile.community.empty.followingBody")
          : canPost
            ? t("mobile.community.empty.postBody")
            : t("mobile.community.empty.readBody")
      }
      actionLabel={
        withAction && canPost && tab === "forYou" ? t("mobile.community.compose.open") : undefined
      }
      onAction={
        withAction && canPost ? () => guard(() => router.push("/community/compose")) : undefined
      }
    />
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: immersive ? "" : t("mobile.community.title"),
          headerTransparent: immersive,
          headerShadowVisible: !immersive,
          ...(immersive ? { headerStyle: { backgroundColor: "transparent" } } : {}),
        }}
      />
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
          pending={
            <QueryState query={asQuery(feed)} title={t("mobile.queryState.title.community")}>
              {() => null}
            </QueryState>
          }
          empty={emptyFor(false)}
        />
      ) : (
        <View className="flex-1 bg-black" testID="community.immersive">
          {items === undefined ? (
            <View style={{ paddingTop: topChrome }}>
              <QueryState query={asQuery(feed)} title={t("mobile.queryState.title.community")}>
                {() => null}
              </QueryState>
            </View>
          ) : items.length === 0 ? (
            <View className="flex-1 bg-background" style={{ paddingTop: topChrome }}>
              {emptyFor(true)}
            </View>
          ) : (
            <GestureDetector gesture={swipe}>
              <View className="flex-1">
                <FlatList
                  testID="community.feed"
                  data={items}
                  keyExtractor={(p) => p.id}
                  renderItem={({ item }) => (
                    <ImmersiveItem
                      post={item}
                      height={height}
                      topInset={topChrome}
                      active={(activeId ?? items[0]?.id) === item.id}
                      onMenu={postMenu.open}
                    />
                  )}
                  pagingEnabled
                  snapToInterval={height}
                  decelerationRate="fast"
                  showsVerticalScrollIndicator={false}
                  contentInsetAdjustmentBehavior="never"
                  automaticallyAdjustContentInsets={false}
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
              </View>
            </GestureDetector>
          )}
          {/*
            Floating bar: filters, Live and the view toggle over a scrim, below the native header.
            The scrim is dark enough for the white labels over a light text post too (light
            theme, walkthrough defect 12): white on black/70 over white is about 8:1.
          */}
          <View
            pointerEvents="box-none"
            className="absolute inset-x-0 top-0 bg-black/70 pb-2"
            style={{ paddingTop: insets.top + 44 }}
          >
            {bar}
            <CommunityPausedNotice className="mx-3 mt-1" />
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
