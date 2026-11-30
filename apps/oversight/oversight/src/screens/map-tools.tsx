import type {
  Band,
  MapAcademiesView,
  OversightSession,
  RegisterLicenceFilter,
  SportKey,
} from "@academorix/oversight-api";
import { Button } from "@heroui/react";
import { useMemo } from "react";

import {
  ExportStatusActions,
  ExportStatusBody,
  useExportRun,
} from "@/components/export-run/export-run";
import { ALL, Filters, type ResourceFilter } from "@/components/kit-console/filters";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { useI18n } from "@/components/i18n/i18n";
import { isDemo } from "@/functions/mode.function";
import {
  MAP_BANDS,
  MAP_SPORTS,
  MAP_STATUSES,
  type FigureLayer,
  type MapView,
} from "@/functions/map-view.function";
import { useNames } from "@/functions/names.function";

/*
 * The tools of the map workspace's head (design canvas, boards CcMapAcademies, CcMapExplore and
 * CcHeatmap): the filter chips, the search that flies to a place, and the Export and Import
 * sheets. Every list that picks a value is the Picker; both sheets open over the scrim.
 */

/** The office that covers an area, by walking up the area's parents. */
export function officeOf(session: OversightSession, areaId: string): string | null {
  const byId = new Map(session.profile.areas.map((a) => [a.id, a]));
  for (let at = byId.get(areaId); at; at = at.parentId ? byId.get(at.parentId) : undefined) {
    const office = session.profile.organisation.offices.find((o) => o.areaIds.includes(at.id));
    if (office) return office.id;
  }
  return null;
}

/**
 * The one Filters control (a count, removable chips, Clear all): office, area, sport, band and
 * licence state, the register's own filters
 * (one `scope` holds the office or the area, as it does there).
 */
export function MapFilters({
  session,
  view,
  reach,
  onChange,
}: {
  session: OversightSession;
  view: MapView;
  /** The unfiltered answer: which areas are inside reach. */
  reach: MapAcademiesView | undefined;
  onChange: (patch: Partial<MapView>) => void;
}) {
  const { t, td, text, band } = useI18n();
  const names = useNames();
  const offices = session.profile.organisation.offices.filter(
    (o) => session.reach.all || session.reach.officeIds.includes(o.id),
  );
  const scopeIsOffice = offices.some((o) => o.id === view.scope);
  const officeId = view.scope ? (scopeIsOffice ? view.scope : officeOf(session, view.scope)) : null;
  const areaId = view.scope && !scopeIsOffice ? view.scope : null;
  const areas = useMemo(
    () =>
      (reach?.areas ?? [])
        .map((a) => a.areaId)
        .filter((id) => officeId === null || officeOf(session, id) === officeId),
    [reach, officeId, session],
  );
  const all = t("oversight.map.filter.all");
  const filters: ResourceFilter[] = [
    ...(offices.length > 1
      ? [
          {
            id: "office",
            label: t("oversight.scope.label"),
            allLabel: all,
            options: offices.map((o) => ({ id: o.id, label: text(o.name) })),
            value: officeId ?? ALL,
            onChange: (id: string) => onChange({ scope: id === ALL ? null : id }),
          },
        ]
      : []),
    {
      id: "area",
      label: t("oversight.heat.col.area"),
      allLabel: all,
      options: areas.map((id) => ({ id, label: names.area(id) })),
      value: areaId ?? ALL,
      // Clearing the area falls back to the office that covers it.
      onChange: (id) => onChange({ scope: id === ALL ? officeId : id }),
    },
    {
      id: "sport",
      label: t("oversight.map.filter.sport"),
      allLabel: all,
      options: MAP_SPORTS.map((s) => ({ id: s, label: td(`oversight.sport.${s}`, s) })),
      value: view.sport ?? ALL,
      onChange: (id) => onChange({ sport: id === ALL ? null : (id as SportKey) }),
    },
    {
      id: "band",
      label: t("oversight.register.col.band"),
      allLabel: all,
      options: MAP_BANDS.map((b) => ({ id: b, label: band(b) })),
      value: view.band ?? ALL,
      onChange: (id) => onChange({ band: id === ALL ? null : (id as Band) }),
    },
    {
      id: "status",
      label: t("oversight.map.pinsBy.licence"),
      allLabel: all,
      options: MAP_STATUSES.map((s) => ({
        id: s,
        label:
          s === "any_licensed"
            ? t("oversight.map.status.anyLicensed")
            : s === "paused_or_suspended"
              ? t("oversight.register.figure.paused_or_suspended")
              : td(`oversight.licence.status.${s}`, s),
      })),
      value: view.status ?? ALL,
      onChange: (id) => onChange({ status: id === ALL ? null : (id as RegisterLicenceFilter) }),
    },
  ];
  return (
    <Filters
      chips={false}
      filters={filters}
      onClearAll={() => onChange({ scope: null, sport: null, band: null, status: null })}
    />
  );
}

/**
 * "Find an academy or place": the academies inside reach and the areas. Choosing one flies the
 * map there and opens its drawer. Nothing outside the authority's own area can be found: the
 * empty list says whose academies these are.
 */
export function MapSearch({
  session,
  reach,
  onFind,
  className,
}: {
  session: OversightSession;
  reach: MapAcademiesView | undefined;
  onFind: (hit: { kind: "academy" | "area"; id: string; at: readonly [number, number] }) => void;
  className?: string;
}) {
  const { t, text } = useI18n();
  const names = useNames();
  const places = useMemo(() => {
    const at = new Map<string, readonly [number, number]>();
    const options: { id: string; label: string; textValue?: string }[] = [];
    for (const b of reach?.branches ?? []) {
      const id = `academy:${b.academy.id}`;
      if (at.has(id)) continue;
      at.set(id, b.at);
      options.push({ id, label: text(b.academy.name), textValue: names.area(b.areaId) });
    }
    options.sort((a, b) => a.label.localeCompare(b.label));
    for (const a of reach?.areas ?? []) {
      const id = `area:${a.areaId}`;
      at.set(id, a.centre);
      options.push({ id, label: names.area(a.areaId) });
    }
    return { at, options };
  }, [reach, text, names]);
  return (
    <Picker
      chip
      className={className ?? "w-60"}
      label={t("oversight.map.search")}
      options={places.options}
      placeholder={t("oversight.map.search")}
      value={null}
      emptyMessage={
        <span className="block space-y-1">
          <span className="block font-medium text-foreground">
            {t("oversight.picker.noMatches")}
          </span>
          <span className="block">
            {t("oversight.map.search.outside", { authority: session.authority.shortName })}
          </span>
        </span>
      }
      onChange={(id) => {
        const at = id ? places.at.get(id) : undefined;
        if (!id || !at) return;
        const cut = id.indexOf(":");
        onFind({ kind: id.slice(0, cut) as "academy" | "area", id: id.slice(cut + 1), at });
      }}
    />
  );
}

/** The report of the reports domain that holds what a view shows, when there is one. */
const REPORT_OF: Partial<Record<FigureLayer | "pins", string>> = {
  participation: "participation_sport_age",
  expiries: "licences_expiring",
  overdue: "inspections_findings",
};

/**
 * Export (board CcHeatmap's menu, as a sheet): what an export of this view carries and in which
 * shapes. Where a report of the reports domain holds the same figures, the server makes that report as a
 * CSV (an export job: recorded in the exports log and the audit log, cut and suppressed as the screen is) and
 * the sheet says where it stands; GeoJSON and a picture of the view are not made yet.
 */
export function ExportSheet({
  session,
  view,
  layerName,
  onClose,
}: {
  session: OversightSession;
  view: MapView;
  /** The figures layer in words, or the pins view's name. */
  layerName: string;
  onClose: () => void;
}) {
  const { t, td } = useI18n();
  const reportId = REPORT_OF[view.figures ?? "pins"];
  const report = reportId ? td(`oversight.report.${reportId}.title`, reportId) : null;
  const exportRun = useExportRun(reportId ?? "", report ?? "");
  return (
    <OverlaySheet
      title={t("oversight.map.export.title")}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <ExportStatusActions run={exportRun} />
          {reportId && report && exportRun.line === "idle" ? (
            <Button
              isPending={exportRun.isPending}
              size="sm"
              variant="primary"
              onPress={() =>
                exportRun.start("csv", {
                  filters: view.scope ? { scope: view.scope } : undefined,
                })
              }
            >
              {t("oversight.map.export.record")}
            </Button>
          ) : null}
        </>
      }
      onClose={onClose}
    >
      <p className="text-sm">{t("oversight.map.export.view", { layer: layerName })}</p>
      {view.sport || view.band || view.status ? (
        <p className="text-xs text-muted">{t("oversight.map.export.scopeNote")}</p>
      ) : null}
      <ul className="divide-y divide-separator text-sm">
        {(["geojson", "csv", "image"] as const).map((f) => (
          <li key={f} className="flex items-baseline justify-between gap-3 py-2">
            <span className="font-medium">{t(`oversight.map.export.format.${f}`)}</span>
            <span className="text-end text-xs text-muted">
              {t(`oversight.map.export.format.${f}.note`)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">
        {t("oversight.map.export.rules", { authority: session.authority.shortName })}
      </p>
      <Notice kind="info" title={t("oversight.map.export.demo")}>
        {report
          ? t("oversight.map.export.demo.report", { report })
          : t("oversight.map.export.demo.none")}
      </Notice>
      {exportRun.line !== "idle" ? <ExportStatusBody run={exportRun} /> : null}
    </OverlaySheet>
  );
}

/** Import (board CcGisImport, as a sheet): what an authority can bring. No file is read here. */
export function ImportSheet({
  session,
  onClose,
}: {
  session: OversightSession;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <OverlaySheet
      footer={<OverlayCancel>{t("oversight.drawer.close")}</OverlayCancel>}
      title={t("oversight.map.import.title")}
      onClose={onClose}
    >
      <p className="text-sm">
        {t("oversight.map.import.body", { authority: session.authority.shortName })}
      </p>
      <ul className="divide-y divide-separator text-sm">
        {(["geojson", "shapefile"] as const).map((f) => (
          <li key={f} className="py-2">
            <span className="block font-medium">{t(`oversight.map.import.format.${f}`)}</span>
            <span className="block text-xs text-muted">
              {t(`oversight.map.import.format.${f}.note`)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">{t("oversight.map.import.refused")}</p>
      {/* Only the demo holds sample layers; a real environment brings its own through Settings. */}
      {isDemo && session.environment === "beta" ? (
        <Notice kind="info" title={t("oversight.demo.mapImport")} />
      ) : null}
    </OverlaySheet>
  );
}
