import { clsx } from "clsx";
import type {
  LngLat,
  MapAcademiesView,
  MapAreaCluster,
  MapBranchPin,
  MapOfficeCluster,
  OversightSession,
} from "@academorix/oversight-api";
import {
  useAcademies,
  useCoverage,
  useDrawnArea,
  usePlanningZones,
  useHeatmap,
  useMapAcademies,
} from "@academorix/oversight-api/react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Layers3Diagonal,
  ListCheck,
  ListUl,
  Pencil,
} from "@gravity-ui/icons";
import { Segment } from "@heroui-pro/react/segment";
import { Button } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import { AcademiesSwitch } from "@/components/academies-switch";
import { AsOfLine, BandChip, LicenceChip, LoadError, useSafetyText } from "@/components/kit";
import {
  LazyOversightMap,
  type MapBounds,
  type MapCluster,
  type MapPin,
  type MapShape,
} from "@/components/map";
import { Notice } from "@/components/notice";
import { OverlaySheet } from "@/components/overlay";
import { useDrawers } from "@/lib/drawer";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import {
  DEFAULT_COVERAGE_SPORT,
  metricOf,
  modeOf,
  parseMapView,
  withMapView,
  type MapMode,
  type MapView,
} from "@/lib/map-view";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";

import { CoverageFigures, useCoverageMarks } from "./map-layer-coverage";
import { HeatFigures, useHeatMarks } from "./map-layer-heat";
import { LayersBody } from "./map-layers";
import { InViewBody, LegendBody, MonthSlider } from "./map-panels";
import { Block, FloatPanel } from "./map-parts";
import { ExportSheet, ImportSheet, MapFilters, MapSearch } from "./map-tools";

/*
 * The map workspace (design canvas, boards CcMapLayers, CcMapExplore, CcMapAcademies, CcHeatmap,
 * CcCoverage; rules on CcGisRules). The map fills the whole region under the top bar and
 * everything else floats over it: the head with its tools and filters, the Layers panel, "In
 * view", "What you see" and the month slider. Places and aggregates, never a person: every mark
 * and number comes from the MAP domain, and a press on a mark opens its drawer over the scrim.
 * What is shown lives in the address (lib/map-view.ts), so a link reproduces the view.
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

/** Under this width the panels stop floating beside the map and open as sheets. */
const NARROW = 760;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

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

export function MapScreen({ session }: { session: OversightSession }) {
  const { t, td, text, inSentence } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const safety = useSafetyText();
  const { open: openDrawer } = useDrawers();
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

  const { ref: root, width } = useWidth();
  const narrow = width !== null && width < NARROW;
  const roomy = width !== null && width >= 1080;
  // Too little room between the panels for the month slider: it joins the start column.
  const tight = width !== null && width < 1180;
  const [layersOpen, setLayersOpen] = useState(true);
  const [listOpen, setListOpen] = useState(true);
  const [legendOpen, setLegendOpen] = useState(true);
  // On a narrow screen one panel at a time opens as a sheet over the scrim.
  const [sheet, setSheet] = useState<"layers" | "list" | "legend" | null>(null);
  const [dialog, setDialog] = useState<"export" | "import" | null>(null);
  const [bounds, setBounds] = useState<MapBounds | null>(null);
  const [focus, setFocus] = useState<{ key: string; at: readonly [number, number] } | null>(null);
  const [cellId, setCellId] = useState<string | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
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
  // The same call without filters: who is inside reach, for the search and the area chips.
  const reach = useMapAcademies({});
  const list = useAcademies({ ...filters, limit: 100 });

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
  const drawingNow = drawing && view.figures === "coverage";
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
        return g.academies > 0 ? { ...base, count: g.academies, bands: g.bands } : null;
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

  const onSelect = (kind: "cluster" | "wide" | "pin" | "shape", id: string) => {
    if (kind === "cluster") openDrawer({ kind: "area", id });
    else if (kind === "wide") openDrawer({ kind: "office", id });
    else if (kind === "shape" && id.startsWith("zone:")) return;
    else if (kind === "shape") {
      // A hexagon's figures are in the In view panel, beside the same figures as a list.
      setCellId(id);
      if (narrow) setSheet("list");
      else setListOpen(true);
    } else if (id.startsWith("academy:")) openDrawer({ kind: "academy", id: id.split(":")[1]! });
    else if (id.startsWith("inspection:"))
      openDrawer({ kind: "inspection", id: id.slice("inspection:".length) });
    else if (id.startsWith("office:")) openDrawer({ kind: "office", id: id.slice(7) });
    else if (id.startsWith("area:")) openDrawer({ kind: "area", id: id.slice(5) });
    else if (id.startsWith("gap:")) toggleGap(id.slice(4));
  };

  const setMode = (mode: MapMode) => {
    if (mode === modeOf(view.figures)) return;
    setCellId(null);
    setDrawing(false);
    change({
      figures: mode === "pins" ? null : mode === "heat" ? "participation" : "coverage",
      month: null,
    });
  };

  const startWidth = roomy ? 352 : 288;
  const share = width !== null && width - startWidth - 320 - 2 * 56 >= 360 ? 1 : 0.5;
  const sportWords = inSentence(td(`oversight.sport.${coverageSport}`, coverageSport));
  const subtitle =
    view.figures === "coverage"
      ? t("oversight.coverage.headline", { sport: sportWords, minutes: view.minutes })
      : heat
        ? t(`oversight.heat.headline.${heat.metric}`)
        : data
          ? t("oversight.map.head.count", { total: n(data.total) })
          : t("oversight.map.places");

  const layers = (
    <LayersBody
      data={data}
      session={session}
      venues={view.layers.includes("venues") ? coverage?.venues.length : undefined}
      view={view}
      onChange={(patch) => {
        if ("figures" in patch) setCellId(null);
        change(patch);
      }}
      onMode={setMode}
    />
  );
  const legend = <LegendBody asOf={data?.asOf.at} coverage={coverage} heat={heat} view={view} />;
  const figures =
    view.figures === "coverage" ? (
      coverage ? (
        <Block title={figureName}>
          <CoverageFigures
            chosen={liveChosen}
            data={coverage}
            drawn={drawn ? { km2: drawn.km2 } : null}
            onClear={clearChosen}
            onToggle={toggleGap}
          />
        </Block>
      ) : coverageRead.isError ? (
        <LoadError onRetry={() => void coverageRead.refetch()} />
      ) : null
    ) : metric !== null ? (
      heat ? (
        <Block title={figureName}>
          <HeatFigures byArea={heatByArea} cellId={cellId} view={heat} onPick={setCellId} />
        </Block>
      ) : heatRead.isError ? (
        <LoadError onRetry={() => void heatRead.refetch()} />
      ) : null
    ) : null;
  const inView = data ? (
    <div className="space-y-5">
      {figures}
      {figures ? <hr className="border-separator" /> : null}
      <InViewBody bounds={bounds} data={data} list={list} session={session} view={view} />
    </div>
  ) : academies.isError ? (
    <LoadError onRetry={() => void academies.refetch()} />
  ) : null;
  const filterRow = (
    <MapFilters reach={reach.data} session={session} view={view} onChange={change} />
  );
  const counts = data ? (
    <p className="text-xs text-muted">
      {t("oversight.map.inView.counts", { matching: n(data.matching), total: n(data.total) })}
    </p>
  ) : null;
  const search = (
    <MapSearch
      className={narrow ? "w-full" : undefined}
      reach={reach.data}
      session={session}
      onFind={(hit) => {
        setFocus({ key: `${hit.kind}:${hit.id}:${Date.now()}`, at: hit.at });
        openDrawer({ kind: hit.kind, id: hit.id });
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

  return (
    <div ref={root} className="absolute inset-0">
      <h1 className="sr-only">{t("oversight.map.title")}</h1>
      <LazyOversightMap
        flush
        ariaLabel={t("oversight.wall.mapLabel", { authority: session.authority.shortName })}
        className="isolate"
        clusters={marks.clusters}
        controls="bottom"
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
        focus={focus}
        levels={marks.levels}
        pins={marks.pins}
        selectedId={null}
        shapes={marks.shapes}
        view={session.profile.map}
        wide={marks.wide}
        padding={
          narrow
            ? { top: 300, bottom: heat ? 220 : 90, start: 56, end: 56 }
            : {
                top: 230,
                bottom: heat && !tight ? 210 : 64,
                // The marks are fitted between the panels while a middle is left; on a narrower
                // screen half under them, so the map is not pushed too far out (the panels fold).
                start: (listOpen || legendOpen ? startWidth : 0) * share + 56,
                end: (layersOpen ? 320 : 0) * share + 56,
              }
        }
        onBounds={setBounds}
        onSelect={onSelect}
      />

      <div className="pointer-events-none absolute inset-0 flex flex-col gap-3 p-3">
        <header className="pointer-events-auto space-y-2.5 rounded-surface bg-overlay px-4 py-3 shadow-overlay">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <p aria-hidden className="type-page-title text-2xl leading-none">
                {t("oversight.map.title")}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                <span>
                  {subtitle}
                  {view.figures === null && data ? ` · ${t("oversight.map.places")}` : ""}
                </span>
                {data ? <AsOfLine at={data.asOf.at} /> : null}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <AcademiesSwitch current="map" session={session} />
              {modeSwitch}
              {narrow ? null : search}
              {session.can.exportReports ? (
                <Button
                  aria-label={narrow ? t("oversight.map.export") : undefined}
                  isIconOnly={narrow}
                  size="sm"
                  variant="secondary"
                  onPress={() => setDialog("export")}
                >
                  <ArrowDownToLine aria-hidden className="size-4" />
                  {narrow ? null : t("oversight.map.export")}
                </Button>
              ) : null}
              <Button
                aria-label={narrow ? t("oversight.map.import") : undefined}
                isIconOnly={narrow}
                size="sm"
                variant="secondary"
                onPress={() => setDialog("import")}
              >
                <ArrowUpFromLine aria-hidden className="size-4" />
                {narrow ? null : t("oversight.map.import")}
              </Button>
              {view.figures === "coverage" ? (
                <Button
                  aria-label={
                    narrow
                      ? t(drawingNow ? "oversight.coverage.draw.stop" : "oversight.coverage.draw")
                      : undefined
                  }
                  aria-describedby="coverage-draw-help"
                  aria-pressed={drawingNow}
                  isDisabled={!coverage}
                  isIconOnly={narrow}
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    setSheet(null);
                    setDrawing((on) => !on);
                  }}
                >
                  <Pencil aria-hidden className="size-4" />
                  {narrow
                    ? null
                    : t(drawingNow ? "oversight.coverage.draw.stop" : "oversight.coverage.draw")}
                </Button>
              ) : null}
              {narrow ? null : (
                <Button
                  aria-pressed={layersOpen}
                  size="sm"
                  variant={layersOpen ? "primary" : "secondary"}
                  onPress={() => setLayersOpen((v) => !v)}
                >
                  <Layers3Diagonal aria-hidden className="size-4" />
                  {t("oversight.map.layers")}
                </Button>
              )}
            </div>
          </div>
          {drawingNow ? (
            <p className="text-xs" id="coverage-draw-help" role="status">
              {t("oversight.coverage.draw.hint")}
            </p>
          ) : view.figures === "coverage" ? (
            // Drawing is pointer only; the ticks in the list are the keyboard's way to the same choice.
            <p className="text-xs text-muted" id="coverage-draw-help">
              {t("oversight.coverage.draw.keyboard")}
            </p>
          ) : null}
          {narrow ? (
            <>
              {search}
              <div className="flex flex-wrap items-center gap-2">
                {filterRow}
                <Button size="sm" variant="secondary" onPress={() => setSheet("layers")}>
                  <Layers3Diagonal aria-hidden className="size-4" />
                  {t("oversight.map.layers")}
                </Button>
                <Button size="sm" variant="secondary" onPress={() => setSheet("list")}>
                  <ListUl aria-hidden className="size-4" />
                  {t("oversight.map.inView")}
                </Button>
                <Button size="sm" variant="ghost" onPress={() => setSheet("legend")}>
                  {t("oversight.map.legend.title")}
                </Button>
              </div>
              {view.scope || view.sport || view.band || view.status ? counts : null}
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              {filterRow}
              {counts}
            </div>
          )}
        </header>

        {academies.isError && !data ? (
          <div className="pointer-events-auto mx-auto w-full max-w-md rounded-surface bg-overlay p-4 shadow-overlay">
            <LoadError onRetry={() => void academies.refetch()} />
          </div>
        ) : null}

        {narrow ? (
          // The zoom buttons keep the bottom end corner.
          <div className="mt-auto me-12 pb-8">
            {heat ? <MonthSlider heat={heat} onChange={(month) => change({ month })} /> : null}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 items-stretch gap-3">
            <div className={`flex min-h-0 ${roomy ? "w-88" : "w-72"} shrink-0 flex-col gap-3`}>
              <FloatPanel
                className="min-h-24 flex-initial"
                count={data ? n(data.matching) : undefined}
                open={listOpen}
                title={t("oversight.map.inView")}
                onToggle={() => setListOpen((v) => !v)}
              >
                {inView}
              </FloatPanel>
              <FloatPanel
                className={clsx("max-h-[45%] shrink", legendOpen ? "min-h-40" : "min-h-11")}
                open={legendOpen}
                title={t("oversight.map.legend.title")}
                onToggle={() => setLegendOpen((v) => !v)}
              >
                {legend}
              </FloatPanel>
              {heat && tight ? (
                <MonthSlider heat={heat} onChange={(month) => change({ month })} />
              ) : null}
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-end pb-8">
              {heat && !tight ? (
                <MonthSlider heat={heat} onChange={(month) => change({ month })} />
              ) : null}
            </div>
            {layersOpen ? (
              // The zoom buttons sit under the panel, at the map's bottom end.
              <div className="flex min-h-0 w-80 shrink-0 flex-col pb-24">
                <FloatPanel
                  open
                  className="min-h-0"
                  title={t("oversight.map.layers")}
                  onToggle={() => setLayersOpen(false)}
                >
                  {layers}
                </FloatPanel>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {narrow && sheet ? (
        <OverlaySheet
          title={
            sheet === "layers"
              ? t("oversight.map.layers")
              : sheet === "list"
                ? t("oversight.map.inView")
                : t("oversight.map.legend.title")
          }
          onClose={() => setSheet(null)}
        >
          {sheet === "layers" ? layers : sheet === "list" ? inView : legend}
        </OverlaySheet>
      ) : null}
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
