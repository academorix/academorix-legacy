import type {
  HeatBin,
  HeatCell,
  HeatMetric,
  HeatmapView,
  OversightSession,
  SportKey,
} from "@academorix/oversight-api";
import { useHeatmap } from "@academorix/oversight-api/react";
import { Segment } from "@heroui-pro/react/segment";
import { Slider } from "@heroui/react";
import { useState } from "react";

import { DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { AsOfLine, CountValue, Panel, QueryState, SafetyValue, Stat } from "@/components/kit";
import { LazyOversightMap, type MapCluster, type MapShape } from "@/components/map";
import { ALL, ScopePicker, SportPicker } from "@/components/map-filters";
import { Notice } from "@/components/notice";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";

/*
 * The heat map (design canvas, board CcHeatmap; rules on CcGisRules). One figures layer at a
 * time. Cells, their values and what is hidden all arrive from the server: the grid never gets
 * finer, a hidden cell carries no number, and each month is suppressed by itself.
 */

const METRICS: readonly HeatMetric[] = ["participation", "children", "incidents", "safeguarding"];

/** A legend bin in words: "Under 5", "5 to 10", "40 and over". */
function useBinWords() {
  const { t } = useI18n();
  const { n } = useFmt();
  return (bin: HeatBin) =>
    bin.to === undefined
      ? t("oversight.heat.bin.over", { from: n(bin.from) })
      : bin.from === 0
        ? t("oversight.heat.bin.under", { to: n(bin.to) })
        : t("oversight.heat.bin.range", { from: n(bin.from), to: n(bin.to) });
}

function Legend({ view }: { view: HeatmapView }) {
  const { t } = useI18n();
  const words = useBinWords();
  const last = view.bins.length - 1;
  return (
    <div className="space-y-2 text-xs">
      <p className="font-semibold">{t(`oversight.heat.unit.${view.unit}`)}</p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
        {view.bins.map((bin) => (
          <li key={bin.level} className="flex items-center gap-2">
            {/* Data colours stay Academorix's in every brand; the words carry the meaning. */}
            <span
              aria-hidden
              className="inline-block size-3 rounded-sm bg-(--brand-mark) ring-1 ring-border"
              style={{ opacity: 0.16 + (0.72 * bin.level) / Math.max(1, last) }}
            />
            {words(bin)}
          </li>
        ))}
        {view.metric === "participation" ? (
          <>
            <li className="flex items-center gap-2">
              <span
                aria-hidden
                className="hatch inline-block size-3 rounded-sm border border-dashed border-muted"
              />
              {t("oversight.heat.legend.hidden")}
            </li>
            <li className="flex items-center gap-2">
              <span
                aria-hidden
                className="inline-block size-3 rounded-sm border border-dashed border-muted"
              />
              {t("oversight.heat.legend.noBase")}
            </li>
          </>
        ) : null}
      </ul>
      {view.metric === "participation" ? (
        <p className="text-muted">{t("oversight.heat.legend.empty")}</p>
      ) : null}
    </div>
  );
}

function CellCard({ cell, view }: { cell: HeatCell; view: HeatmapView }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const words = useBinWords();
  const d = cell.detail;
  const bin = view.bins.find((b) => b.level === cell.level);
  return (
    <Panel title={t("oversight.heat.cell.title", { area: names.area(cell.areaId) })}>
      <p className="mb-3 text-xs text-muted">
        <EntityLink entity={{ kind: "area", id: cell.areaId }}>
          {names.area(cell.areaId)}
        </EntityLink>{" "}
        · {t("oversight.heat.cell.size", { km2: n(view.cellKm2) })}
      </p>
      {cell.state === "value" && cell.value !== undefined ? (
        <p className="mb-4">
          <span className="text-4xl leading-none font-semibold">{n(cell.value)}</span>{" "}
          <span className="text-sm text-muted">
            {t(`oversight.heat.unit.${view.unit}`)}
            {bin ? ` · ${words(bin)}` : ""}
          </span>
        </p>
      ) : (
        <div className="mb-4">
          <Notice
            kind="info"
            title={
              cell.state === "noBase"
                ? t("oversight.heat.legend.noBase")
                : cell.state === "secondary"
                  ? t("oversight.heat.cell.secondary")
                  : t("oversight.heat.legend.hidden")
            }
          />
        </div>
      )}
      {d ? (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Stat
              label={t("oversight.heat.cell.athletes")}
              value={<CountValue value={d.athletes} />}
            />
            <Stat
              hint={t("oversight.heat.cell.estimate")}
              label={t("oversight.heat.cell.children")}
              value={n(d.children)}
            />
            <Stat label={t("oversight.heat.cell.branches")} value={n(d.branches)} />
            <Stat
              label={t("oversight.heat.cell.girlsBoys")}
              value={
                <span className="text-lg">
                  <CountValue value={d.girls} /> · <CountValue value={d.boys} />
                </span>
              }
            />
          </div>
          <p className="mt-4 mb-2 text-sm font-semibold">{t("oversight.overview.byAge")}</p>
          <ul className="space-y-1.5 text-sm">
            {d.byAge.map((a) => (
              <li key={a.band} className="flex items-center justify-between gap-3">
                <span className="text-muted">{t(`oversight.age.${a.band}`)}</span>
                <b className="font-semibold">
                  <CountValue value={a.athletes} />
                </b>
              </li>
            ))}
          </ul>
          {d.changePct !== undefined ? (
            <p className="mt-3 text-xs text-muted">
              {t("oversight.heat.cell.change", { pct: d.changePct })}
            </p>
          ) : null}
        </>
      ) : null}
    </Panel>
  );
}

export function HeatView({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { n, month: monthName, date } = useFmt();
  const names = useNames();
  const [metric, setMetric] = useState<HeatMetric>("participation");
  const [showAs, setShowAs] = useState<"cells" | "areas">("cells");
  const [sport, setSport] = useState<SportKey | null>(null);
  const [scope, setScope] = useState(ALL);
  const [month, setMonth] = useState<string | null>(null);
  const [cellId, setCellId] = useState<string | null>(null);

  const common = { ...(scope === ALL ? {} : { scope }), ...(month ? { month } : {}) };
  const sportFilter = metric === "participation" && sport ? { sport } : {};
  const heat = useHeatmap({ metric, showAs, ...common, ...sportFilter });
  // The same layer by area, for the table under the map (and for people who cannot use the map).
  const byArea = useHeatmap({ metric, showAs: "areas", ...common, ...sportFilter });
  const byAreaLayer = metric === "incidents" || metric === "safeguarding";

  const pick = (m: HeatMetric) => {
    setMetric(m);
    // Each layer has its own months: start from its latest.
    setMonth(null);
    setCellId(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="max-w-full overflow-x-auto">
          <Segment
            aria-label={t("oversight.heat.metric.label")}
            selectedKey={metric}
            size="sm"
            onSelectionChange={(key) => pick(key as HeatMetric)}
          >
            {METRICS.map((m) => (
              <Segment.Item key={m} id={m}>
                {t(`oversight.heat.metric.${m}`)}
              </Segment.Item>
            ))}
          </Segment>
        </div>
        {metric === "participation" ? (
          <Segment
            aria-label={t("oversight.heat.showAs.label")}
            selectedKey={showAs}
            size="sm"
            onSelectionChange={(key) => {
              setShowAs(key as "cells" | "areas");
              setCellId(null);
            }}
          >
            <Segment.Item id="cells">{t("oversight.heat.showAs.cells")}</Segment.Item>
            <Segment.Item id="areas">{t("oversight.heat.showAs.areas")}</Segment.Item>
          </Segment>
        ) : null}
        <ScopePicker
          session={session}
          value={scope}
          onChange={(s) => {
            setScope(s);
            setCellId(null);
          }}
        />
        {metric === "participation" ? <SportPicker value={sport} onChange={setSport} /> : null}
      </div>
      <p className="text-xs text-muted">{t("oversight.heat.oneLayer")}</p>

      <QueryState query={heat} rows={8}>
        {(view) => {
          const shapes: MapShape[] = view.cells.map((c) => ({
            id: c.id,
            polygon: c.polygon,
            level: c.state === "value" ? (c.level ?? 0) : c.state === "noBase" ? "empty" : "hidden",
            selected: c.id === cellId,
          }));
          // A layer shown by area has no outlines to fill: its figure sits on each area's centre.
          const clusters: MapCluster[] =
            view.showAs === "areas"
              ? view.areas
                  .filter((a) => a.state === "value" && a.value !== undefined)
                  .map((a) => ({
                    id: a.areaId,
                    name: names.area(a.areaId),
                    at:
                      session.profile.areas.find((x) => x.id === a.areaId)?.centre ??
                      session.profile.map.centre,
                    count: Math.round(a.value ?? 0),
                  }))
              : [];
          const cell = view.cells.find((c) => c.id === cellId);
          const index = view.months.indexOf(view.month);
          return (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                <span>
                  {t(`oversight.heat.headline.${view.metric}`)} · {monthName(view.month)}{" "}
                  {view.month.slice(0, 4)}
                </span>
                <AsOfLine at={view.asOf.at} />
              </div>
              {view.nextMonthOn ? (
                <Notice
                  kind="info"
                  title={t("oversight.heat.behind", {
                    to: date(view.figuresTo),
                    next: date(view.nextMonthOn),
                  })}
                />
              ) : null}
              <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <div className="space-y-3">
                  <div className="h-[32rem]">
                    <LazyOversightMap
                      ariaLabel={t(`oversight.heat.headline.${view.metric}`)}
                      clusters={clusters}
                      levels={view.bins.length}
                      shapes={shapes}
                      view={session.profile.map}
                      onSelect={(kind, id) => {
                        if (kind === "shape") setCellId(id);
                      }}
                    />
                  </div>
                  <Slider
                    aria-label={t("oversight.heat.month")}
                    maxValue={view.months.length - 1}
                    minValue={0}
                    step={1}
                    value={index}
                    onChange={(v) => {
                      const next = view.months[Array.isArray(v) ? (v[0] ?? 0) : v];
                      if (next) setMonth(next);
                    }}
                  >
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-semibold">
                        {monthName(view.month)} {view.month.slice(0, 4)}
                      </span>
                      <span className="text-xs text-muted">{t("oversight.heat.monthNote")}</span>
                    </div>
                    <Slider.Track>
                      <Slider.Fill />
                      <Slider.Thumb />
                    </Slider.Track>
                  </Slider>
                  <Legend view={view} />
                  {view.hidden > 0 ? (
                    <p className="text-xs text-muted">
                      {t("oversight.heat.hidden", { count: view.hidden })}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-4">
                  {cell ? (
                    <CellCard cell={cell} view={view} />
                  ) : byAreaLayer ? null : (
                    <Panel title={t("oversight.heat.cell.pick.title")}>
                      <p className="text-sm text-muted">{t("oversight.heat.cell.pick.body")}</p>
                    </Panel>
                  )}
                  <Panel title={t("oversight.heat.byArea")}>
                    <QueryState query={byArea} rows={4}>
                      {(areas) => (
                        <DataTable
                          caption={t("oversight.heat.byArea")}
                          columns={[
                            {
                              id: "area",
                              header: t("oversight.heat.col.area"),
                              cell: (row) => (
                                <EntityLink entity={{ kind: "area", id: row.areaId }}>
                                  {names.area(row.areaId)}
                                </EntityLink>
                              ),
                            },
                            ...(areas.metric === "safeguarding"
                              ? [
                                  {
                                    id: "concerns",
                                    header: t("oversight.wall.concerns"),
                                    align: "end" as const,
                                    cell: (row: (typeof areas.areas)[number]) =>
                                      row.concerns ? <SafetyValue value={row.concerns} /> : "",
                                  },
                                ]
                              : [
                                  ...(areas.metric === "incidents"
                                    ? [
                                        {
                                          id: "incidents",
                                          header: t("oversight.overview.incidents"),
                                          align: "end" as const,
                                          cell: (row: (typeof areas.areas)[number]) =>
                                            row.incidents ? (
                                              <CountValue value={row.incidents} />
                                            ) : (
                                              ""
                                            ),
                                        },
                                      ]
                                    : []),
                                  {
                                    id: "athletes",
                                    header: t("oversight.overview.kpi.athletes"),
                                    align: "end" as const,
                                    cell: (row: (typeof areas.areas)[number]) =>
                                      row.athletes ? <CountValue value={row.athletes} /> : "",
                                  },
                                  {
                                    id: "value",
                                    header: t(`oversight.heat.unit.${areas.unit}`),
                                    align: "end" as const,
                                    cell: (row: (typeof areas.areas)[number]) =>
                                      row.state === "value" && row.value !== undefined
                                        ? n(row.value)
                                        : t("oversight.privacy.hidden"),
                                  },
                                ]),
                          ]}
                          getRowId={(row) => row.areaId}
                          minWidth={360}
                          rows={areas.areas}
                        />
                      )}
                    </QueryState>
                  </Panel>
                </div>
              </div>
            </>
          );
        }}
      </QueryState>
    </div>
  );
}
