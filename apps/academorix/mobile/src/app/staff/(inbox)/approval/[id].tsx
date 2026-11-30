import { useApprovals, useDecideApprovals } from "@academorix/api/react";
import { Stack, useLocalSearchParams } from "expo-router";
import { CheckCircle } from "lucide-react-native";
import { useState } from "react";
import { Text } from "react-native";

import { InboxDecided, KIND_LABEL, NeedsActionDetail } from "@/src/components/staff/decision-bar";
import { Empty } from "@/src/components/ui/empty";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { useI18n } from "@/src/components/i18n/i18n";
import { approvalItem } from "@/src/functions/needs-action.function";

/**
 * Approval detail sheet (spec 054 Requirement 5): one request, approve or reject with a reason.
 * The decision, its reason and the over-threshold confirm are `DecisionBar`'s, unchanged; an
 * approval settles into the "Approved" state with the success tick before the sheet closes.
 */
export default function ApprovalSheet() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useApprovals();
  const decide = useDecideApprovals();
  const [approved, setApproved] = useState(false);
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
      <Screen onRefresh={() => q.refetch()} testID="staffApproval.sheet">
        {approved ? (
          <InboxDecided title={t("mobile.staff.decide.approved")} />
        ) : (
          <QueryState query={q}>
            {(inbox) => {
              const a = inbox.rows.find((r) => r.id === id);
              if (!a)
                return (
                  <Empty
                    testID="staffApproval.gone"
                    icon={CheckCircle}
                    title={t("mobile.staff.needsAction.gone")}
                    description={t("mobile.staff.needsAction.goneBody")}
                  />
                );
              return (
                <NeedsActionDetail
                  item={approvalItem(a)}
                  kindLabel={t(KIND_LABEL[a.kind])}
                  target={{ kind: "approval", id: a.id }}
                  onDecided={() => setApproved(true)}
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
        )}
      </Screen>
    </>
  );
}
