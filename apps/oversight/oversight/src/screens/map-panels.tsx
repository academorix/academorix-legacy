import type { CoverageView, HeatmapView } from "@academorix/oversight-api";
import { Slider } from "@heroui/react";
import { clsx } from "clsx";

import { AsOfLine, BandShape, LicenceMark } from "@/components/kit/kit";
import { LayerMark } from "@/components/map/thumbs";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { type MapView } from "@/functions/map-view.function";

import { CoverageLegend } from "./map-layer-coverage";
import { HeatLegend } from "./map-layer-heat";

/*
 * Two parts of the map's panels (design canvas, boards CcMapExplore and CcMapLayers): "What you
 * see" (the legend, in words, shown in the aside's Layers tab) and the month slider (at the head
 * of the sidebar while a heat layer shows). Colour is never the only signal: every line of the
 * legend names a shape, a pattern or a word.
 */

const LEGEND_LICENCES = ["licensed", "expiring", "lapsed", "paused", "applicant"] as const;

function LegendLine({ mark, children }: { mark: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span className="grid size-5 shrink-0 place-items-center">{mark}</span>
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
  // One sentence for what the map draws now; the marks follow it.
  const see =
    view.figures === null
      ? view.layers.includes("academies")
        ? t("oversight.map.pick.see.none")
        : t("oversight.map.pick.see.places")
      : view.figures === "coverage"
        ? t("oversight.map.pick.see.coverage", { minutes: view.minutes })
        : t(`oversight.map.pick.see.${view.figures}`);
  return (
    <div className="space-y-3 text-xs">
      <p className="text-sm font-medium">{see}</p>
      {asOf ? <AsOfLine at={asOf} /> : null}
      {heat ? <HeatLegend view={heat} /> : null}
      {view.figures === "coverage" && coverage ? <CoverageLegend data={coverage} /> : null}
      {view.figures === "overdue" ? (
        <p className="text-muted">{t("oversight.map.legend.overdue")}</p>
      ) : null}
      <ul className="space-y-1.5">
        {view.figures === null && view.layers.includes("academies") ? (
          <LegendLine mark={<LayerMark kind="academies" />}>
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
          <LegendLine mark={<LayerMark kind="inspections" />}>
            {t("oversight.map.legend.inspection")}
          </LegendLine>
        ) : null}
        {notes.length ? (
          <LegendLine mark={<LayerMark kind="findings" />}>
            {t("oversight.map.legend.notes")}
          </LegendLine>
        ) : null}
      </ul>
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
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-separator px-3 py-3">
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
        <div aria-hidden className="mt-1 flex justify-between type-caption text-muted" dir="ltr">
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
