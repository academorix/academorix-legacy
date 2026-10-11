import type { MarketingTemplateView } from "@academorix/api";
import { useMarketingTemplates } from "@academorix/api/react";
import { MARKETING_LOCALES } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { PageHeader } from "../ui";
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
  const templates = useResource({
    noun: t("marketing.template.noun"),
    plural: t("marketing.template.plural"),
    module: "M10",
    list: { ...q, data: q.data?.items },
  });
  const columns: readonly ResourceColumn<MarketingTemplateView>[] = [
    {
      id: "name",
      header: t("marketing.template.name"),
      isPrimary: true,
      sortable: true,
      value: (r) => r.name,
      cell: (r) => <span className="font-semibold">{r.name}</span>,
    },
    {
      id: "channels",
      header: t("marketing.template.channels"),
      card: "subtitle",
      value: (r) => (r.channels.length ? channels(r.channels) : t("marketing.template.anyChannel")),
    },
    {
      id: "languages",
      header: t("marketing.content.languages"),
      card: "field",
      value: (r) =>
        MARKETING_LOCALES.filter((l) => r.content.default[l])
          .map((l) => t(`marketing.locale.${l}`))
          .join(", "),
    },
    {
      id: "updated",
      header: t("marketing.common.updated"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.updatedAt,
      cell: (r) => (
        <>
          <time dateTime={r.updatedAt}>{when(r.updatedAt)}</time>
          <span className="type-small block text-muted">{r.updatedByName}</span>
        </>
      ),
    },
  ];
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
      <ResourceTable
        ariaLabel={t("marketing.template.pageTitle")}
        columns={columns}
        csvFilename="marketing-templates"
        empty={{
          title: t("marketing.template.empty"),
          description: t("marketing.template.emptyHint"),
          pictogram: "report",
        }}
        getRowId={(r) => r.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={templates}
        selectable={false}
        onView={(r) => void navigate(`/marketing/templates/${r.id}`)}
      />
    </div>
  );
}
