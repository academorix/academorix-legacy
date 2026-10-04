import { isApiError, isNotAvailable } from "@academorix/api";
import type { UseQueryResult } from "@tanstack/react-query";
import { Button, Skeleton } from "heroui-native";
import { CloudOff, SearchX } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, View, type ScrollViewProps } from "react-native";

import { useT } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";

import { Empty } from "./empty";

/**
 * Scrolling screen body that sits under a transparent native header and supports pull-to-refresh.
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
  );
}

/** Loading skeleton / error / not-found handling for a query, then renders `children(data)`. */
export function QueryState<T>({
  query,
  children,
  skeleton,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
  skeleton?: ReactNode;
}) {
  const t = useT();
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) {
    // Switched off or not built: a fact about this build, not a fault — no retry.
    if (isNotAvailable(query.error))
      return (
        <Empty
          icon={CloudOff}
          title={t("mobile.queryState.notAvailable.title")}
          description={t("mobile.queryState.notAvailable.description")}
        />
      );
    if (isApiError(query.error, "not_found"))
      return (
        <Empty
          icon={SearchX}
          title={t("mobile.queryState.notFound.title")}
          description={t("mobile.queryState.notFound.description")}
        />
      );
    return (
      <View className="flex-1">
        <Empty
          icon={CloudOff}
          title={t("mobile.queryState.error.title")}
          description={
            query.error instanceof Error
              ? query.error.message
              : t("mobile.labels.rsvp.toast.genericError")
          }
          actionLabel={t("mobile.queryState.retry")}
          onAction={() => void query.refetch()}
        />
      </View>
    );
  }
  return <>{skeleton ?? <ListSkeleton />}</>;
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <View className="gap-3 px-4 pt-4">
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
    <Button variant="secondary" onPress={onPress}>
      <Button.Label>{t("mobile.queryState.retry")}</Button.Label>
    </Button>
  );
}
