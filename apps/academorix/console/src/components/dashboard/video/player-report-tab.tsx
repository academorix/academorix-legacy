import { videoMetricDisplay, type VideoMetricKey } from "@academorix/domain";
import type { VideoIdentities, VideoIdentityView, VideoMatchView } from "@academorix/api";
import { useMatchIdentities } from "@academorix/api/react";
import { CircleCheck, CircleExclamation, ShieldCheck } from "@gravity-ui/icons";
import { Chip, ListBox } from "@heroui/react";
import { useState } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { useT, useTn } from "@/components/i18n/i18n";

import { formatNumber } from "../format";
import { DetailSkeleton, ErrorNote, Panel } from "../ui";
import { confidenceBand } from "./overview-model";
import {
  REPORT_BALL,
  REPORT_NUMBERS,
  reportNumbers,
  reportRoster,
  shareSplit,
  type ReportNumber,
  type RosterEntry,
} from "./player-report-model";
import { Heatmap } from "./player-stats";

/*
 * The Players tab of the match video page (Vision analytics board 7 of 14): one player's match for
 * the coach, every number with its confidence in words and whether it reaches the family when you
 * share. Only players you confirmed on Who is who (and who have video analysis consent) can be
 * read; the others wait there, and a player without consent is only a count, never a name. A
 * family sees only its own child, and only numbers at or above the match's confidence floor: the
 * server decides, this page shows its answer. Sharing itself stays on Overview ("Review and share").
 */

const pct = (n: number) => formatNumber(n, { style: "percent", maximumFractionDigits: 0 });

export function PlayerReportTab({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const q = useMatchIdentities(m.id);
  const [picked, setPicked] = useState<string | null>(null);
  if (q.isError)
    return (
      <Panel title={t("console.video.analytics.tab.players")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (q.isPending) return <DetailSkeleton label={t("console.video.loading")} rows={5} />;
  const d = q.data;
  const roster = reportRoster(d);
  if (!roster.readable.length)
    return (
      <EmptyState
        title={t("console.video.analytics.report.none")}
        why={t("console.video.identitiesHelp")}
      />
    );
  const current = roster.readable.find((x) => x.trackId === picked) ?? roster.readable[0]!;
  const identity = d.identities.find((x) => x.trackId === current.trackId);
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <Panel title={t("console.video.analytics.tab.players")} bodyClassName="px-2 pb-2">
        <ListBox
          aria-label={t("console.video.analytics.report.pick")}
          selectedKeys={[current.trackId]}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const k = [...keys][0];
            if (k !== undefined) setPicked(String(k));
          }}
        >
          {roster.readable.map((x) => (
            <ListBox.Item key={x.trackId} id={x.trackId} textValue={nameOf(x, t)}>
              <span className="flex w-full items-baseline justify-between gap-2">
                <span className="min-w-0 truncate">{nameOf(x, t)}</span>
                {x.minutes !== null ? (
                  <span className="type-small shrink-0 text-muted tabular-nums">
                    {formatNumber(Math.round(x.minutes))} {t("console.video.unit.min")}
                  </span>
                ) : null}
              </span>
            </ListBox.Item>
          ))}
        </ListBox>
        {roster.toConfirm.length || roster.notConsented ? (
          <div className="type-small mt-3 space-y-1 px-2 text-muted">
            {roster.toConfirm.length ? (
              <p>
                {t("console.video.analytics.report.toConfirm", { count: roster.toConfirm.length })}
              </p>
            ) : null}
            {roster.notConsented ? (
              <p>{t("console.video.notConsented", { count: roster.notConsented })}</p>
            ) : null}
          </div>
        ) : null}
      </Panel>
      {identity ? <Report data={d} entry={current} identity={identity} match={m} /> : null}
    </div>
  );
}

function nameOf(x: RosterEntry, t: ReturnType<typeof useT>): string {
  return (
    x.athleteName ??
    (x.shirtNumber !== null
      ? t("console.video.shirt", { number: x.shirtNumber })
      : t("console.video.noNumber"))
  );
}

function Report({
  entry,
  identity,
  match: m,
}: {
  data: VideoIdentities;
  entry: RosterEntry;
  identity: VideoIdentityView;
  match: VideoMatchView;
}) {
  const t = useT();
  const tn = useTn();
  const numbers = reportNumbers(identity.metrics, REPORT_NUMBERS);
  const ball = reportNumbers(identity.metrics, REPORT_BALL);
  const split = shareSplit([...numbers, ...ball]);
  return (
    <div className="min-w-0 space-y-6">
      <Panel
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Chip color="success" size="sm" variant="soft">
              <CircleCheck aria-hidden className="size-3.5" />
              <Chip.Label>{t("console.video.confirmed")}</Chip.Label>
            </Chip>
            <Chip size="sm" variant="soft">
              <ShieldCheck aria-hidden className="size-3.5" />
              <Chip.Label>{tn("console.video.analytics.report.consent")}</Chip.Label>
            </Chip>
          </div>
        }
        description={
          entry.shirtNumber !== null
            ? t("console.video.shirt", { number: entry.shirtNumber })
            : t("console.video.noNumber")
        }
        title={nameOf(entry, t)}
      >
        <p className="type-small text-muted">
          {t("console.video.analytics.report.share", {
            shared: split.shared,
            held: split.held,
            threshold: pct(m.confidenceThreshold),
          })}
        </p>
      </Panel>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {identity.heatmap ? (
          <Panel
            description={t("console.video.analytics.report.where.help")}
            title={t("console.video.analytics.report.where.title")}
          >
            <Heatmap map={identity.heatmap} />
          </Panel>
        ) : null}
        <NumbersPanel
          floor={m.confidenceThreshold}
          help={t("console.video.analytics.report.numbers.help")}
          numbers={numbers}
          title={t("console.video.analytics.report.numbers.title")}
        />
        <NumbersPanel
          floor={m.confidenceThreshold}
          help={t("console.video.analytics.report.ball.help")}
          numbers={ball}
          title={t("console.video.analytics.report.ball.title")}
        />
      </div>
    </div>
  );
}

function NumbersPanel({
  title,
  help,
  numbers,
  floor,
}: {
  title: string;
  help: string;
  numbers: readonly ReportNumber[];
  floor: number;
}) {
  const t = useT();
  // A group the video measured nothing in is not drawn: no empty panel, no zero.
  if (!numbers.length) return null;
  return (
    <Panel description={help} title={title}>
      <dl className="divide-y divide-separator">
        {numbers.map((n) => {
          const d = videoMetricDisplay(n.metric, n.value);
          const band = confidenceBand(n.confidence, floor);
          const Icon = n.shared ? CircleCheck : CircleExclamation;
          return (
            <div
              key={n.metric}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
            >
              <dt className="text-muted">
                {t(`console.video.metric.${n.metric as VideoMetricKey}`)}
              </dt>
              <dd className="flex flex-wrap items-baseline gap-x-3 font-medium tabular-nums">
                <span>
                  {formatNumber(d.value, { maximumFractionDigits: d.decimals })}
                  {d.unit === "count" ? "" : ` ${t(`console.video.unit.${d.unit}`)}`}
                </span>
                <span className="type-small font-normal text-muted">
                  {t(`console.video.analytics.band.${band}`)} {pct(n.confidence)}
                </span>
                <span className="type-small flex items-center gap-1 font-normal">
                  <Icon
                    aria-hidden
                    className={n.shared ? "size-3.5 text-success" : "size-3.5 text-warning"}
                  />
                  {n.shared
                    ? t("console.video.analytics.report.shared")
                    : t("console.video.analytics.report.held")}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
    </Panel>
  );
}
