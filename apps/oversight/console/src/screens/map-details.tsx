import type { CoverageView, HeatmapView, PlanningZone } from "@academorix/oversight-api";
import { lazy, Suspense } from "react";

import { EntityLink } from "@/components/entity-link/entity-link";
import { Loading } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { DetailsHead } from "@/components/work-surface/selection-aside";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { entityRefOf, type Selection } from "@/functions/work-surface.function";

import { GapDetails } from "./map-layer-coverage";
import { CellCard } from "./map-layer-heat";

/*
 * The Details tab of the map's aside (UI standard W7): what is chosen on the map, with its own
 * figures. A record (an academy, an office, an area, a visit) is the same body a drawer holds;
 * a heat cell, a place outside the venues' reach, a venue, a reach and a zone are the map's own.
 * Small-number suppression is what the figures already carry: a hidden cell says why it has no
 * number, here as on its hover card.
 */

// Its own chunk: the record bodies load when a record is first chosen, not with the map.
const EntityDetails = lazy(async () => ({
  default: (await import("@/components/entity-drawer/entity-drawer")).EntityDetails,
}));

/** What the Details tab says while nothing is chosen. */
export function NothingChosen() {
  const { t } = useI18n();
  return (
    <div className="space-y-1 py-6 text-center">
      <p className="text-sm font-medium">{t("oversight.surface.details.none")}</p>
      <p className="text-xs text-muted">{t("oversight.surface.details.noneHow")}</p>
    </div>
  );
}

export function MapDetails({
  selection,
  heat,
  coverage,
  zones,
  chosenGaps,
  onToggleGap,
  onClear,
}: {
  selection: Selection;
  heat: HeatmapView | undefined;
  coverage: CoverageView | undefined;
  zones: readonly PlanningZone[] | undefined;
  chosenGaps: readonly string[];
  onToggleGap: (id: string) => void;
  onClear: () => void;
}) {
  const { t, td, text, inSentence } = useI18n();
  const names = useNames();
  const ref = entityRefOf(selection);
  if (ref)
    return (
      <Suspense fallback={<Loading rows={6} />}>
        <EntityDetails entityRef={ref} onClear={onClear} />
      </Suspense>
    );

  const clear = t("oversight.surface.details.clear");
  if (selection.kind === "cell") {
    const cell = heat?.cells.find((c) => c.id === selection.id);
    if (heat && cell) {
      const index = heat.cells.filter((c) => c.areaId === cell.areaId).indexOf(cell) + 1;
      return (
        <div className="space-y-4">
          <DetailsHead
            clearLabel={clear}
            kicker={t("oversight.surface.kind.cell")}
            title={t("oversight.heat.cell.title", { index, name: names.area(cell.areaId) })}
            onClear={onClear}
          />
          <CellCard cell={cell} index={index} view={heat} />
        </div>
      );
    }
  }
  if (selection.kind === "gap") {
    const gap = coverage?.gaps.find((g) => g.id === selection.id);
    if (gap)
      return (
        <div className="space-y-4">
          <DetailsHead
            clearLabel={clear}
            kicker={t("oversight.surface.kind.gap")}
            title={`${gap.rank} · ${text(gap.name)}`}
            onClear={onClear}
          />
          <GapDetails chosen={chosenGaps.includes(gap.id)} gap={gap} onToggle={onToggleGap} />
        </div>
      );
  }
  if (selection.kind === "venue" || selection.kind === "reach") {
    const venue = coverage?.venues.find((v) => v.id === selection.id);
    if (coverage && venue) {
      const sport = inSentence(td(`oversight.sport.${coverage.sport}`, coverage.sport));
      return (
        <div className="space-y-4">
          <DetailsHead
            clearLabel={clear}
            kicker={t(`oversight.surface.kind.${selection.kind}`)}
            title={t("oversight.coverage.venue", { sport, area: names.area(venue.areaId) })}
            onClear={onClear}
          />
          <p className="text-sm">
            {selection.kind === "reach"
              ? t("oversight.surface.reach.body", { minutes: coverage.minutes, sport })
              : t("oversight.surface.venue.body", { sport })}
          </p>
          <p className="text-xs text-muted">
            <EntityLink entity={{ kind: "area", id: venue.areaId }}>
              {names.area(venue.areaId)}
            </EntityLink>
          </p>
        </div>
      );
    }
  }
  if (selection.kind === "zone") {
    const zone = zones?.find((z) => z.id === selection.id);
    if (zone)
      return (
        <div className="space-y-4">
          <DetailsHead
            clearLabel={clear}
            kicker={t("oversight.surface.kind.zone")}
            title={zone.name}
            onClear={onClear}
          />
          <p className="text-sm">{t("oversight.surface.zone.body")}</p>
        </div>
      );
  }
  // The thing is not in what the map shows now (a filter or a layer was changed).
  return (
    <div className="space-y-4">
      <DetailsHead
        clearLabel={clear}
        title={t("oversight.surface.details.gone.title")}
        onClear={onClear}
      />
      <Notice kind="info" title={t("oversight.surface.details.gone.body")} />
    </div>
  );
}
