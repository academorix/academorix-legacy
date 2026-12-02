import { useDecideExpenses, useExpenses } from "@academorix/api/react";
import type { ExpenseId } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { CheckCircle } from "lucide-react-native";
import { useState } from "react";

import { InboxDecided, NeedsActionDetail } from "@/src/components/staff/decision-bar";
import { InboxExpenseFacts } from "@/src/components/staff/inbox-expense-facts";
import { InboxReceipt } from "@/src/components/staff/inbox-receipt";
import { Empty } from "@/src/components/ui/empty";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { useI18n } from "@/src/components/i18n/i18n";
import { expenseItem } from "@/src/functions/needs-action.function";

/**
 * Expense detail sheet (spec 054 Requirement 5, board MobileStaffToday frame 6): the expense, its
 * receipt as a file reference opened through a signed URL, then approve (confirming over the
 * threshold) or reject. The decision is `DecisionBar`'s, unchanged.
 */
export default function ExpenseSheet() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: ExpenseId }>();
  const q = useExpenses({ status: "submitted" });
  const decide = useDecideExpenses();
  const [approved, setApproved] = useState(false);
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.staff.needsAction.expenseTitle"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.6, 1],
          sheetGrabberVisible: true,
        }}
      />
      <Screen onRefresh={() => q.refetch()} testID="staffExpense.sheet">
        {approved ? (
          <InboxDecided title={t("mobile.staff.decide.approved")} />
        ) : (
          <QueryState query={q} title={t("mobile.queryState.title.expense")}>
            {(rows) => {
              const e = rows.find((r) => r.id === id);
              if (!e)
                return (
                  <Empty
                    testID="staffExpense.gone"
                    icon={CheckCircle}
                    title={t("mobile.staff.needsAction.gone")}
                    description={t("mobile.staff.needsAction.goneBody")}
                  />
                );
              return (
                <NeedsActionDetail
                  item={expenseItem(e)}
                  kindLabel={t("mobile.staff.kind.expense")}
                  target={{ kind: "expense", id: e.id }}
                  onDecided={() => setApproved(true)}
                  decide={(approve, note) =>
                    decide.mutateAsync({ expenseIds: [e.id], approve, note: note || undefined })
                  }
                  after={<InboxReceipt receipt={e.receipt} />}
                >
                  <InboxExpenseFacts expense={e} />
                </NeedsActionDetail>
              );
            }}
          </QueryState>
        )}
      </Screen>
    </>
  );
}
