import type { UseQueryResult } from "@tanstack/react-query";
import { Button, Skeleton } from "heroui-native";
import { router } from "expo-router";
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

import { useIsOnline } from "@/src/functions/connectivity.function";
import { useT } from "@/src/components/i18n/i18n";
import { groupedCellClass } from "@/src/functions/list.function";
import { screenSafeEdges } from "@/src/functions/screen-insets.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";

import { Empty } from "./empty";
import { ERROR_COPY, errorKind } from "./error-kind";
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
  if (edges.length === 0) return children;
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
        ListEmptyComponent={<Slot>{data === undefined ? pending : empty}</Slot>}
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

/** Passes a ReactNode through as an element: `ListEmptyComponent` takes an element, not a node. */
function Slot({ children }: { children?: ReactNode }): ReactNode {
  return children;
}

function ListGap() {
  return <View className="h-3" />;
}

function ListGapWide() {
  return <View className="h-6" />;
}

/**
 * Loading skeleton / error / not-found handling for a query, then renders `children(data)`.
 *
 * A failed load follows apps/academorix/docs/src/internal/standards/ui.md section 5 (what, why, action): `title` names what did not
 * load ("Couldn't load the schedule"; the generic one when a screen passes none), one of the shared
 * descriptions is chosen by the kind of failure (src/components/ui/error-kind.ts), and the action is
 * "Try again", or, when trying again cannot help (not allowed, not found), a way back. Every one
 * replaces the screen, so it carries the brand illustration (ui.md, "Full-page states always carry a
 * brand illustration"): `error`, the nearest drawing for offline and not available too.
 */
export function QueryState<T>({
  query,
  children,
  skeleton,
  title,
  titleKey,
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
  /** What did not load, as a sentence ("Couldn't load the schedule"). */
  title?: string;
  /**
   * The catalogue key `title` came from (ACA-3020): the heading draws it marked where it shows
   * the approved English a catalogue leaves out (`FallbackText`); the announcement keeps the
   * plain words.
   */
  titleKey?: string;
}) {
  const t = useT();
  const online = useIsOnline();
  const view = queryView(query, online);
  if (view === "data") return <>{children(query.data as T)}</>;
  if (view === "loading") return skeleton ?? <ListSkeleton />;
  // Switched off or not built: a fact about this build, not a fault — no retry.
  if (view === "notAvailable")
    return (
      <Empty
        testID="state.notAvailable"
        illustration="error"
        title={t("mobile.queryState.notAvailable.title")}
        description={t("mobile.queryState.notAvailable.description")}
      />
    );
  const kind = view === "offline" ? "network" : errorKind(query.error, online);
  const copy = ERROR_COPY[kind];
  const heading =
    title ??
    (view === "offline"
      ? t("mobile.queryState.offline.title")
      : kind === "notFound"
        ? t("mobile.queryState.notFound.title")
        : t("mobile.queryState.error.title"));
  const description = t(copy.descriptionKey);
  const retry = copy.action === "retry";
  return (
    <View className="flex-1" accessibilityRole="alert">
      <Announce text={`${heading}. ${description}`} />
      <Empty
        testID={
          view === "offline"
            ? "state.offline"
            : kind === "notFound"
              ? "state.notFound"
              : "state.error"
        }
        actionTestID={retry ? "state.retry" : "state.back"}
        illustration="error"
        title={heading}
        {...(title !== undefined && titleKey !== undefined ? { titleKey } : {})}
        description={description}
        actionLabel={retry ? t("mobile.queryState.retry") : t("mobile.queryState.back")}
        onAction={
          retry
            ? () => void query.refetch()
            : () => (router.canGoBack() ? router.back() : router.replace("/"))
        }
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
  title,
  titleKey,
}: {
  query: UseQueryResult<unknown> | readonly UseQueryResult<unknown>[];
  rows?: number;
  /** What did not load, as a sentence; see `QueryState`. */
  title?: string;
  /** The catalogue key `title` came from, drawn marked when it falls back; see `QueryState`. */
  titleKey?: string;
}) {
  const pending = firstPending(([] as UseQueryResult<unknown>[]).concat(query));
  const skeleton = <ListSkeleton rows={rows} />;
  return (
    <QueryState
      query={pending}
      skeleton={skeleton}
      {...(title !== undefined ? { title } : {})}
      {...(titleKey !== undefined ? { titleKey } : {})}
    >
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
