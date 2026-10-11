import { useMarketingTemplates } from "@academorix/api/react";
import { MARKETING_LOCALES } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { Link, useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import { EmptyNote, ErrorNote, PageHeader, RowsSkeleton } from "../ui";
import { useChannelList, useFormatDateTime, useMayManageMarketing } from "./shared";

/*
 * /marketing/templates — reusable marketing copy (3.3). A row opens the editor drawer
 * (/marketing/templates/:templateId); the languages written (English, Arabic, Russian) are listed.
 */
export function TemplatesView() {
  const t = useT();
  const q = useMarketingTemplates();
  const navigate = useNavigate();
  const mayManage = useMayManageMarketing();
  const channels = useChannelList();
  const when = useFormatDateTime();
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          mayManage ? (
            <Button onPress={() => void navigate("/marketing/templates/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.template.new")}
            </Button>
          ) : null
        }
        description={t("marketing.template.pageDescription")}
        title={t("marketing.template.pageTitle")}
      />
      <Card className="p-0">
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <div className="p-4">
            <RowsSkeleton label={t("marketing.template.loading")} rows={4} />
          </div>
        ) : q.data.items.length === 0 ? (
          <EmptyNote title={t("marketing.template.empty")}>
            {t("marketing.template.emptyHint")}
          </EmptyNote>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <caption className="sr-only">{t("marketing.template.pageTitle")}</caption>
              <thead>
                <tr className="border-b border-separator text-xs text-muted">
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.template.name")}
                  </th>
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.template.channels")}
                  </th>
                  <th className="px-4 py-2 text-start font-medium" scope="col">
                    {t("marketing.content.languages")}
                  </th>
                  <th className="px-4 py-2 text-end font-medium" scope="col">
                    {t("marketing.common.updated")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((tpl) => (
                  <tr key={tpl.id} className="border-b border-separator last:border-b-0">
                    <th className="px-4 py-2.5 text-start font-medium" scope="row">
                      <Link className="text-link" to={`/marketing/templates/${tpl.id}`}>
                        {tpl.name}
                      </Link>
                    </th>
                    <td className="px-4 py-2.5 text-muted">
                      {tpl.channels.length
                        ? channels(tpl.channels)
                        : t("marketing.template.anyChannel")}
                    </td>
                    <td className="px-4 py-2.5 text-muted">
                      {MARKETING_LOCALES.filter((l) => tpl.content.default[l])
                        .map((l) => t(`marketing.locale.${l}`))
                        .join(", ")}
                    </td>
                    <td className="px-4 py-2.5 text-end text-muted">
                      <time dateTime={tpl.updatedAt}>{when(tpl.updatedAt)}</time>
                      <span className="type-small block">{tpl.updatedByName}</span>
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
