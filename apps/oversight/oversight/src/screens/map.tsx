import type {
  LngLat,
  MapAcademiesView,
  MapAreaCluster,
  MapBranchPin,
  MapOfficeCluster,
  OversightSession,
  RegisterRow,
} from "@academorix/oversight-api";
import {
  useCoverage,
  useDrawnArea,
  usePlanningZones,
  useHeatmap,
  useMapAcademies,
} from "@academorix/oversight-api/react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronLeft,
  Ellipsis,
  Layers3Diagonal,
  ListCheck,
  ListUl,
  Pencil,
} from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Button, Dropdown } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import { AcademiesSwitch } from "@/components/academies-switch/academies-switch";
import { LoadError, BandChip, LicenceChip, useSafetyText } from "@/components/kit/kit";
import { IconButton } from "@/components/kit-console/icon-button";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import {
  LazyOversightMap,
  type MapBounds,
  type MapCluster,
  type MapPin,
  type MapShape,
} from "@/components/map";
import { MenuButton } from "@/components/menu-button/menu-button";
import { Notice } from "@/components/notice/notice";
import { WorkSurfaceLayout, type SurfaceApi } from "@/components/work-surface/layout";
import { PanelToggle } from "@/components/work-surface/panels";
import { SelectionAside, type AsideTab } from "@/components/work-surface/selection-aside";
import { TopBarView } from "@/components/work-surface/top-bar-view";
import { DRAWER_PARAM, parseDrawers } from "@/functions/drawer.function";
import { useI18n } from "@/components/i18n/i18n";
import { AREA_ZOOM } from "@/functions/map-config.function";
import {
  DEFAULT_COVERAGE_SPORT,
  inBounds,
  metricOf,
  modeOf,
  parseMapView,
  withMapView,
  type MapMode,
  type MapView,
} from "@/functions/map-view.function";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { registerSurface } from "@/functions/surface-selection.function";
import {
  clearsSelection,
  clusterSelection,
  formatSelection,
  markKey,
  parseSelection,
  pinSelection,
  redirectsToAside,
  shapeSelection,
  type Selection,
  type SelectionKind,
} from "@/functions/work-surface.function";

import { CoverageFigures, useCoverageMarks } from "./map-layer-coverage";
import { HeatFigures, useHeatMarks } from "./map-layer-heat";
import { LayersBody } from "./map-layers";
import { ListBody, ListHead, roundBox, type ListSort } from "./map-list";
import { MapDetails, NothingChosen } from "./map-details";
import { LegendBody, MonthSlider } from "./map-panels";
import { Block } from "./map-parts";
import { ExportSheet, ImportSheet, MapFilters, MapSearch } from "./map-tools";

/*
 * The map as a work surface (UI standard "the work-surface layout", W1 to W12; design canvas,
 * boards CcMapLayers, CcMapExplore, CcMapAcademies, CcHeatmap, CcCoverage; rules on CcGisRules).
 * No page header: the top bar says Map and holds Register | Map. One 48 px toolbar sits over the
 * map, between the two docked panels: the sidebar's toggle, the search, one Filters menu, the
 * mode switch (Pins, Heat map, Coverage), More (Export, Import) and the aside's toggle. The
 * sidebar is the list twin of the map (what is in view, then the offices and areas); the aside
 * holds Layers (with the legend) and Details of what is chosen. The map fills everything left.
 * Places and aggregates, never a person: every mark and number comes from the MAP domain.
 * What is shown lives in the address (lib/map-view.ts) and so does what is chosen (`sel`), so a
 * link reproduces the view.
 */

const MODES: readonly MapMode[] = ["pins", "heat", "coverage"];
type Group = MapAreaCluster | MapOfficeCluster;
type NoteLayer = "findings" | "corrective" | "cases";
const NOTE_LAYERS: readonly NoteLayer[] = ["findings", "corrective", "cases"];
const noteCount = (g: Group, layer: NoteLayer) =>
  layer === "findings"
    ? g.openFindings
    : layer === "corrective"
      ? g.correctiveOverdue
      : g.openCases;

/** The zoom an office's ring is flown to when it is chosen: just past where it splits into areas. */
const SPLIT_ZOOM = AREA_ZOOM + 0.5;

/** The small card a branch shows while it is pointed at or focused (board CcMapLayers). */
function BranchCard({
  branch,
  inspection,
}: {
  branch: MapBranchPin;
  inspection: MapAcademiesView["inspections"][number] | undefined;
}) {
  const { t, td, text } = useI18n();
  const names = useNames();
  return (
    <span className="block space-y-2">
      <span className="block">
        <span className="block font-semibold">{text(branch.academy.name)}</span>
        <span className="block text-xs text-muted">
          {names.area(branch.areaId)} · {names.office(branch.officeId)} · {text(branch.name)}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        <BandChip band={branch.band} score={branch.score} />
        <LicenceChip status={branch.licence} />
      </span>
      {branch.band === "below" ? (
        <span className="block text-xs font-medium">{t("oversight.surface.attention")}</span>
      ) : null}
      {inspection ? (
        <span className="flex items-center gap-1.5 text-xs">
          <ListCheck aria-hidden className="size-3.5 shrink-0" />
          {t("oversight.map.card.inspection", {
            kind: td(`oversight.visit.kind.${inspection.kind}`, inspection.kind),
            time: inspection.time,
          })}
        </span>
      ) : null}
      <span className="block text-xs text-muted">{t("oversight.map.card.opens")}</span>
    </span>
  );
}

/** The map could not be drawn: a plain panel in its place. The lists still hold every place. */
function MapFailed() {
  const { t } = useI18n();
  return (
    <div className="grid h-full place-items-center bg-surface-secondary p-6">
      <div className="max-w-sm">
        <Notice kind="warning" role="alert" title={t("oversight.map.failed.title")}>
          {t("oversight.map.failed.body")}
        </Notice>
      </div>
    </div>
  );
}

const centreOf = (polygon: readonly LngLat[]): LngLat => {
  const lng = polygon.reduce((sum, p) => sum + p[0], 0) / Math.max(1, polygon.length);
  const lat = polygon.reduce((sum, p) => sum + p[1], 0) / Math.max(1, polygon.length);
  return [lng, lat];
};

export function MapScreen({ session }: { session: OversightSession }) {
  const { t, td, text, inSentence } = useI18n();
  const names = useNames();
  const safety = useSafetyText();
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const view = useMemo(() => parseMapView(new URLSearchParams(query)), [query]);
  const change = useCallback(
    (patch: Partial<MapView>) =>
      setParams((prev) => withMapView(prev, { ...parseMapView(prev), ...patch }), {
        replace: true,
      }),
    [setParams],
  );

  const [dialog, setDialog] = useState<"export" | "import" | null>(null);
  const [bounds, setBounds] = useState<MapBounds | null>(null);
  const [focus, setFocus] = useState<{ key: string; at: LngLat; zoom?: number } | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [sort, setSort] = useState<ListSort>("band");
  // The line drawn by hand on the coverage layer, once the server has said what it holds.
  const [drawing, setDrawing] = useState(false);
  const [drawn, setDrawn] = useState<{ polygon: readonly LngLat[]; km2: number } | null>(null);
  const drawnArea = useDrawnArea();

  const scope = view.scope ? { scope: view.scope } : {};
  const filters = {
    ...scope,
    ...(view.sport ? { sport: view.sport } : {}),
    ...(view.band ? { band: view.band } : {}),
    ...(view.status ? { licenceStatus: view.status } : {}),
  };
  const academies = useMapAcademies(filters);
  // The same call without filters: who is inside reach, for the search and the area groups.
  const reach = useMapAcademies({});

  const metric = metricOf(view.figures);
  const heatQuery = {
    metric: metric ?? ("participation" as const),
    ...scope,
    ...(view.month ? { month: view.month } : {}),
    ...(metric === "participation" && view.sport ? { sport: view.sport } : {}),
  };
  const heatRead = useHeatmap({ ...heatQuery, showAs: view.showAs }, { enabled: metric !== null });
  const heatByArea = useHeatmap({ ...heatQuery, showAs: "areas" }, { enabled: metric !== null });
  const heat = metric !== null && heatRead.data?.metric === metric ? heatRead.data : undefined;
  const areaHeat =
    heat && heatByArea.data?.metric === heat.metric && heatByArea.data.month === heat.month
      ? heatByArea.data
      : undefined;

  const coverageSport = view.sport ?? DEFAULT_COVERAGE_SPORT;
  const coverageOn = view.figures === "coverage" || view.layers.includes("venues");
  const coverageRead = useCoverage(
    { sport: coverageSport, minutes: view.minutes, ...scope },
    { enabled: coverageOn },
  );
  const coverage = coverageOn ? coverageRead.data : undefined;

  // The authority's own imported boundaries inside reach, drawn as dashed outlines.
  const zonesRead = usePlanningZones(view.layers.includes("zones"));
  const zones = view.layers.includes("zones") ? zonesRead.data?.zones : undefined;
  const heatMarks = useHeatMarks(session);
  const coverageMarks = useCoverageMarks();
  const data = academies.data;
  // The "In view" list is the server's: once the map was moved (some branch is outside the box) the
  // list asks for the academies inside it, a cursor page at a time; until then it is every match.
  const moved = data ? data.branches.some((b) => !inBounds(b.at, bounds)) : false;
  const box = moved && bounds ? roundBox(bounds) : undefined;
  const { state: list, paging: listPaging } = useCursorList(
    "academies",
    "listAcademies",
    { ...filters, sort, ...(box ? { bounds: box } : {}) },
    { tableId: "map-list", getId: (row) => row.academy.id, enabled: data !== undefined },
  );

  /* What is chosen: in the address, so a link and a reload keep it (UI standard W7). */
  const selection = useMemo(() => parseSelection(new URLSearchParams(query).get("sel")), [query]);
  const [reveal, setReveal] = useState(selection ? 1 : 0);
  const [tab, setTab] = useState<AsideTab>(selection ? "details" : "layers");
  const [sheetView, setSheetView] = useState<"list" | "layers">("list");
  const cellId = selection?.kind === "cell" ? selection.id : null;

  // Where a chosen thing is on the map, for flying to it and for keeping it in view.
  const pointOf = (s: Selection): LngLat | null => {
    switch (s.kind) {
      case "academy":
        return data?.branches.find((b) => b.academy.id === s.id)?.at ?? null;
      case "area":
        return (
          reach.data?.areas.find((a) => a.areaId === s.id)?.centre ??
          session.profile.areas.find((a) => a.id === s.id)?.centre ??
          null
        );
      case "office":
        return reach.data?.offices.find((o) => o.officeId === s.id)?.centre ?? null;
      case "inspection":
        return data?.inspections.find((i) => i.id === s.id)?.at ?? null;
      case "gap":
        return coverage?.gaps.find((g) => g.id === s.id)?.at ?? null;
      case "venue":
        return coverage?.venues.find((v) => v.id === s.id)?.at ?? null;
      case "cell": {
        const cell = heat?.cells.find((c) => c.id === s.id);
        return cell ? centreOf(cell.polygon) : null;
      }
      default:
        return null;
    }
  };
  const pointRef = useRef(pointOf);
  pointRef.current = pointOf;

  /** Chooses something (or nothing): the aside moves to Details, and the map flies if asked. */
  const select = useCallback(
    (next: Selection | null, fly?: { at: LngLat | null; zoom?: number }) => {
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          if (next) out.set("sel", formatSelection(next));
          else out.delete("sel");
          return out;
        },
        { replace: true },
      );
      if (next) {
        setTab("details");
        setReveal((r) => r + 1);
        setSheetView("list");
        if (fly?.at)
          setFocus({
            key: `${formatSelection(next)}:${Date.now()}`,
            at: fly.at,
            ...(fly.zoom !== undefined ? { zoom: fly.zoom } : {}),
          });
      } else setTab("layers");
    },
    [setParams],
  );
  const selectRef = useRef(select);
  selectRef.current = select;

  // Every way the app opens a record of the map as a drawer (a link, the search, the Assistant,
  // something inside the details) ends in this aside while the map is on screen.
  useEffect(
    () =>
      registerSurface((ref) => {
        const next = { kind: ref.kind as SelectionKind, id: ref.id };
        selectRef.current(next, { at: pointRef.current(next) });
      }),
    [],
  );
  // An address that still names a drawer for a record of the map is moved into the aside.
  const drawerRaw = params.getAll(DRAWER_PARAM).join("\n");
  useEffect(() => {
    const top = parseDrawers(drawerRaw ? drawerRaw.split("\n") : []).at(-1);
    if (!top || !redirectsToAside(top)) return;
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        out.delete(DRAWER_PARAM);
        out.set("sel", formatSelection({ kind: top.kind as SelectionKind, id: top.id }));
        return out;
      },
      { replace: true },
    );
    setTab("details");
    setReveal((r) => r + 1);
  }, [drawerRaw, setParams]);

  // Escape clears the choice, unless something else that Escape closes is open.
  const drawingNow = drawing && view.figures === "coverage";
  useEffect(() => {
    if (!selection) return;
    const onKey = (e: KeyboardEvent) => {
      if (!clearsSelection(e.key, selection) || e.defaultPrevented || drawingNow) return;
      if (
        document.querySelector(
          '[role="dialog"], [role="menu"], [role="listbox"], [aria-expanded="true"][aria-haspopup]',
        )
      )
        return;
      selectRef.current(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection, drawingNow]);

  // A gap that left the view (a longer drive time, another office) is no longer chosen.
  const liveChosen = chosen.filter((id) => coverage?.gaps.some((g) => g.id === id));
  const toggleGap = (id: string) => {
    // A place ticked or unticked by hand is no longer what the drawn line held.
    setDrawn(null);
    setChosen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  const clearChosen = () => {
    setDrawn(null);
    setChosen([]);
  };
  const onDrawn = (polygon: readonly LngLat[]) =>
    drawnArea.mutate(
      { sport: coverageSport, minutes: view.minutes, polygon, ...scope },
      {
        onSuccess: (area) => {
          setDrawing(false);
          setChosen(area.gapIds);
          setDrawn({ polygon, km2: area.km2 });
        },
        onError: () => notify.error(t("oversight.coverage.draw.failed")),
      },
    );

  const figureName =
    view.figures === null
      ? t("oversight.map.mode.pins")
      : view.figures === "participation"
        ? t("oversight.heat.metric.participation")
        : view.figures === "children"
          ? t("oversight.map.layers.children", {
              from: session.profile.ages.from,
              to: session.profile.ages.to,
            })
          : t(`oversight.map.layers.${view.figures}`);

  const marks = useMemo(() => {
    const clusters: MapCluster[] = [];
    const wide: MapCluster[] = [];
    const pins: MapPin[] = [];
    let shapes: MapShape[] = [];
    let levels = 5;
    if (!data) return { clusters, wide, pins, shapes, levels };

    // What a ring carries: the academies and their band mix, an area figure, or the first marker
    // layer when neither shows. The other marker layers are lines under its name.
    const noteLayers = NOTE_LAYERS.filter((l) => view.layers.includes(l));
    const carrier: "academies" | "overdue" | "expiries" | NoteLayer | null =
      view.figures === "overdue" || view.figures === "expiries"
        ? view.figures
        : view.figures !== null
          ? null
          : view.layers.includes("academies")
            ? "academies"
            : (noteLayers[0] ?? null);
    const ring = (g: Group, id: string, name: string): MapCluster | null => {
      if (carrier === null) return null;
      const notes = noteLayers
        .filter((l) => l !== carrier && noteCount(g, l) > 0)
        .map((l) => t(`oversight.map.note.${l}`, { count: noteCount(g, l) }));
      const base = { id, name, at: g.centre, notes };
      if (carrier === "academies")
        return g.academies > 0
          ? { ...base, count: g.academies, bands: g.bands, attention: g.bands.below > 0 }
          : null;
      if (carrier === "overdue") {
        const value = g.inspectionsOverdue;
        const size =
          value.kind === "exact"
            ? value.n
            : value.band === "none"
              ? 0
              : value.band === "under"
                ? 1
                : value.floor;
        return {
          ...base,
          count: size,
          text: safety(value),
          label: t("oversight.map.ring.overdue", { name, value: safety(value) }),
        };
      }
      if (carrier === "expiries")
        return {
          ...base,
          count: g.licences.expiring,
          label: t("oversight.map.ring.expiries", { name, count: g.licences.expiring }),
        };
      const count = noteCount(g, carrier);
      return count > 0
        ? { ...base, count, label: t(`oversight.map.ring.${carrier}`, { name, count }) }
        : null;
    };
    for (const a of data.areas) {
      const c = ring(a, a.areaId, names.area(a.areaId));
      if (c) clusters.push(c);
    }
    for (const o of data.offices) {
      const c = ring(o, o.officeId, names.office(o.officeId));
      if (c) wide.push(c);
    }

    if (heat) {
      const m = heatMarks(heat, cellId);
      shapes = m.shapes;
      levels = heat.bins.length;
      clusters.push(...m.clusters);
      wide.push(...m.wide);
      // Hexagons cannot be told apart from far out: there the same layer's figure by office
      // rings each office (the server's own by-area answer), and the hexagons take over closer in.
      if (heat.showAs === "cells" && areaHeat) wide.push(...heatMarks(areaHeat, null).wide);
    }
    if (coverage) {
      const m = coverageMarks(coverage, liveChosen, view.figures === "coverage");
      shapes = [...shapes, ...m.shapes];
      pins.push(...m.pins);
    }

    if (view.layers.includes("branches"))
      for (const b of data.branches) {
        const inspection = data.inspections.find((i) => i.academy.id === b.academy.id);
        pins.push({
          id: `academy:${b.academy.id}:${b.branchId}`,
          at: b.at,
          kind: "branch",
          band: b.band,
          licence: view.pinsBy === "licence" ? b.licence : undefined,
          name: text(b.academy.name),
          // Below standard needs attention now: a soft ring pulse, the lowest score first.
          attention: b.band === "below",
          priority: b.score ?? 0,
          label: t("oversight.map.pin.branch", {
            academy: text(b.academy.name),
            branch: text(b.name),
            band: td(`oversight.band.${session.profile.terms.bands}.${b.band}`, b.band),
            status: td(`oversight.licence.status.${b.licence}`, b.licence),
          }),
          card: <BranchCard branch={b} inspection={inspection} />,
        });
      }
    if (view.layers.includes("inspections"))
      for (const i of data.inspections)
        pins.push({
          id: `inspection:${i.id}`,
          at: i.at,
          kind: "inspection",
          label: t("oversight.map.inspection", {
            academy: text(i.academy.name),
            time: i.time,
            status: td(`oversight.visit.status.${i.status}`, i.status),
          }),
        });
    if (view.layers.includes("offices"))
      for (const o of data.offices)
        pins.push({
          id: `office:${o.officeId}`,
          at: o.centre,
          kind: "office",
          text: names.office(o.officeId),
          label: t("oversight.map.pin.office", {
            name: names.office(o.officeId),
            count: o.academies,
          }),
        });
    if (view.layers.includes("areas")) {
      // The areas in view and the wider areas they lie in, by name. While an area's ring shows,
      // the ring names it.
      const byId = new Map(session.profile.areas.map((a) => [a.id, a]));
      const named = new Set<string>();
      for (const a of data.areas)
        for (let at = byId.get(a.areaId); at; at = at.parentId ? byId.get(at.parentId) : undefined)
          named.add(at.id);
      for (const id of named) {
        const area = byId.get(id);
        if (!area) continue;
        pins.push({
          id: `area:${id}`,
          namedBy: id,
          at: area.centre,
          kind: "label",
          text: text(area.name),
          label: t("oversight.map.openArea", { name: text(area.name) }),
        });
      }
    }
    if (zones)
      shapes = [
        ...shapes,
        ...zones.map((z) => ({ id: `zone:${z.id}`, polygon: z.polygon, level: "empty" as const })),
      ];
    return { clusters, wide, pins, shapes, levels };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the words follow the language through `t`
  }, [data, heat, areaHeat, coverage, zones, view, cellId, liveChosen.join(), t, session]);

  /** A press on a mark of the map chooses it, and its details open in the aside (W9). */
  const onSelect = (kind: "cluster" | "wide" | "pin" | "shape", id: string) => {
    const next =
      kind === "shape"
        ? shapeSelection(id)
        : kind === "pin"
          ? pinSelection(id)
          : clusterSelection(kind, id);
    if (!next) return;
    // An office's ring also flies in, so it splits into its areas; an area's ring cannot split
    // further and lists its academies in the aside.
    select(next, kind === "wide" ? { at: pointOf(next), zoom: SPLIT_ZOOM } : undefined);
  };

  const setMode = (mode: MapMode) => {
    if (mode === modeOf(view.figures)) return;
    setDrawing(false);
    if (selection?.kind === "cell" || selection?.kind === "gap") select(null);
    change({
      figures: mode === "pins" ? null : mode === "heat" ? "participation" : "coverage",
      month: null,
    });
  };

  const sportWords = inSentence(td(`oversight.sport.${coverageSport}`, coverageSport));
  const legendLine =
    view.figures === "coverage"
      ? t("oversight.surface.legend.coverage", { minutes: view.minutes, sport: sportWords })
      : heat
        ? t(`oversight.heat.headline.${heat.metric}`)
        : t("oversight.surface.legend.pins");

  const legend = <LegendBody asOf={data?.asOf.at} coverage={coverage} heat={heat} view={view} />;
  const layers = (
    <LayersBody
      data={data}
      legend={legend}
      session={session}
      venues={view.layers.includes("venues") ? coverage?.venues.length : undefined}
      view={view}
      onChange={(patch) => {
        if ("figures" in patch && (selection?.kind === "cell" || selection?.kind === "gap"))
          select(null);
        change(patch);
      }}
    />
  );
  const figures =
    view.figures === "coverage" ? (
      coverage ? (
        <Block title={figureName}>
          <p
            className="mb-3 text-xs text-muted"
            id="coverage-draw-help"
            role={drawingNow ? "status" : undefined}
          >
            {drawingNow ? t("oversight.coverage.draw.hint") : t("oversight.coverage.draw.keyboard")}
          </p>
          <CoverageFigures
            chosen={liveChosen}
            data={coverage}
            drawn={drawn ? { km2: drawn.km2 } : null}
            onClear={clearChosen}
            onToggle={toggleGap}
          />
        </Block>
      ) : coverageRead.isError ? (
        <LoadError error={coverageRead.error} onRetry={() => void coverageRead.refetch()} />
      ) : null
    ) : metric !== null ? (
      heat ? (
        <Block title={figureName}>
          <HeatFigures
            byArea={heatByArea}
            cellId={cellId}
            view={heat}
            onPick={(id) => {
              const cell = heat.cells.find((c) => c.id === id);
              select(
                { kind: "cell", id },
                { at: cell ? centreOf(cell.polygon) : null, zoom: 10.5 },
              );
            }}
          />
        </Block>
      ) : heatRead.isError ? (
        <LoadError error={heatRead.error} onRetry={() => void heatRead.refetch()} />
      ) : null
    ) : null;

  const chooseAcademy = (row: RegisterRow) =>
    select(
      { kind: "academy", id: row.academy.id },
      { at: data?.branches.find((b) => b.academy.id === row.academy.id)?.at ?? null },
    );
  const choosePlace = (kind: "office" | "area", id: string, at: LngLat) => {
    // A place in the list filters the map to it and flies there; a second press clears it.
    change({ scope: view.scope === id ? null : id });
    select({ kind, id }, { at, zoom: kind === "office" ? SPLIT_ZOOM : 10 });
  };

  const inView = data ? (box ? listPaging.total : data.matching) : undefined;
  const listHead = <ListHead data={data} inView={inView} sort={sort} onSort={setSort} />;
  const listBody = data ? (
    <div className="space-y-5">
      {figures}
      {figures ? <hr className="border-separator" /> : null}
      <ListBody
        bounds={bounds}
        data={data}
        list={list}
        paging={listPaging}
        selection={selection}
        session={session}
        view={view}
        onChooseAcademy={chooseAcademy}
        onChoosePlace={choosePlace}
      />
    </div>
  ) : academies.isError ? (
    <LoadError error={academies.error} onRetry={() => void academies.refetch()} />
  ) : null;
  const details = selection ? (
    <MapDetails
      chosenGaps={liveChosen}
      coverage={coverage}
      heat={heat}
      selection={selection}
      zones={zones}
      onClear={() => select(null)}
      onToggleGap={toggleGap}
    />
  ) : (
    <NothingChosen />
  );
  const monthSlider = heat ? (
    <MonthSlider heat={heat} onChange={(month) => change({ month })} />
  ) : null;

  const searchField = (narrow: boolean) => (
    <MapSearch
      className={narrow ? "w-40 shrink-0" : "w-52 shrink-0"}
      reach={reach.data}
      session={session}
      onFind={(hit) => {
        const next = { kind: hit.kind, id: hit.id } as Selection;
        select(next, { at: hit.at, zoom: hit.kind === "area" ? 10 : undefined });
      }}
    />
  );
  const modeSwitch = (
    <Segment
      aria-label={t("oversight.map.view.label")}
      selectedKey={modeOf(view.figures)}
      size="sm"
      onSelectionChange={(key) => setMode(MODES.find((m) => m === key) ?? "pins")}
    >
      {MODES.map((m) => (
        <Segment.Item key={m} id={m}>
          {t(`oversight.map.mode.${m}`)}
        </Segment.Item>
      ))}
    </Segment>
  );
  const moreMenu = (
    <MenuButton
      label={t("oversight.surface.more")}
      renderTrigger={(open) => (
        <IconButton label={t("oversight.surface.more")} onPress={open}>
          <Ellipsis aria-hidden className="size-4" />
        </IconButton>
      )}
      onAction={(key) => setDialog(key === "export" ? "export" : "import")}
    >
      {session.can.exportReports ? (
        <Dropdown.Item id="export" textValue={t("oversight.map.export")}>
          <ArrowDownToLine aria-hidden className="size-4" />
          {t("oversight.map.export")}
        </Dropdown.Item>
      ) : null}
      <Dropdown.Item id="import" textValue={t("oversight.map.import")}>
        <ArrowUpFromLine aria-hidden className="size-4" />
        {t("oversight.map.import")}
      </Dropdown.Item>
    </MenuButton>
  );

  const toolbar = (api: SurfaceApi) => (
    <>
      {api.mode === "docked" ? (
        <PanelToggle
          controls="map-list-panel"
          label={t(
            api.memory.start.open ? "oversight.surface.list.hide" : "oversight.surface.list.show",
          )}
          open={api.memory.start.open}
          side="start"
          onPress={() => api.toggle("start")}
        />
      ) : (
        <IconButton
          label={t("oversight.surface.sheet.show")}
          onPress={() => {
            setSheetView("list");
            api.sheet.setSnap(api.sheet.snap === "peek" ? "half" : "peek");
          }}
        >
          <ListUl aria-hidden className="size-4" />
        </IconButton>
      )}
      {api.mode === "sheet" ? (
        <IconButton
          label={t("oversight.map.layers")}
          onPress={() => {
            setSheetView("layers");
            api.sheet.setSnap("half");
          }}
        >
          <Layers3Diagonal aria-hidden className="size-4" />
        </IconButton>
      ) : null}
      {searchField(api.mode === "sheet")}
      <MapFilters reach={reach.data} session={session} view={view} onChange={change} />
      {modeSwitch}
      {view.figures === "coverage" ? (
        <Button
          aria-describedby="coverage-draw-help"
          aria-pressed={drawingNow}
          isDisabled={!coverage}
          size="sm"
          variant="secondary"
          onPress={() => setDrawing((on) => !on)}
        >
          <Pencil aria-hidden className="size-4" />
          {t(drawingNow ? "oversight.coverage.draw.stop" : "oversight.coverage.draw")}
        </Button>
      ) : null}
      {moreMenu}
      <span aria-hidden className="min-w-0 flex-1" />
      {api.mode === "docked" ? (
        <PanelToggle
          controls="map-aside-panel"
          label={t(
            api.memory.end.open ? "oversight.surface.aside.hide" : "oversight.surface.aside.show",
          )}
          open={api.memory.end.open}
          side="end"
          onPress={() => api.toggle("end")}
        />
      ) : null}
    </>
  );

  const reachPoints = useMemo<LngLat[]>(
    () => [
      ...(reach.data?.branches.map((b) => b.at) ?? []),
      ...(reach.data?.areas.map((a) => a.centre) ?? []),
    ],
    [reach.data],
  );

  const sheetBody = (api: SurfaceApi) =>
    selection ? (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-1 border-b border-separator px-2 pb-1">
          <Button size="sm" variant="ghost" onPress={() => select(null)}>
            <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("oversight.surface.sheet.back")}
          </Button>
        </div>
        <div className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-3 py-3">{details}</div>
      </div>
    ) : (
      <div className="flex min-h-0 flex-1 flex-col">
        {sheetView === "list" ? listHead : null}
        <div className="flex shrink-0 items-center gap-2 px-3 py-1.5">
          <Segment
            aria-label={t("oversight.surface.sheet.show")}
            selectedKey={sheetView}
            size="sm"
            onSelectionChange={(key) => {
              setSheetView(key === "layers" ? "layers" : "list");
              if (api.sheet.snap === "peek") api.sheet.setSnap("half");
            }}
          >
            <Segment.Item id="list">{t("oversight.map.inView")}</Segment.Item>
            <Segment.Item id="layers">{t("oversight.map.layers")}</Segment.Item>
          </Segment>
        </div>
        <div className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          {sheetView === "list" ? (
            <>
              {monthSlider}
              {listBody}
            </>
          ) : (
            layers
          )}
        </div>
      </div>
    );

  return (
    <div className="absolute inset-0">
      <h1 className="sr-only">{t("oversight.map.title")}</h1>
      <TopBarView>
        <AcademiesSwitch current="map" session={session} />
      </TopBarView>
      <WorkSurfaceLayout
        endId="map-aside-panel"
        endLabel={t("oversight.surface.aside.label")}
        kind="map"
        personId={session.official.id}
        revealEnd={reveal > 0 ? String(reveal) : null}
        sheetBody={sheetBody}
        sheetLabel={t("oversight.surface.list.label")}
        startId="map-list-panel"
        startLabel={t("oversight.surface.list.label")}
        toolbar={toolbar}
        end={
          <SelectionAside
            details={details}
            detailsLabel={t("oversight.surface.details.tab")}
            layers={layers}
            layersLabel={t("oversight.map.layers")}
            tab={tab}
            tabsLabel={t("oversight.surface.aside.label")}
            onTab={setTab}
          />
        }
        start={
          <>
            {listHead}
            {monthSlider}
            <div
              aria-label={t("oversight.map.inView")}
              className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-3 py-3"
              role="region"
              // A box that scrolls is reachable by keyboard (arrow keys scroll it once it has focus).
              tabIndex={0}
            >
              {listBody}
            </div>
          </>
        }
      >
        <LazyOversightMap
          surface
          ariaLabel={t("oversight.wall.mapLabel", { authority: session.authority.shortName })}
          clusters={marks.clusters}
          draw={
            view.figures === "coverage"
              ? {
                  active: drawingNow,
                  shape: drawn?.polygon ?? null,
                  onDrawn,
                  onCancel: () => setDrawing(false),
                }
              : undefined
          }
          fallback={<MapFailed />}
          fitKey={`${session.authority.id}|${data ? data.areas.map((a) => a.areaId).join() : ""}`}
          flush
          focus={focus}
          keepInView={selection ? pointOf(selection) : null}
          legend={legendLine}
          levels={marks.levels}
          padding={{ top: 72, bottom: 72, start: 72, end: 72 }}
          pins={marks.pins}
          reachPoints={reachPoints}
          selectedKey={selection ? markKey(selection) : null}
          shapes={marks.shapes}
          view={session.profile.map}
          wide={marks.wide}
          onBounds={setBounds}
          onSelect={onSelect}
        />
      </WorkSurfaceLayout>

      {dialog === "export" ? (
        <ExportSheet
          layerName={figureName}
          session={session}
          view={view}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "import" ? (
        <ImportSheet session={session} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}
