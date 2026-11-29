import { useCommunityExternalPublications } from "@academorix/api/react";
import { useMemo } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { SummaryTable } from "@/components/platform/summary-table";
import { useI18n, useT } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { summariseSocial, type SocialChannelCount } from "./social-analytics-model";

/*
 * Social analytics: how many posts the academy shared to its public social channels, by
 * channel and by state. Counts only, from the external publications the server already answers
 * (owners / admins; the server decides). Never a post, a text or a person.
 */
export function SocialAnalytics() {
  const t = useT();
  const { format } = useI18n();
  const q = useCommunityExternalPublications();
  const summary = useMemo(() => (q.data ? summariseSocial(q.data) : null), [q.data]);
  const label = t("console.social.analytics.kpis");
  const n = (v: number) => format.number(v);

  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!summary)
    return (
      <>
        <KpiStripSkeleton count={4} label={label} />
        <RowsSkeleton rows={4} />
      </>
    );
  if (summary.total === 0)
    return (
      <EmptyState
        title={t("console.social.analytics.empty")}
        why={t("console.social.analytics.emptyHint")}
      />
    );

  return (
    <>
      <KpiStrip label={label}>
        <MetricKpi label={t("console.social.analytics.total")} value={summary.total} />
        <MetricKpi label={t("console.social.analytics.sent")} value={summary.sent} />
        <MetricKpi
          label={t("console.social.analytics.needsAttention")}
          value={summary.needsAttention}
        />
        <MetricKpi label={t("console.social.analytics.takeDown")} value={summary.takeDown} />
      </KpiStrip>
      <Panel bodyClassName="px-0 pb-0" title={t("console.social.analytics.byChannel")}>
        <SummaryTable<SocialChannelCount>
          caption={t("console.social.analytics.byChannel")}
          columns={[
            {
              id: "channel",
              header: t("console.social.analytics.channel"),
              cell: (c) => c.channelName,
            },
            {
              id: "service",
              header: t("console.social.analytics.service"),
              cell: (c) => c.service,
            },
            {
              id: "total",
              header: t("console.social.analytics.total"),
              align: "end",
              cell: (c) => n(c.total),
            },
            {
              id: "sent",
              header: t("console.social.analytics.sent"),
              align: "end",
              cell: (c) => n(c.sent),
            },
          ]}
          getRowId={(c) => c.channelId}
          rows={summary.byChannel}
        />
      </Panel>
    </>
  );
}
