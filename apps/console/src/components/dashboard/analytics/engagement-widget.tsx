import { useEngagementStats } from "@academorix/api/react";

import { useI18n } from "@/components/i18n/i18n";

import { ErrorNote, Panel } from "../ui";
import { useMetricFormat } from "./format";
import { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
import { MetricKpi } from "./metric-kpi";

/*
 * Engagement (ANALYTICS.md section 8): how fast families are answered and read, whether
 * announcements are read, whether guardians open the app and whether notifications arrive. One
 * request (`engagementStats`, `reports.view`); academy-wide, so the scope switcher doesn't narrow
 * it. A figure whose source was unavailable shows "—".
 */

type Duration = (seconds: number | null | undefined) => string | undefined;

/** A median in seconds as "42 s", "18 min", "3 h" or "2 d" — the coarsest unit that reads well. */
function useDuration(): Duration {
  const { t } = useI18n();
  return (seconds) => {
    if (seconds === null || seconds === undefined) return undefined;
    if (seconds < 60)
      return t("console.analytics.engagement.seconds", { value: Math.round(seconds) });
    if (seconds < 3_600)
      return t("console.analytics.engagement.minutes", { value: Math.round(seconds / 60) });
    if (seconds < 86_400)
      return t("console.analytics.engagement.hours", { value: Math.round(seconds / 360) / 10 });
    return t("console.analytics.engagement.days", { value: Math.round(seconds / 8_640) / 10 });
  };
}

const CHANNELS = ["push", "email", "sms", "whatsapp"] as const;
type Channel = (typeof CHANNELS)[number];
const isChannel = (c: string): c is Channel => (CHANNELS as readonly string[]).includes(c);

export function EngagementWidget() {
  const { t } = useI18n();
  const f = useMetricFormat();
  const duration = useDuration();
  const q = useEngagementStats();
  const s = q.data;
  const label = t("console.analytics.engagement.kpis");
  if (q.isError)
    return (
      <Panel title={t("console.analytics.engagement.title")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!s) return <KpiStripSkeleton count={5} label={label} />;
  const channels = s.notificationDelivery.channels.filter((c) => isChannel(c.channel));
  const deliveryDetail = channels
    .map(
      (c) =>
        `${t(`console.analytics.engagement.channel.${c.channel as Channel}`)} ${
          c.rate.value === null ? "—" : f.value(c.rate.value, "percent")
        }`,
    )
    .join(" · ");
  const comparison = t("console.analytics.vsPrev30d");
  return (
    <KpiStrip label={label}>
      <MetricKpi
        comparison={comparison}
        detail={
          s.waitingForReply
            ? t("console.analytics.engagement.waiting", { count: s.waitingForReply })
            : undefined
        }
        display={duration(s.responseTime.value)}
        goodWhen="down"
        href="/communication/messages"
        label={t("console.analytics.engagement.responseTime")}
        previous={s.responseTime.previous}
        value={s.responseTime.value}
      />
      <MetricKpi
        comparison={comparison}
        display={duration(s.messageReadTime.value)}
        goodWhen="down"
        label={t("console.analytics.engagement.readTime")}
        previous={s.messageReadTime.previous}
        value={s.messageReadTime.value}
      />
      <MetricKpi
        comparison={comparison}
        href="/communication/announcements"
        kind="percent"
        label={t("console.analytics.engagement.announcementReads")}
        previous={s.announcementReadRate.previous}
        value={s.announcementReadRate.value}
      />
      <MetricKpi
        comparison={comparison}
        kind="percent"
        label={t("console.analytics.engagement.appActive")}
        previous={s.appActiveFamilies.previous}
        value={s.appActiveFamilies.value}
      />
      <MetricKpi
        comparison={comparison}
        detail={deliveryDetail || undefined}
        href="/communication/announcements"
        kind="percent"
        label={t("console.analytics.engagement.delivery")}
        previous={s.notificationDelivery.overall.rate.previous}
        value={s.notificationDelivery.overall.rate.value}
      />
    </KpiStrip>
  );
}
