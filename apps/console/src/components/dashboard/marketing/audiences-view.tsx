import { useAudiences } from "@academorix/api/react";
import { Plus } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { Link, useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import { EmptyNote, ErrorNote, PageHeader, RowsSkeleton } from "../ui";
import { useFormatDateTime, useFormatNumber, useMayManageMarketing } from "./shared";

/*
 * /marketing/audiences — saved, named audiences (3.1). A row opens the builder drawer
 * (/marketing/audiences/:audienceId) with live counts; "New audience" opens it empty.
 */
export function AudiencesView() {
  const t = useT();
  const q = useAudiences();
  const navigate = useNavigate();
  const mayManage = useMayManageMarketing();
  const when = useFormatDateTime();
  const n = useFormatNumber();
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          mayManage ? (
            <Button onPress={() => void navigate("/marketing/audiences/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.audience.new")}
            </Button>
          ) : null
        }
        description={t("marketing.audience.pageDescription")}
        title={t("marketing.audience.pageTitle")}
      />
      <Card className="p-0">
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="p-4">
            <RowsSkeleton label={t("marketing.audience.loading")} rows={4} />
          </div>
        ) : q.data.items.length === 0 ? (
          <EmptyNote title={t("marketing.audience.empty")}>
            {t("marketing.audience.emptyHint")}
          </EmptyNote>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <caption className="sr-only">{t("marketing.audience.pageTitle")}</caption>
              <thead>
                <tr className="border-b border-separator text-xs text-muted">
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.audience.name")}
                  </th>
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.audience.filters")}
                  </th>
                  <th className="px-4 py-2 text-end font-medium" scope="col">
                    {t("marketing.audience.lastCount")}
                  </th>
                  <th className="px-4 py-2 text-end font-medium" scope="col">
                    {t("marketing.common.updated")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((a) => (
                  <tr key={a.id} className="border-b border-separator last:border-b-0">
                    <th className="px-4 py-2.5 text-start font-medium" scope="row">
                      <Link className="text-link" to={`/marketing/audiences/${a.id}`}>
                        {a.name}
                      </Link>
                    </th>
                    <td className="px-4 py-2.5 text-muted">{a.description}</td>
                    <td className="px-4 py-2.5 text-end tabular-nums">
                      {a.lastCount === null ? "—" : n(a.lastCount)}
                    </td>
                    <td className="px-4 py-2.5 text-end text-muted">
                      <time dateTime={a.updatedAt}>{when(a.updatedAt)}</time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
