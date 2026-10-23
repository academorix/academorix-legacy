import { useDecideExpenses, useExpenses } from "@academorix/api/react";
import type { ExpenseId } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { CheckCircle } from "lucide-react-native";
import { Text } from "react-native";

import { NeedsActionDetail } from "@/components/staff/decision-bar";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { expenseItem } from "@/lib/needs-action";

/** Expense detail sheet (spec 054 Requirement 5): approve (confirming over the threshold) or reject. */
export default function ExpenseSheet() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: ExpenseId }>();
  const q = useExpenses({ status: "submitted" });
  const decide = useDecideExpenses();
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
      <Screen onRefresh={() => q.refetch()}>
        <QueryState query={q}>
          {(rows) => {
            const e = rows.find((r) => r.id === id);
            if (!e) return <Empty icon={CheckCircle} title={t("mobile.staff.needsAction.gone")} />;
            return (
              <NeedsActionDetail
                item={expenseItem(e)}
                kindLabel={t("mobile.staff.kind.expense")}
                target={{ kind: "expense", id: e.id }}
                decide={(approve, note) =>
                  decide.mutateAsync({ expenseIds: [e.id], approve, note: note || undefined })
                }
              >
                <Text className="font-body text-sm text-muted">
                  {t("mobile.staff.needsAction.expenseMeta", {
                    branch: e.branch.name,
                    date: shortDate(e.incurredOn),
                  })}
                </Text>
              </NeedsActionDetail>
            );
          }}
        </QueryState>
      </Screen>
    </>
  );
}
