import type {
  CoverageView,
  HeatmapView,
  MapAcademiesView,
  OversightSession,
  RegisterRow,
} from "@academorix/oversight-api";
import { ListCheck } from "@gravity-ui/icons";
import { Link, Slider } from "@heroui/react";
import { clsx } from "clsx";
import { useNavigate } from "react-router";

import { EntityLink } from "@/components/entity-link";
import {
  AsOfLine,
  BandChip,
  BandShape,
  CountValue,
  LicenceChip,
  LicenceMark,
  QueryState,
  SafetyValue,
} from "@/components/kit";
import type { MapBounds } from "@/components/map";
import { Notice } from "@/components/notice";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { inBounds, registerLink, type MapView } from "@/lib/map-view";
import { useNames } from "@/lib/names";

import { CoverageLegend } from "./map-layer-coverage";
import { HeatLegend } from "./map-layer-heat";
import { Block } from "./map-parts";

/*
 * The panels that float over the map beside the Layers panel (design canvas, boards
 * CcMapAcademies, CcMapExplore and CcMapLayers): "What you see" (the legend, in words), the
 * month slider, and "In view" (the academies the map shows, as a list). Colour is never the only
 * signal: every line of the legend names a shape, a pattern or a word.
 */

const LEGEND_LICENCES = ["licensed", "expiring", "lapsed", "paused", "applicant"] as const;

function LegendLine({ mark, children }: { mark: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span className="mt-0.5 grid size-4 shrink-0 place-items-center">{mark}</span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** "What you see": the active layers in words, with their shapes, patterns and bins. */
export function LegendBody({
  view,
  asOf,
  heat,
  coverage,
}: {
  view: MapView;
  asOf: string | undefined;
  heat: HeatmapView | undefined;
  coverage: CoverageView | undefined;
}) {
  const { t, td, band } = useI18n();
  const notes = (["findings", "corrective", "cases"] as const).filter((l) =>
    view.layers.includes(l),
  );
  return (
    <div className="space-y-3 text-xs">
      {asOf ? <AsOfLine at={asOf} /> : null}
      {heat ? <HeatLegend view={heat} /> : null}
      {view.figures === "coverage" && coverage ? <CoverageLegend data={coverage} /> : null}
      {view.figures === "overdue" ? (
        <div className="space-y-1">
          <p className="font-semibold">{t("oversight.map.layers.overdue")}</p>
          <p className="text-muted">{t("oversight.map.legend.overdue")}</p>
        </div>
      ) : null}
      {view.figures === "expiries" ? (
        <div className="space-y-1">
          <p className="font-semibold">{t("oversight.map.layers.expiries")}</p>
          <p className="text-muted">{t("oversight.map.legend.expiries")}</p>
        </div>
      ) : null}
      <ul className="space-y-1.5">
        {view.figures === null && view.layers.includes("academies") ? (
          <LegendLine
            mark={
              <span
                aria-hidden
                className="block size-3.5 rounded-full border-[3px] border-success border-e-warning border-b-danger"
              />
            }
          >
            {t("oversight.map.legend.band")}
          </LegendLine>
        ) : null}
        {view.layers.includes("branches") ? (
          <li className="space-y-1.5">
            <p className="font-semibold">
              {view.pinsBy === "band"
                ? t("oversight.map.legend.pins.band")
                : t("oversight.map.legend.pins.licence")}
            </p>
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {view.pinsBy === "band"
                ? (["meets", "improving", "below", "provisional"] as const).map((b) => (
                    <li key={b} className="flex items-center gap-1.5">
                      <BandShape band={b} />
                      {band(b)}
                    </li>
                  ))
                : LEGEND_LICENCES.map((s) => (
                    <li key={s} className="flex items-center gap-1.5">
                      <LicenceMark status={s} />
                      {td(`oversight.licence.status.${s}`, s)}
                    </li>
                  ))}
            </ul>
          </li>
        ) : null}
        {view.layers.includes("inspections") ? (
          <LegendLine mark={<ListCheck aria-hidden className="size-3.5" />}>
            {t("oversight.map.legend.inspection")}
          </LegendLine>
        ) : null}
        {notes.length ? (
          <LegendLine mark={<span aria-hidden className="block h-1.5 w-3.5 rounded-sm bg-muted" />}>
            {t("oversight.map.legend.notes")}
          </LegendLine>
        ) : null}
      </ul>
      <p className="text-muted">{t("oversight.map.legend.opens")}</p>
    </div>
  );
}

/** The month of a figures layer: a slider with the months under it, each suppressed by itself. */
export function MonthSlider({
  heat,
  onChange,
}: {
  heat: HeatmapView;
  onChange: (month: string) => void;
}) {
  const { t } = useI18n();
  const { month: monthName, date, day } = useFmt();
  const index = Math.max(0, heat.months.indexOf(heat.month));
  // Every month is named while the names fit; a language with long month names keeps the ends
  // and the chosen month until the slider is wide.
  const long = heat.months.some((m) => monthName(m).length > 4);
  return (
    <div className="pointer-events-auto flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-overlay px-4 py-3 shadow-overlay">
      <Slider
        aria-label={t("oversight.heat.month")}
        className="@container min-w-56 flex-1"
        maxValue={heat.months.length - 1}
        minValue={0}
        step={1}
        value={index}
        onChange={(v) => {
          const next = heat.months[Array.isArray(v) ? (v[0] ?? 0) : v];
          if (next) onChange(next);
        }}
      >
        <Slider.Track>
          <Slider.Fill />
          <Slider.Thumb />
        </Slider.Track>
        {/* Month names under the track; the slider's own value is read by its label. */}
        <div aria-hidden className="mt-1 flex justify-between text-[11px] text-muted" dir="ltr">
          {heat.months.map((m, i) => (
            <span
              key={m}
              className={clsx(
                i === index && "font-semibold text-foreground",
                i !== index &&
                  i !== 0 &&
                  i !== heat.months.length - 1 &&
                  (long ? "hidden @2xl:inline" : "hidden @xs:inline"),
              )}
            >
              {monthName(m)}
            </span>
          ))}
        </div>
      </Slider>
      <div className="text-xs leading-snug">
        <p aria-live="polite" className="text-sm font-semibold">
          {monthName(heat.month)} <span dir="ltr">{heat.month.slice(0, 4)}</span>
        </p>
        <p className="text-muted">
          {t("oversight.map.month.to", { date: day(heat.figuresTo) })}
          {heat.nextMonthOn
            ? ` · ${t("oversight.map.month.next", { date: date(heat.nextMonthOn) })}`
            : ""}
        </p>
      </div>
    </div>
  );
}

const SHOWN = 5;

function AcademyRow({ row }: { row: RegisterRow }) {
  const { t, td, text } = useI18n();
  const names = useNames();
  return (
    <li>
      <EntityLink block className="px-1.5 py-2" entity={{ kind: "academy", id: row.academy.id }}>
        <span className="block text-sm font-semibold">{text(row.academy.name)}</span>
        <span className="block text-xs text-muted">
          {row.place ? text(row.place) : names.area(row.areaId)} ·{" "}
          {row.sports.map((s) => td(`oversight.sport.${s}`, s)).join(", ")}
          {row.licence.status === "applicant" ? ` · ${t("oversight.map.noLocation")}` : ""}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <BandChip band={row.band} score={row.score} />
          <LicenceChip status={row.licence.status} />
        </span>
      </EntityLink>
    </li>
  );
}

/**
 * "In view": the academies the map shows, lowest band first (the register's own order), then
 * the totals by office and by area. It follows the filters and, once the map is moved, what the
 * map holds. The whole list is the register with the same filters.
 */
export function InViewBody({
  session,
  view,
  data,
  list,
  bounds,
}: {
  session: OversightSession;
  view: MapView;
  data: MapAcademiesView;
  list: {
    data: { items: readonly RegisterRow[]; total: number } | undefined;
    isPending: boolean;
    isError: boolean;
    refetch: () => unknown;
  };
  bounds: MapBounds | null;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const navigate = useNavigate();
  // The map was moved when some branch it could show is outside what it shows now.
  const inside = new Set(
    data.branches.filter((b) => inBounds(b.at, bounds)).map((b) => b.academy.id),
  );
  const moved = data.branches.some((b) => !inBounds(b.at, bounds));
  const notOnMap = data.areas.reduce((sum, a) => sum + a.notOnMap, 0);
  const areas = data.areas.filter((a) => inBounds(a.centre, bounds));
  const offices = data.offices.filter((o) => inBounds(o.centre, bounds));
  const register = registerLink(view);
  return (
    <div className="space-y-5">
      <QueryState query={list} rows={4}>
        {(page) => {
          const rows = moved ? page.items.filter((r) => inside.has(r.academy.id)) : page.items;
          const total = moved ? inside.size : data.matching;
          const shown = rows.slice(0, SHOWN);
          return (
            <div>
              <p className="mb-1 text-xs text-muted">
                {moved ? t("oversight.map.inView.moved") : t("oversight.map.inView.order")}
              </p>
              {shown.length ? (
                <ul className="divide-y divide-separator">
                  {shown.map((row) => (
                    <AcademyRow key={row.academy.id} row={row} />
                  ))}
                </ul>
              ) : (
                <p className="py-2 text-sm text-muted">{t("oversight.map.noneNamed")}</p>
              )}
              <p className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span>
                  {shown.length
                    ? t("oversight.map.inView.range", { shown: n(shown.length), total: n(total) })
                    : null}
                </span>
                {session.can.sections.includes("academies") ? (
                  <Link className="text-xs" href={register} onPress={() => void navigate(register)}>
                    {t("oversight.map.inView.all", { total: n(data.matching) })}
                  </Link>
                ) : null}
              </p>
            </div>
          );
        }}
      </QueryState>
      {notOnMap > 0 ? (
        <Notice kind="info" title={t("oversight.map.notOnMap", { count: notOnMap })} />
      ) : null}
      {offices.length > 1 ? (
        <Block title={t("oversight.map.inView.byOffice")}>
          <ul className="divide-y divide-separator">
            {offices.map((o) => (
              <li key={o.officeId}>
                <EntityLink
                  block
                  className="flex items-center justify-between gap-3 px-1.5 py-2"
                  entity={{ kind: "office", id: o.officeId }}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{names.office(o.officeId)}</span>
                    <span className="block text-xs text-muted">
                      <CountValue value={o.athletes} /> {t("oversight.map.athletes")} ·{" "}
                      {t("oversight.map.inView.overdue")}{" "}
                      <SafetyValue value={o.inspectionsOverdue} />
                    </span>
                  </span>
                  <b className="text-base font-semibold">{n(o.academies)}</b>
                </EntityLink>
              </li>
            ))}
          </ul>
        </Block>
      ) : null}
      {areas.length ? (
        <Block title={t("oversight.map.byArea")}>
          <ul className="divide-y divide-separator">
            {[...areas]
              .sort((a, b) => b.academies - a.academies)
              .map((a) => (
                <li key={a.areaId}>
                  <EntityLink
                    block
                    className="flex items-center justify-between gap-3 px-1.5 py-2"
                    entity={{ kind: "area", id: a.areaId }}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{names.area(a.areaId)}</span>
                      <span className="block text-xs text-muted">
                        <CountValue value={a.athletes} /> {t("oversight.map.athletes")}
                      </span>
                    </span>
                    <b className="text-base font-semibold">{n(a.academies)}</b>
                  </EntityLink>
                </li>
              ))}
          </ul>
        </Block>
      ) : null}
    </div>
  );
}
