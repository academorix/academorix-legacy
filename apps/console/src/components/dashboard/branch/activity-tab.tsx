import { useT } from "@/lib/i18n";
import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { HistoryTab } from "@/components/dashboard/audit/history-tab";

/*
 * Activity tab — uses ActivityPanel if "branch" exists in RecordType and AuditTargetType,
 * otherwise falls back to HistoryTab with the closest existing target type.
 */

// Note: "branch" exists in AuditTargetType but NOT in RecordType (which only has athlete, team,
// session, document, invoice, order, staff, season). ActivityPanel requires a RecordType,
// so we fall back to HistoryTab with targetType="branch" which IS a valid AuditTargetType.

export function ActivityTab({ id }: { id: string }) {
  const t = useT();

  // "branch" is a valid AuditTargetType but not a RecordType, so we use HistoryTab directly
  return <HistoryTab id={id} targetType="branch" title={t("console.branch.activity.title")} />;
}
