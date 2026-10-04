import { useSupportGrantActivity } from "@academorix/api/react";
import { EyeSlash } from "@gravity-ui/icons";
import { Table } from "@heroui/react";

import { EmptyNote, ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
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
  if (entries.length === 0) return <EmptyNote title={t("support.grants.activityEmpty")} />;

  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={t("support.grants.activity")} className="min-w-[560px]">
          <Table.Header>
            <Table.Column isRowHeader>{t("support.console.column.time")}</Table.Column>
            <Table.Column>{t("support.console.column.operator")}</Table.Column>
            <Table.Column>{t("support.console.column.action")}</Table.Column>
            <Table.Column>{t("support.console.column.outcome")}</Table.Column>
          </Table.Header>
          <Table.Body>
            {entries.map((e, i) => (
              <Table.Row key={`${e.at}-${i}`} id={`${e.at}-${i}`}>
                <Table.Cell className="type-data text-sm whitespace-nowrap">
                  {format.dateTime(e.at)}
                </Table.Cell>
                <Table.Cell>
                  <bdi dir="auto">{e.operatorName}</bdi>
                </Table.Cell>
                <Table.Cell>
                  {e.redacted ? (
                    <span className="type-small inline-flex items-center gap-1.5 text-muted">
                      <EyeSlash aria-hidden className="size-3.5" />
                      {t("support.grants.redacted")}
                    </span>
                  ) : (
                    <code className="text-xs break-all" dir="ltr">
                      {e.method} {e.route}
                    </code>
                  )}
                </Table.Cell>
                <Table.Cell className="type-small">{e.outcome ?? "—"}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}
