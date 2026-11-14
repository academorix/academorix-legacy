import type {
  MapAcademiesView,
  MapAreaCluster,
  OversightSession,
  ReportsThrough,
  SportKey,
} from "@academorix/oversight-api";
import { useMapAcademies, useMapAreaAcademies } from "@academorix/oversight-api/react";
import { Segment } from "@heroui-pro/react/segment";
import { Button } from "@heroui/react";
import { lazy, Suspense, useState } from "react";
import { useSearchParams } from "react-router";

import { AcademiesSwitch } from "@/components/academies-switch";
import { EntityLink } from "@/components/entity-link";
import {
  AsOfLine,
  BandChip,
  BandShape,
  CountValue,
  LicenceChip,
  Loading,
  Panel,
  QueryState,
  useLicenceLine,
} from "@/components/kit";
import { LazyOversightMap, type MapCluster, type MapPin } from "@/components/map";
import { ALL, ScopePicker, SportPicker } from "@/components/map-filters";
import { Notice } from "@/components/notice";
import { Picker } from "@/components/picker";
import { useDrawers } from "@/lib/drawer";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";

/*
 * The map (design canvas, boards CcMapExplore, CcHeatmap, CcCoverage, CcGisRules): a geo view of
 * the academies inside the official's reach, the participation heat map and the coverage
 * analysis. Places and aggregates, never a person. Every mark and number comes from the MAP
 * domain; a press on a mark opens its drawer.
 */

const HeatView = lazy(async () => ({ default: (await import("./map-heat")).HeatView }));
const CoverageView = lazy(async () => ({ default: (await import("./map-coverage")).CoverageView }));

const VIEWS = ["academies", "heat", "coverage"] as const;
type View = (typeof VIEWS)[number];

const ROUTES: readonly ReportsThrough[] = ["academorix", "portal", "import"];

/** The layers of the academies view: what the number in each ring counts. */
const LAYERS = ["band", "licence", "inspections", "findings", "cases"] as const;
type Layer = (typeof LAYERS)[number];

/** The number a layer shows for an area. */
function layerCount(area: MapAreaCluster, layer: Layer): number {
  switch (layer) {
    case "band":
      return area.academies;
    case "licence":
      // The server says how many need attention; the screen never adds states up itself.
      return area.licences.needsAttention;
    case "inspections":
      return area.inspectionsDue;
    case "findings":
      return area.openFindings;
    case "cases":
      return area.openCases;
  }
}

function AreaPanel({
  areaId,
  area,
  layer,
  filters,
  onClear,
}: {
  areaId: string;
  area: MapAreaCluster | undefined;
  layer: Layer;
  filters: { sport?: SportKey; reportsThrough?: ReportsThrough };
  onClear: () => void;
}) {
  const { t, td, text } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const licenceLine = useLicenceLine();
  const list = useMapAreaAcademies({ areaId, ...filters });
  return (
    <Panel
      aside={
        <Button size="sm" variant="ghost" onPress={onClear}>
          {t("oversight.map.allAreas")}
        </Button>
      }
      title={names.area(areaId)}
    >
      {area ? (
        <>
          <p className="mb-3 text-sm text-muted">
            {t("oversight.map.areaLine", { count: area.academies })} ·{" "}
            <CountValue value={area.athletes} /> {t("oversight.map.athletes")}
          </p>
          {layer === "licence" ? (
            <ul className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              {(["licensed", "expiring", "lapsed", "pausedOrSuspended", "applicants"] as const).map(
                (k) => (
                  <li key={k} className="flex justify-between gap-2">
                    <span className="text-muted">{t(`oversight.map.licences.${k}`)}</span>
                    <b className="font-semibold">{n(area.licences[k])}</b>
                  </li>
                ),
              )}
            </ul>
          ) : null}
          {layer === "findings" ? (
            <p className="mb-3 text-sm">
              {t("oversight.map.findingsLine", {
                findings: n(area.openFindings),
                overdue: n(area.correctiveOverdue),
              })}
            </p>
          ) : null}
          {area.notOnMap > 0 ? (
            <div className="mb-3">
              <Notice kind="info" title={t("oversight.map.notOnMap", { count: area.notOnMap })} />
            </div>
          ) : null}
        </>
      ) : null}
      <EntityLink className="mb-3 text-sm" entity={{ kind: "area", id: areaId }}>
        {t("oversight.map.openArea", { name: names.area(areaId) })}
      </EntityLink>
      <QueryState query={list} rows={3}>
        {(page) =>
          page.items.length ? (
            <>
              <ul className="divide-y divide-separator">
                {page.items.map((row) => (
                  <li key={row.academy.id}>
                    <EntityLink
                      block
                      className="py-2.5"
                      entity={{ kind: "academy", id: row.academy.id }}
                    >
                      <span className="block font-semibold">{text(row.academy.name)}</span>
                      <span className="block text-xs text-muted">
                        {row.place ? `${text(row.place)} · ` : ""}
                        {row.sports.map((s) => td(`oversight.sport.${s}`, s)).join(", ")}
                        {row.onMap ? "" : ` · ${t("oversight.map.noLocation")}`}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <BandChip band={row.band} score={row.score} />
                        <LicenceChip status={row.licence.status} />
                        <span className="text-xs text-muted">{licenceLine(row.licence)}</span>
                      </span>
                    </EntityLink>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">
                {t("oversight.map.listed", { shown: page.items.length, total: n(page.total) })}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">{t("oversight.map.noneNamed")}</p>
          )
        }
      </QueryState>
    </Panel>
  );
}

function AcademiesView({ session }: { session: OversightSession }) {
  const { t, td, text } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const { open } = useDrawers();
  const [layer, setLayer] = useState<Layer>("band");
  const [scope, setScope] = useState(ALL);
  const [sport, setSport] = useState<SportKey | null>(null);
  const [route, setRoute] = useState<ReportsThrough | null>(null);
  const [areaId, setAreaId] = useState<string | null>(null);
  const filters = {
    ...(sport ? { sport } : {}),
    ...(route ? { reportsThrough: route } : {}),
  };
  const query = useMapAcademies({ ...(scope === ALL ? {} : { scope }), ...filters });

  const marks = (
    data: MapAcademiesView,
  ): { wide: MapCluster[]; clusters: MapCluster[]; pins: MapPin[] } => ({
    // Far out, one ring per office (the band layer only: the other layers count per area).
    wide:
      layer === "band"
        ? data.offices.map((o) => ({
            id: o.officeId,
            name: names.office(o.officeId),
            at: o.centre,
            count: o.academies,
            bands: o.bands,
          }))
        : [],
    clusters: data.areas
      .map((a) => ({
        id: a.areaId,
        name: names.area(a.areaId),
        at: a.centre,
        count: layerCount(a, layer),
        bands: layer === "band" ? a.bands : undefined,
        // The band layer's ring is read as academies and their mix; every other layer says
        // what its own number counts.
        label:
          layer === "band"
            ? undefined
            : t(`oversight.map.ring.${layer}`, {
                name: names.area(a.areaId),
                count: layerCount(a, layer),
              }),
      }))
      .filter((c) => c.count > 0),
    pins: [
      ...data.branches.map((b) => ({
        id: `academy:${b.academy.id}:${b.branchId}`,
        at: b.at,
        kind: "branch" as const,
        band: b.band,
        label: `${text(b.academy.name)} · ${text(b.name)}`,
      })),
      ...(layer === "inspections"
        ? data.inspections.map((i) => ({
            id: `inspection:${i.id}`,
            at: i.at,
            kind: "inspection" as const,
            label: t("oversight.map.inspection", {
              academy: text(i.academy.name),
              time: i.time,
              status: td(`oversight.visit.status.${i.status}`, i.status),
            }),
          }))
        : []),
    ],
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="max-w-full overflow-x-auto">
          <Segment
            aria-label={t("oversight.map.layer.label")}
            selectedKey={layer}
            size="sm"
            onSelectionChange={(key) => setLayer(key as Layer)}
          >
            {LAYERS.map((l) => (
              <Segment.Item key={l} id={l}>
                {t(`oversight.map.layer.${l}`)}
              </Segment.Item>
            ))}
          </Segment>
        </div>
        <ScopePicker
          session={session}
          value={scope}
          onChange={(s) => {
            setScope(s);
            setAreaId(null);
          }}
        />
        <SportPicker value={sport} onChange={setSport} />
        <Picker
          className="w-48"
          label={t("oversight.map.filter.through")}
          options={[
            { id: ALL, label: t("oversight.map.filter.allRoutes") },
            ...ROUTES.map((r) => ({ id: r, label: td(`oversight.through.${r}`, r) })),
          ]}
          value={route ?? ALL}
          onChange={(id) => setRoute(id === null || id === ALL ? null : (id as ReportsThrough))}
        />
      </div>
      <QueryState query={query} rows={8}>
        {(data) => {
          const m = marks(data);
          const selected = data.areas.find((a) => a.areaId === areaId);
          return (
            <>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                <span>
                  {t("oversight.map.matching", {
                    matching: n(data.matching),
                    total: n(data.total),
                  })}{" "}
                  · {t("oversight.map.places")}
                </span>
                <AsOfLine at={data.asOf.at} />
              </p>
              <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <div className="space-y-3">
                  <div className="h-[32rem]">
                    <LazyOversightMap
                      ariaLabel={t("oversight.wall.mapLabel", {
                        authority: session.authority.shortName,
                      })}
                      clusters={m.clusters}
                      pins={m.pins}
                      selectedId={areaId}
                      view={session.profile.map}
                      wide={m.wide}
                      onSelect={(kind, id) => {
                        if (kind === "cluster") setAreaId(id);
                        else if (kind === "wide") open({ kind: "office", id });
                        else if (id.startsWith("academy:"))
                          open({ kind: "academy", id: id.split(":")[1]! });
                        else if (id.startsWith("inspection:"))
                          open({ kind: "inspection", id: id.slice("inspection:".length) });
                      }}
                    />
                  </div>
                  <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">
                    <li>{t(`oversight.map.legend.${layer}`)}</li>
                    {layer === "band"
                      ? (["meets", "improving", "below", "provisional"] as const).map((b) => (
                          <li key={b} className="flex items-center gap-2">
                            <BandShape band={b} />
                            {td(`oversight.band.${session.profile.terms.bands}.${b}`, b)}
                          </li>
                        ))
                      : null}
                  </ul>
                </div>
                {areaId ? (
                  <AreaPanel
                    area={selected}
                    areaId={areaId}
                    filters={filters}
                    layer={layer}
                    onClear={() => setAreaId(null)}
                  />
                ) : (
                  <Panel title={t("oversight.map.byArea")}>
                    <ul className="divide-y divide-separator">
                      {[...data.areas]
                        .sort((a, b) => layerCount(b, layer) - layerCount(a, layer))
                        .map((a) => (
                          <li key={a.areaId}>
                            <Button
                              fullWidth
                              className="h-auto justify-between gap-3 rounded-sm px-0 py-2.5 text-start font-normal whitespace-normal"
                              variant="ghost"
                              onPress={() => setAreaId(a.areaId)}
                            >
                              <span className="min-w-0">
                                <span className="block font-semibold">{names.area(a.areaId)}</span>
                                <span className="block text-xs text-muted">
                                  {t("oversight.map.areaLine", { count: a.academies })} ·{" "}
                                  <CountValue value={a.athletes} /> {t("oversight.map.athletes")}
                                </span>
                              </span>
                              <span className="text-xl font-semibold">
                                {n(layerCount(a, layer))}
                              </span>
                            </Button>
                          </li>
                        ))}
                    </ul>
                  </Panel>
                )}
              </div>
            </>
          );
        }}
      </QueryState>
    </div>
  );
}

export function MapScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const raw = params.get("view");
  const view: View = VIEWS.find((v) => v === raw) ?? "academies";
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="type-page-title">{t("oversight.map.title")}</h1>
          <p className="text-sm text-muted">{t(`oversight.map.subtitle.${view}`)}</p>
        </div>
        <AcademiesSwitch current="map" session={session} />
      </header>
      <div className="max-w-full overflow-x-auto">
        <Segment
          aria-label={t("oversight.map.view.label")}
          selectedKey={view}
          size="sm"
          onSelectionChange={(key) =>
            setParams((prev) => {
              const next = new URLSearchParams(prev);
              next.set("view", String(key));
              return next;
            })
          }
        >
          {VIEWS.map((v) => (
            <Segment.Item key={v} id={v}>
              {t(`oversight.map.view.${v}`)}
            </Segment.Item>
          ))}
        </Segment>
      </div>
      <Suspense fallback={<Loading rows={8} />}>
        {view === "academies" ? (
          <AcademiesView session={session} />
        ) : view === "heat" ? (
          <HeatView session={session} />
        ) : (
          <CoverageView session={session} />
        )}
      </Suspense>
    </div>
  );
}
