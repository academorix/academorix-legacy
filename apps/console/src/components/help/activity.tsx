import { EmptyState } from "@/components/platform/empty-state";
import { useSupportGrantActivity } from "@academorix/api/react";
import { EyeSlash } from "@gravity-ui/icons";

import { SummaryTable } from "@/components/platform/summary-table";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { useI18n } from "@/lib/i18n";

/*
 * Support activity for one grant (spec 046, criteria 2.2, 4.3): every recorded operator
 * request — when, who, method + route, outcome. Entries on special-category data are redacted
 * by the server and say so.
 */
export function SupportActivity({ grantId }: { grantId: string }) {
  const { t, format } = useI18n();
  const q = useSupportGrantActivity(grantId);

  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label={t("support.grants.activity")} rows={5} />;

  const { entries } = q.data;
  if (entries.length === 0) return <EmptyState title={t("support.grants.activityEmpty")} />;

  const columns = [
    {
      id: "time",
      header: t("support.console.column.time"),
      cell: (e: (typeof entries)[number]) => (
        <time className="type-data type-small whitespace-nowrap" dateTime={e.at}>
          {format.dateTime(e.at)}
        </time>
      ),
    },
    {
      id: "operator",
      header: t("support.console.column.operator"),
      cell: (e: (typeof entries)[number]) => <bdi dir="auto">{e.operatorName}</bdi>,
    },
    {
      id: "action",
      header: t("support.console.column.action"),
      cell: (e: (typeof entries)[number]) =>
        e.redacted ? (
          <span className="type-small inline-flex items-center gap-1.5 text-muted">
            <EyeSlash aria-hidden className="size-3.5" />
            {t("support.grants.redacted")}
          </span>
        ) : (
          <code className="type-caption break-all" dir="ltr">
            {e.method} {e.route}
          </code>
        ),
    },
    {
      id: "outcome",
      header: t("support.console.column.outcome"),
      cell: (e: (typeof entries)[number]) => <span className="type-small">{e.outcome ?? "—"}</span>,
    },
  ];

  return (
    <SummaryTable
      caption={t("support.grants.activity")}
      columns={columns}
      rows={entries}
      getRowId={(e, i) => `${e.at}-${i}`}
    />
  );
}
