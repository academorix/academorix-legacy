import { useApprovals, useExpenses } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { useNow } from "@/src/components/coach/use-now";
import { KIND_LABEL } from "@/src/components/staff/decision-bar";
import { InboxKindTile } from "@/src/components/staff/inbox-kind-tile";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { QueryPending } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { relativeFromNow } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import {
  needsAction,
  previewText,
  slaState,
  type NeedsActionItem,
} from "@/src/functions/needs-action.function";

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

/**
 * The Inbox "Needs action" list (spec 054 D6): oldest first, SLA word on each row, tap for the
 * sheet. `limit` shows only the first few (the Today and Inbox previews). Rows arrive in order.
 * Nothing here decides anything: the sheet asks the server's `can` flags.
 */
export function NeedsActionList({
  data,
  limit,
  compact = false,
}: {
  data: ReturnType<typeof useNeedsAction>;
  limit?: number;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const now = useNow(60_000);
  if (data.loading) return <QueryPending query={data.queries} />;
  if (!data.items.length)
    return (
      <Empty
        testID="staffInbox.needsAction.empty"
        compact={compact}
        illustration="empty-inbox"
        title={t("mobile.staff.needsAction.empty")}
        description={t("mobile.staff.needsAction.emptyBody")}
      />
    );
  const shown = limit ? data.items.slice(0, limit) : data.items;
  return (
    <View className="gap-3" testID="staffInbox.needsAction.list">
      {shown.map((i, n) => (
        <Rise key={`${i.type}:${i.id}`} index={n}>
          <NeedsActionRow item={i} now={now} preview={compact} />
        </Rise>
      ))}
    </View>
  );
}

/**
 * One request: the academy's accent stripe (a request belongs to the academy, not to a
 * programme), the kind's pictogram, the title and what is asked, the SLA as a word and an icon,
 * and under the row who asked and the amount (integer minor units through `formatMoney`).
 */
export function NeedsActionRow({
  item,
  now,
  preview = false,
}: {
  item: NeedsActionItem;
  now: Date;
  /** The Today and Inbox previews: no child's name, document type or free text (`previewText`, F44). */
  preview?: boolean;
}) {
  const { t } = useI18n();
  const sla = slaState(item, now);
  const kind = t(item.kind ? KIND_LABEL[item.kind] : "mobile.staff.kind.expense");
  const shown = preview
    ? previewText(item, kind)
    : { title: item.title, subtitle: item.summary || kind };
  return (
    <StripeRow
      testID={`staffInbox.needsAction.${item.type}.${item.id}`}
      title={shown.title}
      subtitle={shown.subtitle}
      subtitleLines={2}
      accessibilityLabel={t("mobile.staff.needsAction.rowLabel", {
        kind,
        // A kind-only preview has no title of its own: "Document: Request", not "Document: Document".
        title: shown.title === kind ? t("mobile.staff.needsAction.approvalTitle") : shown.title,
      })}
      onPress={() => router.push(needsActionHref(item))}
      leading={<InboxKindTile kind={item.kind} />}
      trailing={
        <View className="flex-row items-center gap-2">
          {sla === "overdue" ? (
            <Pill tone="danger" label={t("mobile.staff.needsAction.overdue")} />
          ) : sla === "due_soon" ? (
            <Pill tone="warning" label={t("mobile.staff.needsAction.dueSoon")} />
          ) : null}
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </View>
      }
      footer={
        <View className="flex-row items-center justify-between gap-2">
          <Text numberOfLines={1} className="flex-1 font-body text-sm text-muted">
            {`${kind} · ${t("mobile.staff.needsAction.requested", {
              name: item.requestedByName,
              when: relativeFromNow(item.requestedAt, now),
            })}`}
          </Text>
          {item.amount ? (
            <Text className="font-body-semibold text-sm text-foreground">
              {formatMoney(item.amount)}
            </Text>
          ) : null}
        </View>
      }
    />
  );
}
