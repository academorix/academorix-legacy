import type { UseQueryResult } from "@tanstack/react-query";
import { Button, Skeleton } from "heroui-native";
import { CloudOff, SearchX, WifiOff } from "lucide-react-native";
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  View,
  type ScrollViewProps,
} from "react-native";

import { useIsOnline } from "@/lib/connectivity";
import { useT } from "@/lib/i18n";
import { groupedCellClass } from "@/lib/list";
import { screenSafeEdges } from "@/lib/screen-insets";
import { verticalScrollProps } from "@/lib/scroll";

import { Empty } from "./empty";
import { FlashList, SafeAreaView } from "./styled";
import { firstPending, queryView } from "./query-view";

/**
 * The top safe area for a screen body (`lib/screen-insets`). iOS renders the body as is (its
 * automatic content inset already clears the status bar). Android wraps it in the native
 * `SafeAreaView`, which pads only by the part of the status bar the body really sits under: a
 * header-less home tab is pushed below the clock; a body under a native header, in a form sheet
 * or under the impersonation banner gets no padding.
 */
function TopSafeArea({ children }: { children: ReactNode }) {
  const edges = screenSafeEdges(Platform.OS);
  if (edges.length === 0) return <>{children}</>;
  return (
    <SafeAreaView edges={edges} className="flex-1 bg-background">
      {children}
    </SafeAreaView>
  );
}

/**
 * Scrolling screen body that sits under a transparent native header and supports pull-to-refresh.
 * On Android a header-less screen (the home tabs) gets the status-bar inset (`TopSafeArea`).
 * It only scrolls when the content is taller than the screen: no rubber-band on a short page,
 * except with `onRefresh`, where the pull is the refresh gesture (`verticalScrollProps`).
 */
export function Screen({
  children,
  onRefresh,
  contentClassName = "",
  ...rest
}: ScrollViewProps & {
  onRefresh?: () => Promise<unknown>;
  contentClassName?: string;
  children: ReactNode;
}) {
  const [refreshing, setRefreshing] = useState(false);
  return (
    <TopSafeArea>
      <ScrollView
        {...verticalScrollProps({ refreshable: !!onRefresh })}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName={`gap-6 px-4 pb-16 pt-2 ${contentClassName}`}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void onRefresh().finally(() => setRefreshing(false));
              }}
            />
          ) : undefined
        }
        {...rest}
      >
        {children}
      </ScrollView>
    </TopSafeArea>
  );
}

/**
 * Pull-to-refresh props for a hand-built `ScrollView` / `FlatList` that is not `Screen`: spread
 * the result (`<ScrollView {...usePullRefresh(q.refetch)}>`). Includes the iOS bounce the pull
 * needs when the content is short.
 */
export function usePullRefresh(onRefresh: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  return {
    ...verticalScrollProps({ refreshable: true }),
    refreshControl: (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          void onRefresh().finally(() => setRefreshing(false));
        }}
      />
    ),
  };
}

/**
 * `Screen` for a long list (spec 050, 19.1): the rows are virtualised (FlashList), with the
 * screen's other content above (`header`) and below (`footer`). While `data` is undefined it
 * shows `pending` (usually `<QueryState query={q}>{() => null}</QueryState>` for the skeleton,
 * error and offline states), and `empty` once the list is known to be empty. `grouped` draws the
 * rows as one bordered card (rows keep drawing their own dividers); otherwise rows are spaced.
 */
export function ListScreen<T>({
  data,
  renderItem,
  keyExtractor,
  header,
  footer,
  empty,
  pending,
  grouped = false,
  wideGap = false,
  onRefresh,
  onEndReached,
  loadingMore = false,
  testID,
  contentClassName = "",
}: {
  data: readonly T[] | undefined;
  renderItem: (item: T, index: number) => ReactElement;
  keyExtractor: (item: T) => string;
  header?: ReactNode;
  footer?: ReactNode;
  empty?: ReactNode;
  pending?: ReactNode;
  grouped?: boolean;
  /** Section-sized spacing between rows (24 px instead of 12). */
  wideGap?: boolean;
  onRefresh?: () => Promise<unknown>;
  /** Called near the end of the list: fetch the next page. */
  onEndReached?: () => void;
  /** Shows a spinner row under the list while the next page loads. */
  loadingMore?: boolean;
  testID?: string;
  contentClassName?: string;
}) {
  const t = useT();
  const [refreshing, setRefreshing] = useState(false);
  const count = data?.length ?? 0;
  return (
    <TopSafeArea>
      <FlashList
        testID={testID}
        data={data}
        keyExtractor={keyExtractor}
        renderItem={({ item, index }) =>
          grouped ? (
            <View className={groupedCellClass(index, count)}>{renderItem(item, index)}</View>
          ) : (
            renderItem(item, index)
          )
        }
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        ItemSeparatorComponent={grouped ? undefined : wideGap ? ListGapWide : ListGap}
        ListHeaderComponent={header ? <View className="gap-6 pb-3">{header}</View> : null}
        ListFooterComponent={
          footer || loadingMore ? (
            <View className="gap-6 pt-6">
              {footer}
              {loadingMore ? (
                <ActivityIndicator accessibilityLabel={t("mobile.list.loadingMore")} />
              ) : null}
            </View>
          ) : null
        }
        ListEmptyComponent={<>{data === undefined ? pending : empty}</>}
        {...verticalScrollProps({ refreshable: !!onRefresh })}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName={`px-4 pb-16 pt-2 ${contentClassName}`}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void onRefresh().finally(() => setRefreshing(false));
              }}
            />
          ) : undefined
        }
      />
    </TopSafeArea>
  );
}

function ListGap() {
  return <View className="h-3" />;
}

function ListGapWide() {
  return <View className="h-6" />;
}

/** Loading skeleton / error / not-found handling for a query, then renders `children(data)`. */
export function QueryState<T>({
  query,
  children,
  skeleton,
}: {
  query: {
    data: T | undefined;
    isError: boolean;
    error: unknown;
    fetchStatus: string;
    refetch: () => unknown;
  };
  children: (data: T) => ReactNode;
  skeleton?: ReactNode;
}) {
  const t = useT();
  const view = queryView(query, useIsOnline());
  if (view === "data") return <>{children(query.data as T)}</>;
  if (view === "loading") return skeleton ?? <ListSkeleton />;
  // React Query resumes paused fetches on reconnect, so no retry button here.
  if (view === "offline")
    return (
      <Empty
        testID="state.offline"
        icon={WifiOff}
        title={t("mobile.queryState.offline.title")}
        description={t("mobile.queryState.offline.description")}
      />
    );
  // Switched off or not built: a fact about this build, not a fault — no retry.
  if (view === "notAvailable")
    return (
      <Empty
        testID="state.notAvailable"
        icon={CloudOff}
        title={t("mobile.queryState.notAvailable.title")}
        description={t("mobile.queryState.notAvailable.description")}
      />
    );
  if (view === "notFound")
    return (
      <Empty
        testID="state.notFound"
        icon={SearchX}
        title={t("mobile.queryState.notFound.title")}
        description={t("mobile.queryState.notFound.description")}
      />
    );
  const message =
    query.error instanceof Error ? query.error.message : t("mobile.labels.rsvp.toast.genericError");
  return (
    <View className="flex-1" accessibilityRole="alert">
      <Announce text={`${t("mobile.queryState.error.title")}. ${message}`} />
      <Empty
        testID="state.error"
        actionTestID="state.retry"
        icon={CloudOff}
        title={t("mobile.queryState.error.title")}
        description={message}
        actionLabel={t("mobile.queryState.retry")}
        onAction={() => void query.refetch()}
      />
    </View>
  );
}

/**
 * What a screen shows before it can render (row 4.24): the skeleton while loading, and the
 * offline / error (with retry) / not-found state when the fetch can't finish, so a failed query
 * never leaves a skeleton up forever. With several queries it reports the first one still
 * without data; once every query has data (the screen still waiting on local state) it keeps
 * the skeleton. Use it instead of a bare `return <ListSkeleton />` (scripts/check-query-pending).
 */
export function QueryPending({
  query,
  rows,
}: {
  query: UseQueryResult<unknown> | readonly UseQueryResult<unknown>[];
  rows?: number;
}) {
  const pending = firstPending(([] as UseQueryResult<unknown>[]).concat(query));
  const skeleton = <ListSkeleton rows={rows} />;
  return (
    <QueryState query={pending} skeleton={skeleton}>
      {() => skeleton}
    </QueryState>
  );
}

/** Reads `text` to VoiceOver / TalkBack once when it appears — an error that replaces a screen is otherwise silent. */
export function Announce({ text }: { text: string }) {
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
  return null;
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <View testID="state.loading" className="gap-3 px-4 pt-4">
      <Skeleton className="h-6 w-40 rounded-md" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-md" />
      ))}
    </View>
  );
}

export function RetryButton({ onPress }: { onPress: () => void }) {
  const t = useT();
  return (
    <Button testID="state.retry" variant="secondary" onPress={onPress}>
      <Button.Label>{t("mobile.queryState.retry")}</Button.Label>
    </Button>
  );
}
