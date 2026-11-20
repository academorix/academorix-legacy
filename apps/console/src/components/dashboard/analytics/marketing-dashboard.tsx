import { PageState } from "@/components/platform/page-states";
import { useMarketingOverview } from "@academorix/api/react";
import type { CampaignState, DashboardWidgetInstance } from "@academorix/domain";
import { useMemo } from "react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { LifecycleChip, type Lifecycle } from "@/components/platform/status";
import { useI18n } from "@/lib/i18n";

import { useAssistantContext } from "../assistant";
import { formatWeekday } from "../format";
import { DashboardStudio, type DashboardWidget } from "../studio/dashboard-studio";
import { ErrorNote, PageHeader, Panel } from "../ui";
import { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
import { MetricKpi } from "./metric-kpi";

/*
 * Marketing dashboard (R1-44): what is scheduled and waiting for approval, what went out this
 * month, the latest campaigns with how they did, and who may be messaged on each channel. Reads
 * the marketing overview; every tile opens the campaigns. Marketing messages only ever go to
 * people who consented, so the audience figures are consented recipients.
 */

const link = "type-small text-link underline-offset-4 hover:underline";
const CAMPAIGNS = "/marketing/campaigns";

const DEFAULT_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "marketing.kpis", span: 3 },
  { id: "marketing.latest", span: 2 },
  { id: "marketing.channels", span: 1 },
];

/** A campaign's state as the lifecycle chip: the words come from the marketing catalogue. */
const STATE_CHIP: Record<CampaignState, Lifecycle> = {
  draft: "draft",
  awaiting_approval: "pending",
  scheduled: "pending",
  sending: "processing",
  sent: "active",
  cancelled: "archived",
};

export function MarketingDashboard() {
  const { t } = useI18n();
  useAssistantContext({
    kind: "dashboard",
    recordId: null,
    label: t("console.home.marketing.title"),
  });
  const widgets = useMemo<DashboardWidget[]>(
    () => [
      {
        id: "marketing.kpis",
        label: t("console.home.marketing.kpis"),
        permission: "marketing.view",
        render: () => <MarketingKpis />,
      },
      {
        id: "marketing.latest",
        label: t("console.home.marketing.latest"),
        permission: "marketing.view",
        render: () => <LatestCampaigns />,
      },
      {
        id: "marketing.channels",
        label: t("console.home.marketing.channels"),
        permission: "marketing.view",
        render: () => <Channels />,
      },
    ],
    [t],
  );
  return (
    <DashboardStudio
      dashboardId="marketing"
      defaults={DEFAULT_LAYOUT}
      header={(customize) => (
        <PageHeader
          actions={
            <>
              <Link className={link} to={CAMPAIGNS}>
                {t("console.home.marketing.open")}
              </Link>
              {customize}
            </>
          }
          description={formatWeekday(new Date())}
          title={t("console.home.marketing.title")}
        />
      )}
      widgets={widgets}
    />
  );
}

function MarketingKpis() {
  const { t } = useI18n();
  const q = useMarketingOverview();
  const label = t("console.home.marketing.kpis");
  if (q.isError)
    return (
      <Panel title={label}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!q.data) return <KpiStripSkeleton count={3} label={label} />;
  const c = q.data.campaigns;
  return (
    <KpiStrip label={label}>
      <MetricKpi
        href={CAMPAIGNS}
        label={t("console.home.marketing.scheduled")}
        value={c.scheduled}
      />
      <MetricKpi
        href={CAMPAIGNS}
        label={t("console.home.marketing.awaiting")}
        tone={c.awaitingApproval ? "warning" : undefined}
        value={c.awaitingApproval}
      />
      <MetricKpi
        href={CAMPAIGNS}
        label={t("console.home.marketing.sentThisMonth")}
        value={c.sentThisMonth}
      />
    </KpiStrip>
  );
}

function LatestCampaigns() {
  const { t, format } = useI18n();
  const q = useMarketingOverview();
  return (
    <Panel
      action={
        <Link className={link} to={CAMPAIGNS}>
          {t("console.home.marketing.open")}
        </Link>
      }
      bodyClassName="pb-2"
      title={t("console.home.marketing.latest")}
    >
      <PageState error={q.error} isPending={!q.data} onRetry={() => void q.refetch()} rows={3}>
        {q.data ? (
          q.data.latest.length ? (
            <ul className="divide-y divide-separator">
              {q.data.latest.map((c) => {
                const reached = c.results.delivered;
                return (
                  <li key={c.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <Link
                        className="block truncate font-medium underline-offset-4 hover:underline"
                        to={`${CAMPAIGNS}/${c.id}`}
                      >
                        {c.name}
                      </Link>
                      <span className="type-small block truncate text-muted">
                        {t("console.home.marketing.recipients", { count: c.recipients })}
                        {reached
                          ? ` · ${t("console.home.marketing.opened", {
                              rate: format.percent(c.results.opened / reached),
                            })}`
                          : ""}
                      </span>
                    </span>
                    <LifecycleChip
                      label={t.dynamic(`marketing.state.${c.state}`, c.state)}
                      status={STATE_CHIP[c.state]}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              className="py-6"
              title={t("console.home.marketing.noCampaigns")}
              why={t("console.home.marketing.noCampaignsWhy")}
            />
          )
        ) : null}
      </PageState>
    </Panel>
  );
}

function Channels() {
  const { t, format } = useI18n();
  const q = useMarketingOverview();
  return (
    <Panel bodyClassName="pb-2" title={t("console.home.marketing.channels")}>
      <PageState error={q.error} isPending={!q.data} onRetry={() => void q.refetch()}>
        {q.data ? (
          <ul className="divide-y divide-separator">
            {q.data.channels.map((c) => (
              <li key={c.channel} className="flex min-h-11 items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {t.dynamic(`marketing.channel.${c.channel}`, c.channel)}
                  </span>
                  {c.available ? null : (
                    <span className="type-small block truncate text-muted">
                      {c.note ?? t("console.home.marketing.channelOff")}
                    </span>
                  )}
                </span>
                <span className="type-data shrink-0 text-muted">
                  {c.available
                    ? t("console.home.marketing.consented", {
                        formatted: format.number(q.data.consentedRecipients[c.channel] ?? 0),
                      })
                    : t("console.home.notAvailable")}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </PageState>
    </Panel>
  );
}
