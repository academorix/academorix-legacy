import { flattenPages, useMyApprovalPages, useSession } from "@academorix/oversight-api/react";
import { Button } from "heroui-native";
import { ClipboardCheck, ClipboardX } from "lucide-react-native";
import { useMemo } from "react";
import { Text, View } from "react-native";

import { ApprovalRecord, ApprovalRow } from "@/src/components/approval-record/approval-record";
import { EmptyState } from "@/src/components/empty-state/empty-state";
import { Loading, Screen } from "@/src/components/screen/screen";
import { SplitView, usePaneSelection } from "@/src/components/split-view/split-view";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * The official's approvals (M3, ACA-1331): what waits for their decision now, soonest to run out
 * first (`listMyApprovals`), a page at a time. On a tablet the chosen approval opens beside the list;
 * on a phone it is pushed as its own screen. Deciding needs a signal and a fresh code (step-up), so
 * the inbox reads the server.
 */

export default function Approvals() {
  const { t } = useI18n();
  const session = useSession().data;
  const query = useMyApprovalPages();
  const items = useMemo(() => flattenPages(query.data), [query.data]);
  const { selected, open, twoPanes } = usePaneSelection(
    items.map((a) => a.approvalId),
    (id) => ({ pathname: "/approval/[id]", params: { id } }),
  );
  // The server's clock: before the session is known, no days are counted.
  const now = session?.now ?? "";
  const today = now.slice(0, 10);
  const total = query.data?.pages[0]?.total ?? items.length;

  const list = query.isPending ? (
    <Loading label={t("oversight.mobile.loading")} />
  ) : query.isError ? (
    <EmptyState
      action={{ label: t("oversight.mobile.tryAgain"), onPress: () => void query.refetch() }}
      body={t("oversight.mobile.loadFailedBody")}
      icon={ClipboardX}
      title={t("oversight.mobile.loadFailedTitle")}
    />
  ) : items.length === 0 ? (
    <EmptyState
      body={t("oversight.approvals.empty.mine.body")}
      icon={ClipboardCheck}
      title={t("oversight.approvals.empty.mine.title")}
    />
  ) : (
    <Screen onRefresh={() => void query.refetch()} refreshing={query.isRefetching}>
      <Text accessibilityRole="header" className="font-body text-sm text-muted">
        {t("oversight.mobile.approvals.waiting", { count: total })}
      </Text>
      <View className="gap-2">
        {items.map((a) => (
          <ApprovalRow
            key={a.approvalId}
            approval={a}
            now={now}
            selected={twoPanes && a.approvalId === selected}
            today={today}
            onPress={() => open(a.approvalId)}
          />
        ))}
      </View>
      {query.hasNextPage ? (
        <Button
          accessibilityState={{ busy: query.isFetchingNextPage }}
          isDisabled={query.isFetchingNextPage}
          variant="secondary"
          onPress={() => void query.fetchNextPage()}
        >
          <Button.Label>{t("oversight.mobile.approvals.more")}</Button.Label>
        </Button>
      ) : null}
    </Screen>
  );

  return (
    <SplitView
      empty={
        <EmptyState
          body={t("oversight.mobile.approvals.chooseBody")}
          icon={ClipboardCheck}
          title={t("oversight.mobile.approvals.chooseTitle")}
        />
      }
      list={list}
      record={selected ? <ApprovalRecord approvalId={selected} /> : null}
    />
  );
}
