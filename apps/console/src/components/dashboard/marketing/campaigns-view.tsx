import type { CampaignSummary } from "@academorix/api";
import { useCampaigns, useMarketingOverview } from "@academorix/api/react";
import { CAMPAIGN_STATES, type CampaignState } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/lib/i18n";

import { ALL } from "../filters";
import { EnumCombobox } from "../pickers";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { PageHeader } from "../ui";
import {
  CampaignStateChip,
  Metric,
  useChannelList,
  useFormatDateTime,
  useFormatNumber,
  useMarketingPolicy,
  useMayManageMarketing,
} from "./shared";

/*
 * /marketing/campaigns — every campaign and single send (2.1): state chip (icon + word),
 * channels, audience, recipients, results summary; the overview counts sit in the header.
 * Rows open /marketing/campaigns/:campaignId; "New campaign" opens the wizard.
 */
export function CampaignsView() {
  const t = useT();
  const navigate = useNavigate();
  const mayManage = useMayManageMarketing();
  const policy = useMarketingPolicy();
  const when = useFormatDateTime(policy.timezone);
  const n = useFormatNumber();
  const channels = useChannelList();
  const [state, setState] = useState<string>(ALL);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const q = useCampaigns({
    ...(state !== ALL ? { state: state as CampaignState } : {}),
    ...(cursor ? { cursor } : {}),
    limit: 30,
  });
  const overview = useMarketingOverview();
  const campaigns = useResource({
    noun: t("marketing.campaign.noun"),
    plural: t("marketing.campaign.plural"),
    module: "M10",
    list: { ...q, data: q.data?.items },
  });
  const columns: readonly ResourceColumn<CampaignSummary>[] = [
    {
      id: "name",
      header: t("marketing.campaign.name"),
      isPrimary: true,
      sortable: true,
      value: (r) => r.name,
      cell: (r) => (
        <>
          <span className="font-semibold">{r.name}</span>
          <span className="type-small block text-muted">
            {r.kind === "single"
              ? t("marketing.campaign.kind.single")
              : t("marketing.campaign.kind.bulk")}{" "}
            · {r.createdByName}
          </span>
        </>
      ),
    },
    {
      id: "state",
      header: t("marketing.campaign.state"),
      sortable: true,
      card: "status",
      value: (r) => t(`marketing.state.${r.state}`),
      cell: (r) => <CampaignStateChip state={r.state} />,
    },
    {
      id: "channels",
      header: t("marketing.wizard.step.channels"),
      card: "subtitle",
      value: (r) => channels(r.channels),
    },
    {
      id: "audience",
      header: t("marketing.wizard.step.audience"),
      card: "field",
      value: (r) => r.audienceLabel,
    },
    {
      id: "recipients",
      header: t("marketing.results.recipients"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.recipients,
      cell: (r) => n(r.recipients),
    },
    {
      id: "results",
      header: t("marketing.campaign.results"),
      align: "end",
      card: "field",
      value: (r) =>
        r.state === "sent" || r.state === "sending" || r.results.sent > 0
          ? t("marketing.campaign.resultsSummary", {
              sent: n(r.results.sent),
              opened: n(r.results.opened),
              clicked: n(r.results.clicked),
            })
          : "—",
    },
    {
      id: "when",
      header: t("marketing.campaign.when"),
      align: "end",
      sortable: true,
      card: "field",
      value: (r) => r.sentAt ?? r.sendAt ?? "",
      cell: (r) => {
        const at = r.sentAt ?? r.sendAt;
        return at ? <time dateTime={at}>{when(at)}</time> : "—";
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          mayManage ? (
            <Button onPress={() => void navigate("/marketing/campaigns/new")}>
              <Plus aria-hidden className="size-4" />
              {t("marketing.campaign.new")}
            </Button>
          ) : null
        }
        description={t("marketing.campaign.pageDescription")}
        title={t("marketing.campaign.pageTitle")}
      />

      {overview.data ? (
        <section
          aria-label={t("marketing.overview.title")}
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          <Metric
            label={t("marketing.overview.scheduled")}
            value={n(overview.data.campaigns.scheduled)}
          />
          <Metric
            label={t("marketing.overview.awaitingApproval")}
            value={n(overview.data.campaigns.awaitingApproval)}
          />
          <Metric
            label={t("marketing.overview.sentThisMonth")}
            value={n(overview.data.campaigns.sentThisMonth)}
          />
        </section>
      ) : null}

      <Card className="gap-0 p-0">
        <div className="flex flex-wrap items-end gap-3 border-b border-separator px-4 py-3">
          <EnumCombobox
            allLabel={t("marketing.campaign.allStates")}
            className="w-56"
            label={t("marketing.campaign.state")}
            options={CAMPAIGN_STATES.map((s) => ({ id: s, label: t(`marketing.state.${s}`) }))}
            value={state}
            onChange={(v) => {
              setState(v ?? ALL);
              setCursor(undefined);
            }}
          />
        </div>
        <ResourceTable
          ariaLabel={t("marketing.campaign.pageTitle")}
          columns={columns}
          csvFilename="marketing-campaigns"
          empty={{
            title: t("marketing.campaign.empty"),
            description: t("marketing.campaign.emptyHint"),
            illustration: "onboarding",
          }}
          getRowId={(r) => r.id}
          initialSort={{ column: "when", direction: "descending" }}
          resource={campaigns}
          selectable={false}
          onView={(r) => void navigate(`/marketing/campaigns/${r.id}`)}
        />
        {q.data?.nextCursor || cursor ? (
          <div className="flex justify-end gap-2 border-t border-separator px-4 py-3">
            {cursor ? (
              <Button size="sm" variant="secondary" onPress={() => setCursor(undefined)}>
                {t("marketing.common.firstPage")}
              </Button>
            ) : null}
            {q.data?.nextCursor ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => setCursor(q.data?.nextCursor ?? undefined)}
              >
                {t("marketing.common.nextPage")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </Card>
    </div>
  );
}
