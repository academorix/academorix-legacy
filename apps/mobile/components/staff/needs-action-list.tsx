import { useApprovals, useExpenses } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { Inbox } from "lucide-react-native";
import { Text, View } from "react-native";

import { KIND_LABEL } from "@/components/staff/decision-bar";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { QueryPending } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { relativeFromNow } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useModuleOn } from "@/lib/modules";
import { needsAction, slaState, type NeedsActionItem } from "@/lib/needs-action";

/** Approvals (module `frontDesk`) + submitted expenses (`expenses`, `expenses.view`). */
export function useNeedsAction() {
  const approvalsOn = useModuleOn("frontDesk");
  const expensesModule = useModuleOn("expenses");
  const expensesOn = useCan("expenses.view") && expensesModule;
  const approvals = useApprovals(undefined, approvalsOn);
  const expenses = useExpenses({ status: "submitted" }, expensesOn);
  const queries = [...(approvalsOn ? [approvals] : []), ...(expensesOn ? [expenses] : [])];
  // Until every switched-on query has data, so a failed one shows its error, not "all caught up".
  const loading = queries.some((q) => q.data === undefined);
  return {
    items: needsAction(
      approvalsOn ? (approvals.data?.rows ?? []) : [],
      expensesOn ? (expenses.data ?? []) : [],
    ),
    loading,
    queries,
    refetch: () =>
      Promise.all([approvalsOn && approvals.refetch(), expensesOn && expenses.refetch()]),
  };
}

export const needsActionHref = (i: Pick<NeedsActionItem, "type" | "id">) =>
  `/staff/${i.type}/${encodeURIComponent(i.id)}` as const;

/** The Inbox "Needs action" segment (spec 054 D6): oldest first, SLA badge, tap for the sheet. */
export function NeedsActionList({ data }: { data: ReturnType<typeof useNeedsAction> }) {
  const { t } = useI18n();
  if (data.loading) return <QueryPending query={data.queries} />;
  if (!data.items.length) return <Empty icon={Inbox} title={t("mobile.staff.needsAction.empty")} />;
  const now = new Date();
  return (
    <View className="gap-3">
      {data.items.map((i) => (
        <NeedsActionRow key={`${i.type}:${i.id}`} item={i} now={now} />
      ))}
    </View>
  );
}

function NeedsActionRow({ item, now }: { item: NeedsActionItem; now: Date }) {
  const { t } = useI18n();
  const sla = slaState(item, now);
  const kind = t(item.kind ? KIND_LABEL[item.kind] : "mobile.staff.kind.expense");
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.staff.needsAction.rowLabel", { kind, title: item.title })}
      onPress={() => router.push(needsActionHref(item))}
    >
      <Card className="gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="font-body text-xs uppercase text-muted">{kind}</Text>
          {sla === "overdue" ? (
            <Pill tone="danger" label={t("mobile.staff.needsAction.overdue")} />
          ) : sla === "due_soon" ? (
            <Pill tone="warning" label={t("mobile.staff.needsAction.dueSoon")} />
          ) : null}
        </View>
        <Text className="font-body-semibold text-base text-foreground">{item.title}</Text>
        {item.summary ? (
          <Text className="font-body text-sm text-muted" numberOfLines={2}>
            {item.summary}
          </Text>
        ) : null}
        <View className="flex-row justify-between gap-2">
          <Text className="font-body text-sm text-muted">
            {t("mobile.staff.needsAction.requested", {
              name: item.requestedByName,
              when: relativeFromNow(item.requestedAt, now),
            })}
          </Text>
          {item.amount ? (
            <Text className="font-body-semibold text-sm text-foreground">
              {formatMoney(item.amount)}
            </Text>
          ) : null}
        </View>
      </Card>
    </PressableFeedback>
  );
}
