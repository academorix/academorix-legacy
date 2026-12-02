import { videoMetricDisplay, type VideoMetricKey } from "@academorix/domain";
import type { VideoHeatmapView, VideoIdentities, VideoIdentityView } from "@academorix/api";

import { AiMark } from "@/components/platform/ai-mark";
import { useT } from "@/components/i18n/i18n";

import { formatNumber } from "../format";
import { Panel } from "../ui";

/*
 * Player stats from the match video (`video.analysis.playerStats`, AI scope wave 2): minutes on
 * the pitch, distance, sprints, top speed, involvements and a heat map per player of our side.
 * Every number keeps its confidence in words; a low one says it is not shared. The heat map is
 * brand-token cells whose strength follows the share of time, and its label says in words where
 * the player spent most time (colour is never the only signal). Shown only while the server says
 * the flag is on (`playerStats`); the numbers are the server's.
 */

const STAT_ORDER: readonly VideoMetricKey[] = [
  "minutes_on_pitch",
  "distance_m",
  "sprints",
  "top_speed_mps",
  "involvements",
];

const pct = (n: number) => formatNumber(n, { style: "percent", maximumFractionDigits: 0 });

export function PlayerStatsPanel({ data }: { data: VideoIdentities }) {
  const t = useT();
  if (!data.playerStats) return null;
  const ours = data.identities.filter((x) => x.ours && x.role !== "referee");
  if (!ours.length) return null;
  return (
    <Panel
      bodyClassName="px-0 pb-0"
      description={t("console.video.stats.help")}
      title={t("console.video.stats.title")}
    >
      <ul>
        {ours.map((x) => (
          <PlayerStatsRow key={x.trackId} identity={x} />
        ))}
      </ul>
    </Panel>
  );
}

function PlayerStatsRow({ identity: x }: { identity: VideoIdentityView }) {
  const t = useT();
  const byKey = new Map(x.metrics.map((m) => [m.metric, m]));
  const who = x.athleteName
    ? x.athleteName
    : x.shirtNumber !== null
      ? t("console.video.shirt", { number: x.shirtNumber })
      : t("console.video.noNumber");
  return (
    <li className="border-t border-separator px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-medium">
            {who}
            {!x.confirmed ? (
              <span className="type-small ms-2 font-normal text-muted">
                {t("console.video.stats.unconfirmed")}
              </span>
            ) : null}
          </p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
            {STAT_ORDER.map((k) => {
              const m = byKey.get(k);
              const d = m ? videoMetricDisplay(k, m.value) : null;
              return (
                <div key={k} className="min-w-0">
                  <dt className="type-small text-muted">{t(`console.video.metric.${k}`)}</dt>
                  <dd className="font-medium tabular-nums">
                    {m && d ? (
                      <>
                        {formatNumber(d.value, { maximumFractionDigits: d.decimals })}
                        {d.unit === "count" ? "" : ` ${t(`console.video.unit.${d.unit}`)}`}
                        <span
                          className={`type-small ms-1 font-normal ${m.confident ? "text-muted" : "text-warning"}`}
                        >
                          {m.confident
                            ? pct(m.confidence)
                            : t("console.video.stats.lowShort", { value: pct(m.confidence) })}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
        {x.heatmap ? <Heatmap map={x.heatmap} /> : null}
      </div>
    </li>
  );
}

/** Where in the grid most of the time went, in words (thirds along the length and the width). */
function useZoneWords(map: VideoHeatmapView): string {
  const t = useT();
  let best = 0;
  for (let i = 1; i < map.cells.length; i++) if (map.cells[i]! > map.cells[best]!) best = i;
  const col = best % map.cols;
  const row = Math.floor(best / map.cols);
  const third = (i: number, n: number) => (i < n / 3 ? 0 : i < (2 * n) / 3 ? 1 : 2);
  const along = (["defensive", "middle", "attacking"] as const)[third(col, map.cols)];
  const across = (["far", "centre", "near"] as const)[third(row, map.rows)];
  return t("console.video.stats.heatmapLabel", {
    along: t(`console.video.stats.third.${along}`),
    across: t(`console.video.stats.side.${across}`),
    share: pct((map.cells[best] ?? 0) / 1000),
  });
}

export function Heatmap({ map }: { map: VideoHeatmapView }) {
  const label = useZoneWords(map);
  const max = Math.max(1, ...map.cells);
  return (
    <figure className="w-full max-w-56 shrink-0 space-y-1">
      <div
        aria-label={label}
        className="grid aspect-[3/2] w-full overflow-hidden rounded-surface border border-separator bg-surface-secondary"
        role="img"
        style={{ gridTemplateColumns: `repeat(${map.cols}, minmax(0, 1fr))` }}
      >
        {map.cells.map((c, i) => (
          <span
            key={i}
            aria-hidden
            className="bg-accent"
            style={{ opacity: c === 0 ? 0 : 0.15 + 0.85 * (c / max) }}
          />
        ))}
      </div>
      <figcaption className="type-small flex items-center gap-1 text-muted">
        <AiMark size={12} />
        {label}
      </figcaption>
    </figure>
  );
}
