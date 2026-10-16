import { useT } from "@/lib/i18n";
import { HistoryTab } from "@/components/dashboard/audit/history-tab";

/*
 * Activity tab: the branch's audit history. "branch" is an audit target type but not a
 * `RecordType`, so this uses `HistoryTab` directly instead of the records `ActivityPanel`.
 */
export function ActivityTab({ id }: { id: string }) {
  const t = useT();
  return <HistoryTab id={id} targetType="branch" title={t("console.branch.activity.title")} />;
}
