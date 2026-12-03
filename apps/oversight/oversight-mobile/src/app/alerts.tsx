import { BellOff, BellRing } from "lucide-react-native";
import { Text, View } from "react-native";

import { AlertListRow, AlertRecord } from "@/src/components/alert-record/alert-record";
import { EmptyState } from "@/src/components/empty-state/empty-state";
import { Loading, Screen } from "@/src/components/screen/screen";
import { SplitView, usePaneSelection } from "@/src/components/split-view/split-view";
import { useOpenAlerts } from "@/src/functions/boards.function";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * The official's open alerts (M3, ACA-1331): serious first, then newest, cut to their reach by the
 * server (`listAlerts`, tab `open`). On a tablet the chosen alert opens beside the list; on a phone
 * it is pushed as its own screen. Assigning, the other tabs and the filters are on the web.
 */

export default function Alerts() {
  const { t } = useI18n();
  const query = useOpenAlerts();
  const items = query.data?.items ?? [];
  const { selected, open, twoPanes } = usePaneSelection(
    items.map((a) => a.id),
    (id) => ({ pathname: "/alert/[id]", params: { id } }),
  );
  const chosen = items.find((a) => a.id === selected) ?? null;
  const counts = query.data?.counts;

  const list = query.isPending ? (
    <Loading label={t("oversight.mobile.loading")} />
  ) : query.isError ? (
    <EmptyState
      action={{ label: t("oversight.mobile.tryAgain"), onPress: () => void query.refetch() }}
      body={t("oversight.mobile.loadFailedBody")}
      icon={BellOff}
      title={t("oversight.mobile.loadFailedTitle")}
    />
  ) : items.length === 0 ? (
    <EmptyState
      body={t("oversight.alerts.empty.open")}
      icon={BellRing}
      title={t("oversight.alerts.empty.title")}
    />
  ) : (
    <Screen onRefresh={() => void query.refetch()} refreshing={query.isRefetching}>
      {counts ? (
        <Text accessibilityRole="header" className="font-body text-sm text-muted">
          {t("oversight.mobile.alerts.counts", { open: counts.open, serious: counts.serious })}
        </Text>
      ) : null}
      <View className="gap-2">
        {items.map((a) => (
          <AlertListRow
            key={a.id}
            alert={a}
            selected={twoPanes && a.id === selected}
            onPress={() => open(a.id)}
          />
        ))}
      </View>
      {query.data?.nextCursor ? (
        <Text className="font-body text-xs text-muted">
          {t("oversight.mobile.alerts.moreOnWeb")}
        </Text>
      ) : null}
    </Screen>
  );

  return (
    <SplitView
      empty={
        <EmptyState
          body={t("oversight.mobile.alerts.chooseBody")}
          icon={BellRing}
          title={t("oversight.mobile.alerts.chooseTitle")}
        />
      }
      list={list}
      record={chosen ? <AlertRecord alert={chosen} /> : null}
    />
  );
}
