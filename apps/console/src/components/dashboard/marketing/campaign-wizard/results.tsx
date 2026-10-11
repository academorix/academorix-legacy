import { useCampaignResults } from "@academorix/api/react";
import {
  CONVERSION_WINDOW_DAYS,
  MARKETING_CHANNELS,
  type CampaignResults,
  type Id,
  type MarketingChannel,
} from "@academorix/domain";
import { ArrowsRotateRight } from "@gravity-ui/icons";

import { useT } from "@/lib/i18n";

import { ErrorNote, RowsSkeleton } from "../../ui";
import { Metric, useChannelLabel, useFormatDateTime, useFormatNumber } from "../shared";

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
  const n = useFormatNumber();
  const channel = useChannelLabel();
  const when = useFormatDateTime(timeZone);
  const q = useCampaignResults(campaignId, { live });
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <RowsSkeleton label={t("marketing.results.loading")} rows={4} />;
  const r = q.data.results;
  const polling = live && (q.data.state === "sending" || q.data.state === "scheduled");
  const channels = MARKETING_CHANNELS.filter((c) => r.byChannel[c]) as MarketingChannel[];

  return (
    <div className="space-y-5" data-testid="campaign-results">
      <p className="type-small flex flex-wrap items-center gap-1.5 text-muted" aria-live="polite">
        {polling ? <ArrowsRotateRight aria-hidden className="size-3.5" /> : null}
        {polling ? `${t("marketing.results.live")} · ` : ""}
        {t("marketing.results.updated", { time: when(q.data.updatedAt) })}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <Metric label={t("marketing.results.recipients")} value={n(r.recipients)} />
        {MEASURES.map((m) => (
          <Metric
            key={m}
            hint={
              m === "conversions"
                ? t("marketing.results.conversionsHint", { days: CONVERSION_WINDOW_DAYS })
                : undefined
            }
            label={t(`marketing.results.${m}`)}
            value={n(r[m])}
          />
        ))}
      </div>

      {channels.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="type-label pb-2 text-start text-muted">
              {t("marketing.results.byChannel")}
            </caption>
            <thead>
              <tr className="border-b border-separator text-xs text-muted">
                <th className="py-1.5 pe-2 text-start font-medium" scope="col">
                  {t("marketing.audience.channel")}
                </th>
                {MEASURES.map((m) => (
                  <th key={m} className="px-2 py-1.5 text-end font-medium" scope="col">
                    {t(`marketing.results.${m}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => (
                <tr key={c} className="border-b border-separator last:border-b-0">
                  <th className="py-1.5 pe-2 text-start font-normal" scope="row">
                    {channel(c)}
                  </th>
                  {MEASURES.map((m) => (
                    <td key={m} className="px-2 py-1.5 text-end tabular-nums">
                      {n(r.byChannel[c]?.[m] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {q.data.recent.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <caption className="type-label pb-2 text-start text-muted">
              {t("marketing.results.recent")}
            </caption>
            <thead>
              <tr className="border-b border-separator text-xs text-muted">
                <th className="py-1.5 pe-2 text-start font-medium" scope="col">
                  {t("marketing.results.recipient")}
                </th>
                <th className="px-2 py-1.5 text-start font-medium" scope="col">
                  {t("marketing.audience.channel")}
                </th>
                <th className="px-2 py-1.5 text-start font-medium" scope="col">
                  {t("marketing.results.status")}
                </th>
                <th className="py-1.5 ps-2 text-end font-medium" scope="col">
                  {t("marketing.results.at")}
                </th>
              </tr>
            </thead>
            <tbody>
              {q.data.recent.map((row) => (
                <tr key={row.id} className="border-b border-separator last:border-b-0">
                  <th className="py-1.5 pe-2 text-start font-normal" scope="row">
                    {row.recipientName}
                  </th>
                  <td className="px-2 py-1.5">{channel(row.channel)}</td>
                  <td className="px-2 py-1.5">
                    {t(`marketing.sendStatus.${row.status}`)}
                    {row.reason ? <span className="text-muted"> · {row.reason}</span> : null}
                  </td>
                  <td className="py-1.5 ps-2 text-end text-muted">
                    <time dateTime={row.at}>{when(row.at)}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="type-small text-muted">{t("marketing.results.noSends")}</p>
      )}
    </div>
  );
}
