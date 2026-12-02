import { videoClock } from "@academorix/domain";
import type { VideoMatchView } from "@academorix/api";
import { useMatchIdentities, useVideoEvents } from "@academorix/api/react";
import { Check, CircleExclamation, TriangleDown } from "@gravity-ui/icons";
import { clsx } from "clsx";
import type { ComponentType, SVGProps } from "react";

import { InlineDisclosure, SummaryTable } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { formatNumber } from "../format";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import {
  confirmedGoals,
  involvementRanking,
  overviewTimeline,
  type ConfidenceBand,
  type OverviewTimeline,
} from "./overview-model";
import { SharePanel } from "./share-panel";

/*
 * The Overview tab of the match video page (Vision analytics board 1 of 14): when things happened
 * (events of our side per five minutes, with how sure the video was in each window), who was most
 * involved and how the goals came. Only what the pipeline produces today is drawn, every number
 * with its confidence in words; a panel whose data the pipeline does not make yet is not drawn at
 * all (never a "coming" placeholder). Goals count only once a coach confirmed them.
 */

const pct = (n: number) => formatNumber(n, { style: "percent", maximumFractionDigits: 0 });

const W = 640;
const H = 170;
const PAD = { top: 16, bottom: 20, left: 36, right: 4 };
const SERIES = {
  passes: "var(--chart-1)",
  sprints: "var(--chart-3)",
  changes: "var(--muted)",
} as const;

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const BAND_STYLE: Record<ConfidenceBand, { cell: string; icon: Icon | null }> = {
  high: { cell: "bg-success-soft text-success-soft-foreground", icon: Check },
  medium: { cell: "bg-default text-foreground", icon: Check },
  low: { cell: "bg-warning-soft text-warning-soft-foreground", icon: CircleExclamation },
  none: { cell: "border border-separator text-muted", icon: null },
};

/** `m:ss` for a window edge. */
const edge = (ms: number) => videoClock(ms);

export function OverviewTab({ match }: { match: VideoMatchView }) {
  return (
    <div className="space-y-6">
      <WhenPanel match={match} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <InvolvedPanel match={match} />
        <GoalsPanel match={match} />
      </div>
      <SharePanel match={match} />
    </div>
  );
}

function WhenPanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const q = useVideoEvents(m.id, true);
  const title = t("console.video.analytics.when.title");
  if (q.isPending)
    return (
      <Panel title={title}>
        <RowsSkeleton label={t("console.video.events.loading")} rows={3} />
      </Panel>
    );
  if (q.isError)
    return (
      <Panel title={title}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  const tl = overviewTimeline(
    q.data.events,
    q.data.durationS ?? m.durationS,
    m.confidenceThreshold,
  );
  return (
    <Panel description={t("console.video.analytics.when.help")} title={title}>
      {tl.events === 0 ? (
        <p className="type-small text-muted">{t("console.video.analytics.when.none")}</p>
      ) : (
        <WhenChart floor={m.confidenceThreshold} timeline={tl} />
      )}
    </Panel>
  );
}

function WhenChart({ timeline: tl, floor }: { timeline: OverviewTimeline; floor: number }) {
  const t = useT();
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const top = Math.max(5, Math.ceil(tl.maxTotal / 5) * 5);
  const slot = innerW / tl.buckets.length;
  const bar = Math.max(3, Math.min(22, slot * 0.62));
  const y = (n: number) => PAD.top + innerH - (n / top) * innerH;
  const busiest = tl.busiest;
  const summary = busiest
    ? t("console.video.analytics.when.summary", {
        from: edge(busiest.startMs),
        to: edge(busiest.endMs),
        count: busiest.total,
      })
    : "";
  const legend = [
    { key: "passes", label: t("console.video.events.kind.pass") },
    { key: "sprints", label: t("console.video.events.kind.sprint") },
    { key: "changes", label: t("console.video.events.kind.possession") },
  ] as const;
  const bands: readonly ConfidenceBand[] = ["high", "medium", "low", "none"];
  return (
    <figure className="space-y-3">
      <ul className="type-small flex flex-wrap gap-x-4 gap-y-1 text-muted">
        {legend.map((l) => (
          <li key={l.key} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 rounded-xs"
              style={{ background: SERIES[l.key] }}
            />
            {l.label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <TriangleDown aria-hidden className="size-3" />
          {t("console.video.events.kind.shot")}
        </li>
      </ul>
      {/* Time runs left to right in every language: the chart never mirrors. */}
      <div dir="ltr">
        <svg
          aria-label={`${t("console.video.analytics.when.title")} ${summary}`}
          className="h-auto w-full"
          role="img"
          viewBox={`0 0 ${W} ${H}`}
        >
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line
                stroke="var(--separator)"
                strokeWidth={1}
                x1={PAD.left}
                x2={W - PAD.right}
                y1={y(top * f)}
                y2={y(top * f)}
              />
              <text
                className="fill-(--muted) text-[10px] tabular-nums"
                dominantBaseline="middle"
                textAnchor="end"
                x={PAD.left - 6}
                y={y(top * f)}
              >
                {formatNumber(Math.round(top * f))}
              </text>
            </g>
          ))}
          {tl.buckets.map((b, i) => {
            const x = PAD.left + i * slot + (slot - bar) / 2;
            let acc = 0;
            return (
              <g key={b.index}>
                {(["passes", "sprints", "changes"] as const).map((k) => {
                  const v = b[k];
                  const y0 = y(acc);
                  acc += v;
                  return v > 0 ? (
                    <rect
                      key={k}
                      fill={SERIES[k]}
                      height={Math.max(0, y0 - y(acc))}
                      width={bar}
                      x={x}
                      y={y(acc)}
                    />
                  ) : null;
                })}
                {b.shots > 0 ? (
                  <path
                    d={`M ${x + bar / 2 - 4} ${y(b.total) - 11} h 8 l -4 7 z`}
                    fill="var(--foreground)"
                  />
                ) : null}
                {i % 2 === 0 ? (
                  <text
                    className="fill-(--muted) text-[10px] tabular-nums"
                    textAnchor="middle"
                    x={x + bar / 2}
                    y={H - 6}
                  >
                    {formatNumber(Math.round(b.startMs / 60_000))}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        {/* How sure the video is per window: an icon and a word, never colour alone. */}
        <p className="type-small mt-1 text-muted">{t("console.video.analytics.when.sure")}</p>
        <ol
          className="mt-1 grid gap-1"
          style={{
            gridTemplateColumns: `repeat(${tl.buckets.length}, minmax(0, 1fr))`,
            marginInlineStart: `${(PAD.left / W) * 100}%`,
            marginInlineEnd: `${(PAD.right / W) * 100}%`,
          }}
        >
          {tl.buckets.map((b) => {
            const s = BAND_STYLE[b.band];
            const Icon = s.icon;
            return (
              <li
                key={b.index}
                className={clsx("flex h-6 items-center justify-center rounded-control", s.cell)}
              >
                {Icon ? <Icon aria-hidden className="size-3.5" /> : <span aria-hidden>–</span>}
                <span className="sr-only">
                  {`${edge(b.startMs)}: ${t(`console.video.analytics.band.${b.band}`)}`}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <ul className="type-small flex flex-wrap gap-x-4 gap-y-1 text-muted">
        {bands.map((band) => {
          const s = BAND_STYLE[band];
          const Icon = s.icon;
          return (
            <li key={band} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className={clsx("flex size-5 items-center justify-center rounded-control", s.cell)}
              >
                {Icon ? <Icon className="size-3" /> : "–"}
              </span>
              {t(`console.video.analytics.band.${band}`)}
            </li>
          );
        })}
      </ul>
      {summary ? <figcaption className="type-small text-muted">{summary}</figcaption> : null}
      <InlineDisclosure label={t("console.development.footbar.charts.showTable")}>
        <SummaryTable
          caption={t("console.video.analytics.when.title")}
          className="mt-2"
          columns={[
            {
              id: "window",
              header: t("console.video.analytics.col.window"),
              cell: (b) => `${edge(b.startMs)}–${edge(b.endMs)}`,
            },
            {
              id: "events",
              header: t("console.video.events.title"),
              align: "end",
              cell: (b) => b.total,
            },
            {
              id: "sure",
              header: t("console.video.analytics.col.sure"),
              align: "end",
              cell: (b) =>
                `${t(`console.video.analytics.band.${b.band}`)}${b.confidence === null ? "" : ` ${pct(b.confidence)}`}`,
            },
          ]}
          getRowId={(b) => String(b.index)}
          minWidth={320}
          rows={tl.buckets}
        />
        <p className="type-small mt-2 text-muted">
          {t("console.video.shareHelp", { threshold: pct(floor) })}
        </p>
      </InlineDisclosure>
    </figure>
  );
}

function InvolvedPanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const q = useMatchIdentities(m.id);
  if (!q.data) return null;
  const { rows, total } = involvementRanking(q.data);
  // Involvements are measured only with player stats on: with none, the panel is not drawn.
  if (!rows.length) return null;
  return (
    <Panel
      description={t("console.video.analytics.involved.help", { shown: rows.length, total })}
      title={t("console.video.analytics.involved.title")}
    >
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.trackId}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate font-medium">
                {r.athleteName ??
                  (r.shirtNumber !== null
                    ? t("console.video.shirt", { number: r.shirtNumber })
                    : t("console.video.noNumber"))}
              </span>
              <span className="type-small tabular-nums">
                {formatNumber(r.value)}
                <span
                  className={clsx(
                    "ms-2",
                    r.confidence >= m.confidenceThreshold ? "text-muted" : "text-warning",
                  )}
                >
                  {r.confidence >= m.confidenceThreshold
                    ? pct(r.confidence)
                    : t("console.video.stats.lowShort", { value: pct(r.confidence) })}
                </span>
              </span>
            </div>
            <div aria-hidden className="mt-1 h-1.5 rounded-full bg-default">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.round(r.share * 100)}%`, background: "var(--chart-1)" }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function GoalsPanel({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const q = useVideoEvents(m.id, true);
  if (!q.data) return null;
  const goals = confirmedGoals(q.data.events, q.data.tracks);
  return (
    <Panel
      description={t("console.video.analytics.goals.help")}
      title={t("console.video.analytics.goals.title")}
    >
      {goals.length === 0 ? (
        <p className="type-small text-muted">{t("console.video.analytics.goals.none")}</p>
      ) : (
        <ol className="divide-y divide-separator">
          {goals.map((g) => (
            <li key={g.id} className="flex items-baseline gap-3 py-2">
              <span className="type-small w-12 shrink-0 text-muted tabular-nums">
                {edge(g.tMs)}
              </span>
              <span className="min-w-0 truncate">
                {g.side === "theirs"
                  ? t("console.video.analytics.goals.theirs")
                  : (g.name ??
                    (g.shirtNumber !== null
                      ? t("console.video.shirt", { number: g.shirtNumber })
                      : t("console.video.analytics.goals.ours")))}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
