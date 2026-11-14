import type {
  HeatAreaRow,
  HeatBin,
  HeatCell,
  HeatMetric,
  HeatmapView,
  OversightSession,
  SportKey,
} from "@academorix/oversight-api";
import { useHeatmap } from "@academorix/oversight-api/react";
import { Segment } from "@heroui-pro/react/segment";
import { Button, Disclosure, Slider } from "@heroui/react";
import { useState } from "react";

import { type Column, DataTable } from "@/components/data-table";
import { EntityLink } from "@/components/entity-link";
import { AsOfLine, CountValue, Panel, QueryState, SafetyValue, Stat } from "@/components/kit";
import { heatStrength, LazyOversightMap, type MapCluster, type MapShape } from "@/components/map";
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
              style={{ opacity: heatStrength(bin.level, view.bins.length) }}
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

/** A figure of a layer as it is printed: a rate keeps one decimal, a count is a whole number. */
function useFigure() {
  const { n, per } = useFmt();
  return (value: number, unit: HeatmapView["unit"]) => (unit === "count" ? n(value) : per(value));
}

/** Why a cell shows no number, in words. */
function useHiddenWords() {
  const { t } = useI18n();
  return (state: HeatCell["state"]) =>
    state === "noBase"
      ? t("oversight.heat.legend.noBase")
      : state === "secondary"
        ? t("oversight.heat.cell.secondary")
        : t("oversight.heat.legend.hidden");
}

function CellCard({ cell, index, view }: { cell: HeatCell; index: number; view: HeatmapView }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const words = useBinWords();
  const figure = useFigure();
  const hiddenWords = useHiddenWords();
  const d = cell.detail;
  const bin = view.bins.find((b) => b.level === cell.level);
  return (
    <Panel title={t("oversight.heat.cell.title", { index, name: names.area(cell.areaId) })}>
      <p className="mb-3 text-xs text-muted">
        <EntityLink entity={{ kind: "area", id: cell.areaId }}>
          {names.area(cell.areaId)}
        </EntityLink>{" "}
        · {t("oversight.heat.cell.size", { km2: n(view.cellKm2) })}
      </p>
      {cell.state === "value" && cell.value !== undefined ? (
        <p className="mb-4">
          <span className="text-4xl leading-none font-semibold">
            {figure(cell.value, view.unit)}
          </span>{" "}
          <span className="text-sm text-muted">
            {t(`oversight.heat.unit.${view.unit}`)}
            {bin ? ` · ${words(bin)}` : ""}
          </span>
        </p>
      ) : (
        <div className="mb-4">
          <Notice kind="info" title={hiddenWords(cell.state)} />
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

/** A cell's figure as it is printed, or null when the server sent no number for it. */
function useCellFigure() {
  const figure = useFigure();
  return (cell: HeatCell, unit: HeatmapView["unit"]) =>
    cell.state === "value" && cell.value !== undefined ? figure(cell.value, unit) : null;
}

/**
 * A cell's row: one button with the cell's name and its figure, which opens the card. Its name
 * says the cell, its area and the figure (or why there is none), so the row reads whole.
 */
function CellRow({
  cell,
  index,
  view,
  selected,
  onPick,
}: {
  cell: HeatCell;
  index: number;
  view: HeatmapView;
  selected: boolean;
  onPick: (id: string) => void;
}) {
  const { t } = useI18n();
  const names = useNames();
  const cellFigure = useCellFigure();
  const hiddenWords = useHiddenWords();
  const value = cellFigure(cell, view.unit);
  return (
    <Button
      fullWidth
      aria-label={t("oversight.heat.cells.open", {
        index,
        name: names.area(cell.areaId),
        figure:
          value === null
            ? hiddenWords(cell.state)
            : view.metric === "children"
              ? t("oversight.heat.figure.children", { value })
              : t("oversight.heat.figure.participation", { value }),
      })}
      aria-pressed={selected}
      className="h-auto min-h-11 justify-between gap-3 rounded-sm px-2 py-2 text-start font-normal whitespace-normal"
      variant={selected ? "secondary" : "ghost"}
      onPress={() => onPick(cell.id)}
    >
      <span className="shrink-0 font-medium whitespace-nowrap">
        {t("oversight.heat.cells.name", { index })}
      </span>
      {value === null ? (
        <span className="text-end text-xs text-muted">{hiddenWords(cell.state)}</span>
      ) : (
        <span className="font-semibold" dir="ltr">
          {value}
        </span>
      )}
    </Button>
  );
}

/**
 * The cells without the map: each area opens to a list of its cells, and each row is a button
 * that opens the same card a press on the map does. A keyboard, a screen reader and a map that
 * did not load all reach every figure this way. A list of buttons, not the table: the table keeps
 * the keyboard on its cells, so a button inside one is never reached with Tab.
 */
function CellsPanel({
  view,
  cellId,
  onPick,
}: {
  view: HeatmapView;
  cellId: string | null;
  onPick: (id: string) => void;
}) {
  const { t } = useI18n();
  const names = useNames();
  const groups: { areaId: string; cells: HeatCell[] }[] = [];
  for (const cell of view.cells) {
    const group = groups.find((g) => g.areaId === cell.areaId);
    if (group) group.cells.push(cell);
    else groups.push({ areaId: cell.areaId, cells: [cell] });
  }
  return (
    <Panel title={t("oversight.heat.cells.title")}>
      <p className="mb-3 text-xs text-muted">{t("oversight.heat.cells.note")}</p>
      <div className="space-y-2">
        {groups.map((group) => (
          <Disclosure
            key={group.areaId}
            className="rounded-lg border border-separator"
            defaultExpanded={group.cells.some((c) => c.id === cellId)}
          >
            <Disclosure.Heading>
              <Disclosure.Trigger className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm font-semibold">
                <Disclosure.Indicator className="ms-0 shrink-0" />
                {t("oversight.heat.cells.area", {
                  name: names.area(group.areaId),
                  count: group.cells.length,
                })}
              </Disclosure.Trigger>
            </Disclosure.Heading>
            <Disclosure.Content>
              <Disclosure.Body className="px-3 pt-0 pb-3">
                <p className="flex justify-between gap-3 px-2 pb-1 text-xs text-muted">
                  <span>{t("oversight.heat.cells.col.cell")}</span>
                  <span>{t(`oversight.heat.unit.${view.unit}`)}</span>
                </p>
                <ul
                  aria-label={t("oversight.heat.cells.table", { name: names.area(group.areaId) })}
                  className="divide-y divide-separator"
                >
                  {group.cells.map((cell, i) => (
                    <li key={cell.id}>
                      <CellRow
                        cell={cell}
                        index={i + 1}
                        selected={cell.id === cellId}
                        view={view}
                        onPick={onPick}
                      />
                    </li>
                  ))}
                </ul>
              </Disclosure.Body>
            </Disclosure.Content>
          </Disclosure>
        ))}
      </div>
    </Panel>
  );
}

/** What a ring on a layer shown by area says aloud: the area, the figure and what it counts. */
function useRingLabel() {
  const { t } = useI18n();
  const figure = useFigure();
  return (view: HeatmapView, name: string, value: number) => {
    const shown = figure(value, view.unit);
    switch (view.metric) {
      case "safeguarding":
        return t("oversight.heat.ring.safeguarding", { name, count: value });
      case "incidents":
        return t("oversight.heat.ring.incidents", { name, value: shown });
      case "children":
        return t("oversight.heat.ring.children", { name, value: shown });
      default:
        return t("oversight.heat.ring.participation", { name, value: shown });
    }
  };
}

/** The columns of the layer by area: the count behind a rate where there is one, then the figure. */
function useAreaColumns() {
  const { t } = useI18n();
  const names = useNames();
  const figure = useFigure();
  return (areas: HeatmapView): Column<HeatAreaRow>[] => [
    {
      id: "area",
      header: t("oversight.heat.col.area"),
      cell: (row) => (
        <EntityLink entity={{ kind: "area", id: row.areaId }}>{names.area(row.areaId)}</EntityLink>
      ),
    },
    ...(areas.metric === "safeguarding"
      ? [
          {
            id: "concerns",
            header: t("oversight.wall.concerns"),
            align: "end" as const,
            cell: (row: HeatAreaRow) => (row.concerns ? <SafetyValue value={row.concerns} /> : ""),
          },
        ]
      : [
          ...(areas.metric === "incidents"
            ? [
                {
                  id: "incidents",
                  header: t("oversight.overview.incidents"),
                  align: "end" as const,
                  cell: (row: HeatAreaRow) =>
                    row.incidents ? <CountValue value={row.incidents} /> : "",
                },
              ]
            : []),
          {
            id: "athletes",
            header: t("oversight.overview.kpi.athletes"),
            align: "end" as const,
            cell: (row: HeatAreaRow) => (row.athletes ? <CountValue value={row.athletes} /> : ""),
          },
          {
            id: "value",
            header: t(`oversight.heat.unit.${areas.unit}`),
            align: "end" as const,
            cell: (row: HeatAreaRow) =>
              row.state === "value" && row.value !== undefined
                ? figure(row.value, areas.unit)
                : t("oversight.privacy.hidden"),
          },
        ]),
  ];
}

export function HeatView({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { month: monthName, date } = useFmt();
  const names = useNames();
  const figure = useFigure();
  const ringLabel = useRingLabel();
  const areaColumns = useAreaColumns();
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
                    // The ring's size follows the figure; its text and its name say the figure
                    // itself, a rate with its decimal and what it is a rate of.
                    count: a.value ?? 0,
                    text: figure(a.value ?? 0, view.unit),
                    label: ringLabel(view, names.area(a.areaId), a.value ?? 0),
                  }))
              : [];
          const cell = view.cells.find((c) => c.id === cellId);
          const cellIndex = cell
            ? view.cells.filter((c) => c.areaId === cell.areaId).indexOf(cell) + 1
            : 0;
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
                  {/* Said aloud when a cell is chosen from the list, where the card is not in view. */}
                  <div aria-live="polite">
                    {cell ? (
                      <CellCard cell={cell} index={cellIndex} view={view} />
                    ) : byAreaLayer || view.cells.length === 0 ? null : (
                      <Panel title={t("oversight.heat.cell.pick.title")}>
                        <p className="text-sm text-muted">{t("oversight.heat.cell.pick.body")}</p>
                      </Panel>
                    )}
                  </div>
                  {view.cells.length ? (
                    <CellsPanel cellId={cellId} view={view} onPick={setCellId} />
                  ) : null}
                  <QueryState query={byArea} rows={4}>
                    {(areas) =>
                      areas.areas.length ? (
                        <Panel title={t("oversight.heat.byArea")}>
                          <DataTable
                            caption={t("oversight.heat.byArea")}
                            columns={areaColumns(areas)}
                            getRowId={(row) => row.areaId}
                            minWidth={360}
                            rows={areas.areas}
                          />
                        </Panel>
                      ) : null
                    }
                  </QueryState>
                </div>
              </div>
            </>
          );
        }}
      </QueryState>
    </div>
  );
}
