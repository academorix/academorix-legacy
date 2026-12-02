import type { VideoMatchView } from "@academorix/api";
import { useFlag, useVideoMatchData, useVideoPassMap } from "@academorix/api/react";
import { clsx } from "clsx";

import { InlineDisclosure, SummaryTable } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { formatNumber } from "../format";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import {
  attacksPositiveX,
  passMapScene,
  passRanking,
  type PassMapScene,
  type PassRankRow,
} from "./pass-map-model";

/*
 * Passing, on the Team tab of the match video page (Vision analytics board 2 of 14, behind
 * `video.passMap`): where each of our players stood when passing, how many passes each made, and
 * who passed most. A player is a circle at the mean of the spots the server placed their passes at
 * (a pass's end spot and receiver are inferred, never measured). Lines between players are drawn
 * only when the pipeline produced a receiver for the passes (`video.analysis.matchData`); until
 * then that panel is not drawn. A player with no confirmed number is grey ("not confirmed yet"),
 * never named; an opponent's pass is only counted. The pitch is a place: it never mirrors, and our
 * side always attacks left to right.
 */

export function PassMapTab({ match: m }: { match: VideoMatchView }) {
  const t = useT();
  const on = useFlag("video.passMap") === true;
  const matchDataOn = useFlag("video.analysis.matchData") === true;
  const map = useVideoPassMap(m.id, {}, on);
  const data = useVideoMatchData(m.id, on && matchDataOn);
  if (!on) return null;
  const title = t("console.video.analytics.pass.title");
  if (map.isPending)
    return (
      <Panel title={title}>
        <RowsSkeleton label={t("console.video.loading")} rows={4} />
      </Panel>
    );
  if (map.isError)
    return (
      <Panel title={title}>
        <ErrorNote error={map.error} onRetry={() => void map.refetch()} />
      </Panel>
    );
  const r = map.data;
  if (r.players.every((p) => p.passes === 0))
    return (
      <Panel title={title}>
        <p className="type-small text-muted">{t("console.video.analytics.pass.none")}</p>
      </Panel>
    );
  const scene = passMapScene(r, data.data?.passEdges ?? null, attacksPositiveX(m.teamSide));
  const ranking = passRanking(r.players);
  const total = r.players.reduce((n, p) => n + p.passes, 0);
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <Panel
        className="lg:col-span-2"
        description={t("console.video.analytics.pass.help")}
        title={title}
      >
        <PassMapFigure scene={scene} />
        <p className="type-small mt-3 text-muted">
          {t("console.video.analytics.pass.notes", {
            unattributed: r.totals.unattributed,
            low: r.totals.lowConfidence,
            unplaced: r.totals.unplaced,
          })}
        </p>
      </Panel>
      <Panel
        description={t("console.video.analytics.passers.help", { count: total })}
        title={t("console.video.analytics.passers.title")}
      >
        <Passers rows={ranking} />
        <InlineDisclosure
          className="mt-3"
          label={t("console.development.footbar.charts.showTable")}
        >
          <SummaryTable
            caption={t("console.video.analytics.passers.title")}
            className="mt-2"
            columns={[
              {
                id: "player",
                header: t("console.video.analytics.col.player"),
                cell: (p) =>
                  p.number === null
                    ? t("console.video.noNumber")
                    : t("console.video.shirt", { number: p.number }),
              },
              {
                id: "passes",
                header: t("console.video.metric.passes"),
                align: "end",
                cell: (p) => p.passes,
              },
            ]}
            getRowId={(p) => p.trackId}
            minWidth={240}
            rows={passRanking(r.players, null)}
          />
        </InlineDisclosure>
      </Panel>
    </div>
  );
}

function Passers({ rows }: { rows: readonly PassRankRow[] }) {
  const t = useT();
  return (
    <ul className="space-y-3">
      {rows.map((p) => (
        <li key={p.trackId}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate font-medium">
              {p.number === null
                ? t("console.video.noNumber")
                : t("console.video.shirt", { number: p.number })}
            </span>
            <span className="type-small tabular-nums">{formatNumber(p.passes)}</span>
          </div>
          <div aria-hidden className="mt-1 h-1.5 rounded-full bg-default">
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.round(p.share * 100)}%`, background: "var(--chart-1)" }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function PassMapFigure({ scene }: { scene: PassMapScene }) {
  const t = useT();
  const { lengthM: L, widthM: W } = scene.pitch;
  const at = new Map(scene.nodes.map((n) => [n.trackId, n]));
  const aria = t("console.video.analytics.pass.label", {
    players: scene.nodes.length,
    lines: scene.lines.length,
  });
  return (
    <figure className="space-y-2">
      {/* A place never mirrors: the pitch stays left to right in Arabic too. */}
      <div dir="ltr">
        <svg
          aria-label={aria}
          className="w-full rounded-surface border border-separator bg-surface-secondary"
          role="img"
          viewBox={`-2 -2 ${L + 4} ${W + 4}`}
        >
          <rect
            className="fill-none stroke-border"
            height={W}
            strokeWidth={0.3}
            width={L}
            x={0}
            y={0}
          />
          <line className="stroke-border" strokeWidth={0.3} x1={L / 2} x2={L / 2} y1={0} y2={W} />
          <circle
            className="fill-none stroke-border"
            cx={L / 2}
            cy={W / 2}
            r={Math.min(9.15, W / 6)}
            strokeWidth={0.3}
          />
          {scene.lines.map((l) => {
            const a = at.get(l.fromTrackId);
            const b = at.get(l.toTrackId);
            return a && b ? (
              <line
                key={`${l.fromTrackId}|${l.toTrackId}`}
                stroke="var(--foreground)"
                strokeLinecap="round"
                strokeOpacity={0.25 + 0.5 * l.weight}
                strokeWidth={0.3 + 1.1 * l.weight}
                x1={a.xM}
                x2={b.xM}
                y1={a.yM}
                y2={b.yM}
              />
            ) : null;
          })}
          {scene.nodes.map((n) => (
            <g key={n.trackId}>
              <circle
                cx={n.xM}
                cy={n.yM}
                fill={n.number === null ? "var(--muted)" : "var(--chart-1)"}
                r={n.r}
                stroke="var(--background)"
                strokeWidth={0.3}
              />
              {n.number === null ? null : (
                <text
                  fill="var(--background)"
                  fontSize={n.r * 1.05}
                  fontWeight={600}
                  textAnchor="middle"
                  x={n.xM}
                  y={n.yM + n.r * 0.36}
                >
                  {n.number}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>
      <figcaption>
        <ul className="type-small flex flex-wrap gap-x-4 gap-y-1 text-muted">
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden
              className={clsx("size-3 rounded-full")}
              style={{ background: "var(--chart-1)" }}
            />
            {t("console.video.analytics.pass.legend")}
          </li>
          {scene.nodes.some((n) => n.number === null) ? (
            <li className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-3 rounded-full"
                style={{ background: "var(--muted)" }}
              />
              {t("console.video.stats.unconfirmed")}
            </li>
          ) : null}
          {scene.lines.length ? (
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="h-0.5 w-4" style={{ background: "var(--foreground)" }} />
              {t("console.video.analytics.pass.lines")}
            </li>
          ) : null}
          <li>{t("console.video.analytics.pass.attack")}</li>
        </ul>
      </figcaption>
    </figure>
  );
}
