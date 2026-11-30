import { CloudOff, WifiOff } from "lucide-react-native";
import { View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { queryView } from "@/src/components/ui/query-view";
import { ListSkeleton } from "@/src/components/ui/screen";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The in-place state of one section's read that has no data yet: a skeleton while it loads,
 * otherwise what did not load (the title), why (the shared description for the kind of failure)
 * and Try again, which is left out when trying again cannot help. Render it only while
 * `query.data` is undefined, so a failed or waiting read never looks like an empty list.
 */
export function ReadSection({
  query,
  title,
  testID,
  rows = 2,
}: {
  query: {
    data: unknown;
    isError: boolean;
    error: unknown;
    fetchStatus: string;
    refetch: () => unknown;
  };
  title: string;
  testID: string;
  rows?: number;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const view = queryView(query, online);
  if (view === "loading")
    return (
      <View testID={`${testID}.loading`}>
        <ListSkeleton rows={rows} />
      </View>
    );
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
