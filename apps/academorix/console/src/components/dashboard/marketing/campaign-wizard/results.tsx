import type { CampaignSendRow } from "@academorix/api";
import { useCampaignResults } from "@academorix/api/react";
import {
  CONVERSION_WINDOW_DAYS,
  MARKETING_CHANNELS,
  type CampaignResults,
  type Id,
  type MarketingChannel,
} from "@academorix/domain";
import { ArrowsRotateRight } from "@gravity-ui/icons";

import { SummaryTable, type SummaryColumn } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { PageState } from "@/components/platform/page-states";
import { KpiStrip } from "#components/dashboard/analytics/kpi-strip";
import { MetricKpi } from "#components/dashboard/analytics/metric-kpi";
import { useChannelLabel, useFormatDateTime, useFormatNumber } from "../shared";

/*
 * Campaign results (2.1 Results, 5.1): sent, delivered, failed, opened, clicked, unsubscribed
 * and conversions (signups / payments within CONVERSION_WINDOW_DAYS of a send, last touch), in
 * total and per channel, plus the latest
 * recipient rows (names only). Refreshes every 30 s while the campaign is sending.
 */

type Measure = Exclude<keyof CampaignResults, "byChannel" | "recipients">;
const MEASURES: readonly Measure[] = [
  "sent",
  "delivered",
  "failed",
  "skipped",
  "opened",
  "clicked",
  "unsubscribed",
  "conversions",
];

export function CampaignResultsPanel({
  campaignId,
  live,
  timeZone,
}: {
  campaignId: Id<"campaign">;
  /** Poll while the campaign is scheduled or sending. */
  live: boolean;
  timeZone?: string;
}) {
  const t = useT();
  const q = useCampaignResults(campaignId, { live });
  return (
    <PageState
      error={q.error}
      isPending={!q.data}
      label={t("marketing.results.loading")}
      onRetry={() => void q.refetch()}
      rows={4}
    >
      {q.data ? <CampaignResultsBody data={q.data} live={live} timeZone={timeZone} /> : null}
    </PageState>
  );
}

type CampaignResultsData = NonNullable<ReturnType<typeof useCampaignResults>["data"]>;

function CampaignResultsBody({
  data,
  live,
  timeZone,
}: {
  data: CampaignResultsData;
  live: boolean;
  timeZone?: string;
}) {
  const t = useT();
  const n = useFormatNumber();
  const channel = useChannelLabel();
  const when = useFormatDateTime(timeZone);
  const r = data.results;
  const polling = live && (data.state === "sending" || data.state === "scheduled");
  const channels = MARKETING_CHANNELS.filter((c) => r.byChannel[c]) as MarketingChannel[];

  return (
    <div className="space-y-5" data-testid="campaign-results">
      <p className="type-small flex flex-wrap items-center gap-1.5 text-muted" aria-live="polite">
        {polling ? <ArrowsRotateRight aria-hidden className="size-3.5" /> : null}
        {polling ? `${t("marketing.results.live")} · ` : ""}
        {t("marketing.results.updated", { time: when(data.updatedAt) })}
      </p>
      <KpiStrip label={t("marketing.results.metricsLabel")}>
        <MetricKpi label={t("marketing.results.recipients")} value={r.recipients} />
        {MEASURES.map((m) => (
          <MetricKpi
            key={m}
            detail={
              m === "conversions"
                ? t("marketing.results.conversionsHint", { days: CONVERSION_WINDOW_DAYS })
                : undefined
            }
            label={t(`marketing.results.${m}`)}
            value={r[m]}
          />
        ))}
      </KpiStrip>

      {data.ab ? (
        <div className="space-y-1" data-testid="campaign-ab-results">
          <p className="type-label text-muted">{t("marketing.ab.results")}</p>
          <p className="type-small" aria-live="polite">
            {data.ab.winner
              ? t("marketing.ab.winnerIs", {
                  key: data.ab.winner.toUpperCase(),
                  metric: t.dynamic(`marketing.ab.metricName.${data.ab.metric}`, data.ab.metric),
                })
              : data.ab.decideAt
                ? t("marketing.ab.decidesAt", { time: when(data.ab.decideAt) })
                : t("marketing.ab.notStarted")}
          </p>
          <SummaryTable
            caption={t("marketing.ab.results")}
            columns={[
              {
                id: "variant",
                header: t("marketing.ab.variantColumn"),
                cell: (v) =>
                  v.key === data.ab!.winner
                    ? `${t("marketing.ab.variant", { key: v.key.toUpperCase() })} · ${t("marketing.ab.winner")}`
                    : t("marketing.ab.variant", { key: v.key.toUpperCase() }),
              },
              {
                id: "recipients",
                header: t("marketing.results.recipients"),
                align: "end",
                cell: (v) => n(v.recipients),
              },
              {
                id: "sent",
                header: t("marketing.results.sent"),
                align: "end",
                cell: (v) => n(v.sent),
              },
              {
                id: "metric",
                header: t.dynamic(`marketing.ab.metricName.${data.ab.metric}`, data.ab.metric),
                align: "end",
                cell: (v) => n(v[data.ab!.metric]),
              },
              {
                id: "rate",
                header: t("marketing.ab.rate"),
                align: "end",
                cell: (v) => t("marketing.ab.percent", { n: Math.round(v.rate * 1000) / 10 }),
              },
            ]}
            getRowId={(v) => v.key}
            minWidth={480}
            rows={data.ab.variants}
          />
        </div>
      ) : null}

      {channels.length ? (
        <div className="space-y-1">
          <p className="type-label text-muted">{t("marketing.results.byChannel")}</p>
          <SummaryTable
            caption={t("marketing.results.byChannel")}
            columns={[
              { id: "channel", header: t("marketing.audience.channel"), cell: (c) => channel(c) },
              ...MEASURES.map((m) => ({
                id: m,
                header: t(`marketing.results.${m}`),
                align: "end" as const,
                cell: (c: (typeof channels)[number]) => n(r.byChannel[c]?.[m] ?? 0),
              })),
            ]}
            getRowId={(c) => c}
            minWidth={640}
            rows={channels}
          />
        </div>
      ) : null}

      {data.recent.length ? (
        <div className="space-y-1">
          <p className="type-label text-muted">{t("marketing.results.recent")}</p>
          <SummaryTable
            caption={t("marketing.results.recent")}
            columns={recentColumns(t, channel, when)}
            getRowId={(row) => row.id}
            minWidth={520}
            rows={data.recent}
          />
        </div>
      ) : (
        <p className="type-small text-muted">{t("marketing.results.noSends")}</p>
      )}
    </div>
  );
}

/** The recent sends table columns. Module-level: its cells are not components defined during render. */
function recentColumns(
  t: ReturnType<typeof useT>,
  channel: ReturnType<typeof useChannelLabel>,
  when: ReturnType<typeof useFormatDateTime>,
): SummaryColumn<CampaignSendRow>[] {
  return [
    {
      id: "recipient",
      header: t("marketing.results.recipient"),
      cell: (row) => row.recipientName,
    },
    {
      id: "channel",
      header: t("marketing.audience.channel"),
      cell: (row) => channel(row.channel),
    },
    {
      id: "status",
      header: t("marketing.results.status"),
      cell: (row) => (
        <>
          {t(`marketing.sendStatus.${row.status}`)}
          {row.reason ? <span className="text-muted"> · {row.reason}</span> : null}
        </>
      ),
    },
    {
      id: "at",
      header: t("marketing.results.at"),
      align: "end",
      cell: (row) => <time dateTime={row.at}>{when(row.at)}</time>,
    },
  ];
}
