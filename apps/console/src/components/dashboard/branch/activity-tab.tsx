import { HistoryTab } from "@/components/dashboard/audit/history-tab";
import { useT } from "@/components/i18n/i18n";

/* Activity — "branch" is an audit target but not a record type, so the audit history, not ActivityPanel. */
export function ActivityTab({ id }: { id: string }) {
  const t = useT();
  return <HistoryTab id={id} targetType="branch" title={t("console.branch.activity.title")} />;
}
