import { useApprovals, useDecideApprovals } from "@academorix/api/react";
import { Stack, useLocalSearchParams } from "expo-router";
import { CheckCircle } from "lucide-react-native";
import { Text } from "react-native";

import { KIND_LABEL, NeedsActionDetail } from "@/components/staff/decision-bar";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";
import { approvalItem } from "@/lib/needs-action";

/** Approval detail sheet (spec 054 Requirement 5): one request, approve or reject with a reason. */
export default function ApprovalSheet() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useApprovals();
  const decide = useDecideApprovals();
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.staff.needsAction.approvalTitle"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.6, 1],
          sheetGrabberVisible: true,
        }}
      />
      <Screen onRefresh={() => q.refetch()}>
        <QueryState query={q}>
          {(inbox) => {
            const a = inbox.rows.find((r) => r.id === id);
            if (!a) return <Empty icon={CheckCircle} title={t("mobile.staff.needsAction.gone")} />;
            return (
              <NeedsActionDetail
                item={approvalItem(a)}
                kindLabel={t(KIND_LABEL[a.kind])}
                target={{ kind: "approval", id: a.id }}
                decide={(approve, note) =>
                  decide.mutateAsync({ approvalIds: [a.id], approve, note: note || null })
                }
              >
                {a.athlete ? (
                  <Text className="font-body text-sm text-muted">{a.athlete.name}</Text>
                ) : null}
              </NeedsActionDetail>
            );
          }}
        </QueryState>
      </Screen>
    </>
  );
}
