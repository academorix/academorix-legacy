import { CloudOff, WifiOff } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { queryView } from "@/src/components/ui/query-view";
import { ListSkeleton } from "@/src/components/ui/screen";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The in-place state of one read that has no data yet, for a section of a screen (not the whole
 * screen, which is QueryState): a skeleton while it loads, otherwise what did not load, why, and
 * Try again (or nothing to press when trying again cannot help). Render it only while `query.data`
 * is undefined, so a failed or waiting read never looks like an empty list.
 */
export function ReadState({
  query,
  title,
  testID = "state.read",
  rows = 3,
  skeleton,
}: {
  query: {
    data: unknown;
    isError: boolean;
    error: unknown;
    fetchStatus: string;
    refetch: () => unknown;
  };
  /** What did not load, as a sentence ("Couldn't load this lineup"). */
  title: string;
  testID?: string;
  rows?: number;
  /** A smaller placeholder than the default list skeleton. */
  skeleton?: ReactNode;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const view = queryView(query, online);
  let placeholder = skeleton;
  if (placeholder === undefined) placeholder = <ListSkeleton rows={rows} />;
  if (view === "loading") return <View testID={`${testID}.loading`}>{placeholder}</View>;
  const kind = view === "offline" ? "network" : errorKind(query.error, online);
  const copy = ERROR_COPY[kind];
  return (
    <Empty
      compact
      testID={`${testID}.error`}
      icon={view === "offline" ? WifiOff : CloudOff}
      title={title}
      description={t(copy.descriptionKey)}
      {...(copy.action === "retry"
        ? {
            actionLabel: t("mobile.queryState.retry"),
            actionTestID: `${testID}.retry`,
            onAction: () => void query.refetch(),
          }
        : {})}
    />
  );
}
