import type { CampaignSummary } from "@academorix/api";
import {
  useApi,
  useCampaigns,
  useCancelCampaign,
  useMarketingOverview,
} from "@academorix/api/react";
import { CAMPAIGN_STATES, type CampaignState } from "@academorix/domain";
import { Plus } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { ALL } from "../filters";
import { EnumCombobox } from "../pickers";
import {
  bulkConfirm,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import { PageHeader } from "../ui";
import { problemCount, resultsAttention } from "./campaigns-model";
import { AttentionChip, ResourceKpis, type KpiSpec } from "@/components/platform";
import {
  CampaignStateChip,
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
  // Bulk cancel: the list row carries no version, so each cancel reads the campaign first and
  // sends the version it saw (a change in between answers `aborted`). The server's `can.cancel`
  // decides; drafts, approvals and scheduled sends are the only states that can be cancelled.
  const api = useApi();
  const cancel = useCancelCampaign();
  const cancellable = (r: CampaignSummary) =>
    r.state === "draft" || r.state === "awaiting_approval" || r.state === "scheduled";
  const bulkActions: readonly BulkAction<CampaignSummary>[] = mayManage
    ? [
        {
          id: "cancel",
          label: t("marketing.campaign.bulkCancel"),
          tone: "danger",
          confirm: (picked) =>
            bulkConfirm(
              t,
              t("marketing.campaign.bulkCancel"),
              picked.filter(cancellable).length,
              "danger",
            ),
          onAction: (picked) =>
            runBulk(
              t,
              picked,
              async (r) => {
                const d = await api.campaign(r.id);
                return cancel.mutateAsync({ campaignId: d.id, version: d.version });
              },
              { applies: cancellable },
            ),
        },
      ]
    : [];
  const columns = campaignColumns(t, channels, n, when);

  // Campaign KPIs: recipients reached is computed from loaded rows.
  // The other three figures come from the overview, so they equal the full count.
  const campaignKpis: readonly KpiSpec<CampaignSummary>[] = useMemo(() => {
    const kpis: KpiSpec<CampaignSummary>[] = [
      {
        id: "scheduled",
        label: t("marketing.kpi.campaigns.scheduled"),
        value: () => overview.data?.campaigns.scheduled ?? 0,
      },
      {
        id: "approval",
        label: t("marketing.kpi.campaigns.approval"),
        value: () => overview.data?.campaigns.awaitingApproval ?? 0,
        warn: "warning",
      },
      {
        id: "sent",
        label: t("marketing.kpi.campaigns.sent"),
        value: () => overview.data?.campaigns.sentThisMonth ?? 0,
      },
    ];
    // Add recipients reached only when there is no next page
    if (!q.data?.nextCursor && !cursor) {
      kpis.push({
        id: "recipients",
        label: t("marketing.kpi.campaigns.recipients"),
        value: (rows) =>
          rows.filter((r) => r.state === "sent").reduce((sum, r) => sum + r.recipients, 0),
      });
    }
    return kpis;
  }, [overview.data, q.data?.nextCursor, cursor, t]);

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

      <ResourceKpis
        label={t("marketing.kpi.campaigns.label")}
        rows={overview.data ? (q.data?.items ?? null) : null}
        items={campaignKpis}
      />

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
          bulkActions={bulkActions}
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

/** The campaigns table columns. Module-level: its cells are not components defined during render. */
function campaignColumns(
  t: ReturnType<typeof useT>,
  channels: ReturnType<typeof useChannelList>,
  n: ReturnType<typeof useFormatNumber>,
  when: ReturnType<typeof useFormatDateTime>,
): readonly ResourceColumn<CampaignSummary>[] {
  return [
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
      id: "problems",
      header: t("marketing.campaign.problems"),
      align: "end",
      card: "field",
      value: (r) => problemCount(r.results),
      cell: (r) => {
        const level = resultsAttention(r.results);
        if (!level) return "—";
        return (
          <AttentionChip
            label={t("marketing.campaign.problemsCount", {
              failed: n(r.results.failed),
              skipped: n(r.results.skipped),
            })}
            status={level}
          />
        );
      },
    },
    {
      id: "conversions",
      header: t("marketing.results.conversions"),
      align: "end",
      value: (r) => r.results.conversions,
      cell: (r) => n(r.results.conversions),
    },
    {
      id: "unsubscribed",
      header: t("marketing.results.unsubscribed"),
      align: "end",
      value: (r) => r.results.unsubscribed,
      cell: (r) => n(r.results.unsubscribed),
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
}
