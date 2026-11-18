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
import { needsAction, previewText, slaState, type NeedsActionItem } from "@/lib/needs-action";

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

/**
 * One request. `preview` is for a glance surface (Today, a notice): no child's name, document type or
 * free text, only the kind, who asked and when, the SLA word and the amount (`previewText`, F44). The
 * full "Needs action" screen is a deliberate screen and shows everything.
 */
export function NeedsActionRow({
  item,
  now,
  preview = false,
}: {
  item: NeedsActionItem;
  now: Date;
  preview?: boolean;
}) {
  const { t } = useI18n();
  const sla = slaState(item, now);
  const kind = t(item.kind ? KIND_LABEL[item.kind] : "mobile.staff.kind.expense");
  const shown = preview
    ? previewText(item, kind)
    : { title: item.title, subtitle: item.summary ?? "" };
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.staff.needsAction.rowLabel", {
        kind,
        title: shown.title === kind ? t("mobile.staff.needsAction.approvalTitle") : shown.title,
      })}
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
        <Text className="font-body-semibold text-base text-foreground">{shown.title}</Text>
        {shown.subtitle ? (
          <Text className="font-body text-sm text-muted" numberOfLines={2}>
            {shown.subtitle}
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
