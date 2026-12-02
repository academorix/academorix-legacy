import { VenueStrings } from "../venue-strings";
import type { VenueScheduleSpace } from "@academorix/api";
import type { Id } from "@academorix/domain";
import {
  calibratePlacement,
  checkPins,
  checkVenue,
  emptyVenue,
  linkSpace,
  nextSpaceId,
  renameSpace,
  SAMPLE_VENUES,
  sampleVenue,
  tally,
  uniqueName,
  type Vec2,
  type VenueModel,
} from "@academorix/venue";
import type { VenueView } from "@academorix/venue/scene";
import { ArrowLeft, ArrowsExpand, Compass, Minus, Plus, Target } from "@gravity-ui/icons";
import { Button, Dropdown } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud";
import { useLeaveGuard } from "@/components/dashboard/drawer";
import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import { Notice as NoticeStrip } from "@/components/platform/notice";
import { useT } from "@/components/i18n/i18n";

import { LazyVenue3D } from "../venue-3d";
import { DockedPanel } from "./docked-panel";
import { EditorAside, type AsideTab } from "./editor-aside";
import { EditorLibrary, kindForResource } from "./editor-library";
import { EditorPlan, type EditorPlanApi } from "./editor-plan";
import { EditorToolbar, type MoreAction } from "./editor-toolbar";
import { MetreField } from "./fields";
import { plainName, useKindLabel } from "./kind-label";
import { DEFAULT_LAYERS, type PlanLayers } from "./layers";
import {
  activeBuilding,
  buildingAt,
  levelOf,
  multiLevelBuildings,
  type BuildingLevels,
} from "./level-view";
import { PhoneSheet, type SheetState, type SheetView } from "./phone-sheet";
import { placeKind } from "./place";
import { SurfaceControls, type SurfaceControl } from "./surface-controls";
import type { CalibrationPoints, EditorMode, EditorTool, Selection } from "./types";
import { UnderlayKeepContext, useStoredUnderlay } from "./use-stored-underlay";
import { usePanels, useElementWidth } from "./use-panels";
import { useVenueDescribe } from "./use-venue-describe";
import { useVenueEditor, type VenueEditor } from "./use-venue-editor";
import { useVenueCrumb } from "../use-venue-crumb";

/*
 * The venue editor (Venue in 3D, step 2; VENUE-3D-REQUIREMENTS E1, E3, E4, E7). Draw a venue to scale: pick a
 * space from the library, place it, move, turn and resize it with snapping; draw buildings and levels; trace
 * over a picture or a DXF; see the Plan and the 3D scene as you go; the draft saves itself and Publish makes it
 * live. A work surface (W1 to W12): the rail folds, no page header, one 48 px toolbar, the library docked at the
 * start and the aside at the end, both resizable and pushing the surface (one bottom sheet on a narrow screen),
 * the controls in one stack at the bottom end corner. Only a manager (the server's `canManage`) edits.
 * Places only: no person is drawn or named here.
 */

const NO_SPACES: VenueScheduleSpace[] = [];

/**
 * The save found the draft changed on the server (the person's own edits are kept). `use-venue-editor` returns
 * these two; read through a local type so this file compiles whichever side lands first.
 */
type Conflict = { serverDraftVersion: number } | null;
type ConflictChoice = "keep-mine" | "use-server";
type WithConflict = { conflict?: Conflict; resolveConflict?(choice: ConflictChoice): void };

function VenueEditorBody() {
  const t = useT();
  const params = useParams();
  const venueId = (params.venueId ?? "") as Id<"resource">;
  const wide = useMediaQuery("(min-width: 1024px)");
  useShellChrome("canvas", wide);
  const navigate = useNavigate();
  const editor = useVenueEditor(venueId);
  useVenueCrumb(editor.summary?.name);
  const leave = useLeaveGuard(editor.dirty || editor.saveState === "saving");
  const back = `/academy/facilities/venue-bench?venue=${encodeURIComponent(venueId)}`;

  if (editor.failed)
    return (
      <Notice
        action={t("console.venueEditor.retry")}
        body={t("console.venueEditor.loadFailed")}
        onAction={editor.reload}
      />
    );
  if (editor.loading || !editor.listed)
    return (
      <p className="p-8 text-center type-small text-muted" role="status">
        {t("console.venueEditor.loading")}
      </p>
    );
  if (!editor.summary)
    return (
      <Notice
        action={t("console.venueEditor.backToBench")}
        body={t("console.venueEditor.notFound")}
        onAction={() => void navigate("/academy/facilities/venue-bench")}
      />
    );
  if (!editor.canManage)
    return (
      <Notice
        action={t("console.venueEditor.backToVenue")}
        body={t("console.venueEditor.viewOnly", { venue: editor.summary.name })}
        onAction={() => void navigate(back)}
      />
    );
  if (!editor.model)
    return (
      <>
        <StartScreen
          editor={editor}
          venue={editor.summary.name}
          onBack={() => void navigate(back)}
        />
        {leave.prompt}
      </>
    );
  return (
    <>
      <EditorShell
        back={() => leave.guard(() => void navigate(back))}
        editor={editor}
        model={editor.model}
        venue={editor.summary.name}
      />
      {leave.prompt}
    </>
  );
}

function Notice({ body, action, onAction }: { body: string; action: string; onAction(): void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="type-heading-sm">{body}</p>
      <Button size="sm" variant="secondary" onPress={onAction}>
        {action}
      </Button>
    </div>
  );
}

// --- a venue that is not set up: start empty (the plot size) or from a sample -------------------------

function StartScreen({
  editor,
  venue,
  onBack,
}: {
  editor: VenueEditor;
  venue: string;
  onBack(): void;
}) {
  const t = useT();
  const [w, setW] = useState(100);
  const [d, setD] = useState(60);
  return (
    <div
      className="flex h-full flex-col items-center justify-center gap-6 p-8"
      data-testid="editor-start"
    >
      <div className="flex max-w-xl flex-col gap-1 text-center">
        <h2 className="type-heading-sm">{t("console.venueEditor.start.title", { venue })}</h2>
        <p className="type-small text-muted">{t("console.venueEditor.start.body")}</p>
      </div>
      <div className="grid w-full max-w-xl gap-4 sm:grid-cols-2">
        <section className="flex flex-col gap-3 rounded-surface border border-separator p-4">
          <h3 className="type-label">{t("console.venueEditor.start.empty")}</h3>
          <p className="type-small text-muted">{t("console.venueEditor.start.emptyHint")}</p>
          <div className="grid grid-cols-2 gap-3">
            <MetreField
              label={t("console.venueEditor.plot.width")}
              max={2000}
              min={10}
              testId="start-width"
              unit="meter"
              value={w}
              onChange={setW}
            />
            <MetreField
              label={t("console.venueEditor.plot.depth")}
              max={2000}
              min={10}
              testId="start-depth"
              unit="meter"
              value={d}
              onChange={setD}
            />
          </div>
          <Button
            className="self-start"
            data-testid="start-empty"
            variant="primary"
            onPress={() => editor.start(emptyVenue(venue, [w, d]))}
          >
            {t("console.venueEditor.start.emptyAction")}
          </Button>
        </section>
        <section className="flex flex-col gap-3 rounded-surface border border-separator p-4">
          <h3 className="type-label">{t("console.venueEditor.start.sample")}</h3>
          <p className="type-small text-muted">{t("console.venueEditor.start.sampleHint")}</p>
          <Dropdown>
            <Button className="self-start" data-testid="start-sample" variant="secondary">
              {t("console.venueEditor.start.sampleAction")}
            </Button>
            <Dropdown.Popover placement="bottom start">
              <Dropdown.Menu
                aria-label={t("console.venueEditor.start.sample")}
                onAction={(k) => {
                  const s = sampleVenue(String(k));
                  if (s) editor.start({ ...s.model, name: venue });
                }}
              >
                {SAMPLE_VENUES.map((s) => (
                  <Dropdown.Item key={s.key} id={s.key} textValue={s.label}>
                    <span className="flex w-full flex-col">
                      <span>{s.label}</span>
                      <span className="type-caption text-muted">{s.blurb}</span>
                    </span>
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        </section>
      </div>
      <Button size="sm" variant="ghost" onPress={onBack}>
        <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("console.venueEditor.backToVenue")}
      </Button>
    </div>
  );
}

// --- the editor ---------------------------------------------------------------------------------

function EditorShell({
  editor,
  model,
  venue,
  back,
}: {
  editor: VenueEditor;
  model: VenueModel;
  venue: string;
  back(): void;
}) {
  const t = useT();
  const kindLabel = useKindLabel();
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [mode, setMode] = useState<EditorMode>(reduce ? "plan" : "side");
  const [tool, setTool] = useState<EditorTool>("select");
  const [selectionRaw, setSelection] = useState<Selection>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [snap, setSnap] = useState(true);
  // the level each building shows: per building, never one number for all (outdoor spaces always show)
  const [levelBy, setLevelBy] = useState<BuildingLevels>({});
  const [layers, setLayers] = useState<PlanLayers>(DEFAULT_LAYERS);
  const [tab, setTab] = useState<AsideTab>("properties");
  const [no3d, setNo3d] = useState(false);
  // the tracing picture: kept in this browser's own storage, never in the venue (E3)
  const {
    underlay,
    setUnderlay,
    keep: underlayKeep,
  } = useStoredUnderlay(editor.summary?.venueId ?? "");
  const [aligning, setAligning] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [points, setPoints] = useState<CalibrationPoints>({ a: null, b: null });
  const planApi = useRef<EditorPlanApi>(null);
  const view3d = useRef<VenueView | null>(null);
  const [turned, setTurned] = useState(false);

  // the save found the draft changed elsewhere: the person's edits stay; they choose (kept apart from the hook's type)
  const { conflict = null, resolveConflict } = editor as VenueEditor & WithConflict;

  // --- panels: docked, resizable, pushing the surface; one bottom sheet when narrow (W5, W10) --------
  const root = useRef<HTMLDivElement>(null);
  const container = useElementWidth(root);
  const panels = usePanels(container);
  const [sheet, setSheet] = useState<SheetState>("peek");
  const [sheetView, setSheetView] = useState<SheetView>("list");
  const listShown = panels.sheet ? sheet !== "peek" && sheetView === "list" : panels.list.open;
  const asideShown = panels.sheet ? sheet !== "peek" && sheetView === "aside" : panels.aside.open;
  const showSheet = useCallback((view: SheetView) => {
    setSheetView(view);
    setSheet((cur) => (cur === "peek" ? "half" : cur));
  }, []);
  const toggleSheet = (view: SheetView) => {
    if (sheet !== "peek" && sheetView === view) setSheet("peek");
    else showSheet(view);
  };
  const { sheet: sheetMode, aside: asidePanel, setOpen: setPanelOpen } = panels;
  const openAside = useCallback(() => {
    if (sheetMode) showSheet("aside");
    else if (!asidePanel.open) setPanelOpen("aside", true);
  }, [asidePanel.open, setPanelOpen, sheetMode, showSheet]);
  const openAsideOn = (next: AsideTab) => {
    setTab(next);
    openAside();
  };

  // --- derived --------------------------------------------------------------------------------------
  const schedule: VenueScheduleSpace[] = editor.shape?.scheduleSpaces ?? NO_SPACES;
  const checks = useMemo(
    () =>
      checkVenue(
        model,
        schedule.map((s) => ({ id: s.id, name: s.name, kind: s.kind })),
      ),
    [model, schedule],
  );
  const failing = tally(checks).fail;
  const pins = useMemo(() => checkPins(model, checks), [model, checks]);
  const selection: Selection = useMemo(() => {
    const s = selectionRaw;
    if (!s) return null;
    const there =
      s.type === "space"
        ? model.spaces.some((x) => x.id === s.id)
        : s.type === "building"
          ? model.buildings.some((x) => x.id === s.id)
          : s.type === "gate"
            ? model.gates.some((x) => x.id === s.id)
            : model.paths.some((x) => x.id === s.id);
    return there ? s : null;
  }, [selectionRaw, model]);
  const levelName = (buildingId: string | null, lv: number | null) => {
    if (!buildingId || lv === null) return null;
    const b = model.buildings.find((x) => x.id === buildingId);
    return b ? `${b.name} · ${b.levels[lv]?.name ?? ""}` : null;
  };
  const setLevel = useCallback(
    (buildingId: string, level: number) => setLevelBy((cur) => ({ ...cur, [buildingId]: level })),
    [],
  );
  const levelBuilding = activeBuilding(model, selection);
  const nameBuilding = multiLevelBuildings(model).length > 1;

  const select = useCallback(
    (s: Selection) => {
      setSelection(s);
      if (!s) return;
      setTab("properties");
      openAside();
      if (s.type === "space") {
        const sp = model.spaces.find((x) => x.id === s.id);
        // choosing a room on another floor shows that floor of its building
        if (sp?.buildingId && sp.level !== null) setLevel(sp.buildingId, sp.level);
      }
    },
    [model.spaces, openAside, setLevel],
  );
  // a row of the list (or of the checks) flies the plan to its shape and chooses it (W9)
  const selectAndShow = useCallback(
    (s: Selection) => {
      select(s);
      if (s?.type === "space") {
        const sp = model.spaces.find((x) => x.id === s.id);
        if (sp) planApi.current?.panTo([sp.rect[0] + sp.rect[2] / 2, sp.rect[1] + sp.rect[3] / 2]);
      }
    },
    [model.spaces, select],
  );

  // "Describe it" (E5): the Assistant's draft waits here until "Use this draft" (one undoable step)
  const describe = useVenueDescribe(
    editor.summary?.venueId,
    model,
    editor.commit,
    () => {
      setSelection(null);
      setLevelBy({});
    },
    editor.undo,
  );

  // Escape clears the choice (W7); undo and redo from the keyboard
  useEffect(() => {
    const inField = (e: KeyboardEvent) =>
      Boolean(
        (e.target as HTMLElement | null)?.closest(
          "input,textarea,select,[contenteditable],[role=dialog],[role=menu],[role=listbox]",
        ),
      );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !inField(e) && selection) {
        setSelection(null);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !inField(e)) {
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) {
          e.preventDefault();
          editor.undo();
        } else if ((k === "z" && e.shiftKey) || k === "y") {
          e.preventDefault();
          editor.redo();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection, editor]);

  // --- placing -------------------------------------------------------------------------------------
  const plotCentre = (): Vec2 => {
    const o = model.plot.outline;
    const xs = o.map((q) => q[0]);
    const ys = o.map((q) => q[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  };
  const place = (kindKey: string, at: Vec2, extra?: { name?: string; link?: string }) => {
    const parentId = selection?.type === "space" ? selection.id : null;
    const name =
      extra?.name ??
      uniqueName(
        plainName(kindLabel(kindKey)),
        model.spaces.map((s) => s.name),
      );
    // a room goes on the floor its building is showing; outdoors it has no floor
    const inside = buildingAt(model, at);
    const r = placeKind(
      model,
      kindKey,
      at,
      { level: inside ? levelOf(levelBy, inside) : 0, snap, parentId, name },
      nextSpaceId,
    );
    if (!r) return;
    let next = r.model;
    if (extra?.link) next = linkSpace(next, r.id, extra.link);
    if (extra?.name) next = renameSpace(next, r.id, extra.name);
    editor.commit(next);
    select({ type: "space", id: r.id });
  };
  const centre = (): Vec2 => planApi.current?.centre() ?? plotCentre();

  // --- the underlay's scale -----------------------------------------------------------------------
  const applyScale = (realMetres: number) => {
    if (!underlay || !points.a || !points.b) return;
    const next = calibratePlacement(
      { at: underlay.at, scale: underlay.scale },
      points.a,
      points.b,
      realMetres,
    );
    setUnderlay({ ...underlay, ...next, calibrated: true });
    setPoints({ a: null, b: null });
    setCalibrating(false);
  };
  const startCalibrating = (on: boolean) => {
    setCalibrating(on);
    setPoints({ a: null, b: null });
    if (on) {
      setAligning(false);
      setTool("select");
    }
  };

  // --- toolbar --------------------------------------------------------------------------------------
  const blocked = failing > 0;
  const outline = model.plot.outline;
  const plotOrigin: Vec2 = [
    Math.min(...outline.map((q) => q[0])),
    Math.min(...outline.map((q) => q[1])),
  ];
  const plotWidth = Math.max(...outline.map((q) => q[0])) - plotOrigin[0];
  const show3d = mode !== "plan" && !no3d;
  const showPlan = mode !== "3d" || no3d;
  const surfaceTitle = t("console.venueEditor.surface", { venue });
  const hint = calibrating
    ? t("console.venueEditor.hint.calibrate")
    : aligning
      ? t("console.venueEditor.hint.align")
      : t(`console.venueEditor.hint.${tool}`);
  const onMore = (action: MoreAction) => {
    if (action === "snap") setSnap((on) => !on);
    else openAsideOn(action === "underlay" ? "underlay" : "describe");
  };

  const threeD = useMemo(() => ({ explode: false, isolate: null as number | null }), []);
  const nameOf = useCallback(
    (id: string) => model.spaces.find((s) => s.id === id)?.name ?? id,
    [model.spaces],
  );

  // --- the controls: one stack at the bottom end corner of each surface (W8) -----------------------
  const planControls: SurfaceControl[] = [
    {
      id: "zoomIn",
      label: t("console.venueBench.control.zoomIn"),
      icon: Plus,
      keys: ["+"],
      run: () => planApi.current?.zoomBy(1.4),
    },
    {
      id: "zoomOut",
      label: t("console.venueBench.control.zoomOut"),
      icon: Minus,
      keys: ["-"],
      run: () => planApi.current?.zoomBy(0.7),
    },
    {
      id: "fitPlot",
      label: t("console.venueEditor.control.fitPlot"),
      icon: Target,
      testId: "fit-plot",
      run: () => planApi.current?.fit(),
    },
    {
      id: "fitAll",
      label: t("console.venueEditor.control.fitAll"),
      icon: ArrowsExpand,
      testId: "fit-all",
      run: () => planApi.current?.fitAll(),
    },
  ];
  const threeDControls: SurfaceControl[] = [
    {
      id: "zoomIn",
      label: t("console.venueBench.control.zoomIn"),
      icon: Plus,
      run: () => view3d.current?.zoomBy(0.7),
    },
    {
      id: "zoomOut",
      label: t("console.venueBench.control.zoomOut"),
      icon: Minus,
      run: () => view3d.current?.zoomBy(1.4),
    },
    {
      id: "fitPlot",
      label: t("console.venueEditor.control.fitPlot"),
      icon: Target,
      run: () => view3d.current?.fitAll(),
    },
    {
      // only while the view is turned: a plan never turns, so it has none
      id: "north",
      label: t("console.venueBench.control.north"),
      icon: Compass,
      hidden: !turned,
      run: () => {
        view3d.current?.resetNorth();
        setTurned(false);
      },
    },
  ];

  // --- the panels' contents, the same in a docked panel or in the sheet ---------------------------
  const library = (
    <EditorLibrary
      hovered={hovered}
      levelName={levelName}
      model={model}
      schedule={schedule}
      selection={selection}
      onHover={setHovered}
      onLink={(rid) => {
        if (selection?.type === "space") editor.commit(linkSpace(model, selection.id, rid));
      }}
      onPlaceKind={(k) => place(k, centre())}
      onPlaceUnplaced={(r) =>
        place(kindForResource(r.kind), centre(), { name: r.name, link: r.id })
      }
      onSelect={selectAndShow}
    />
  );
  const aside = (
    <EditorAside
      aligning={aligning}
      calibrating={calibrating}
      checks={checks}
      commit={editor.commit}
      describe={describe}
      layers={layers}
      levels={levelBy}
      model={model}
      plotOrigin={plotOrigin}
      plotWidth={plotWidth}
      points={points}
      schedule={schedule}
      selection={selection}
      tab={tab}
      underlay={underlay}
      onAligning={(on) => {
        setAligning(on);
        if (on) {
          setTool("select");
          setCalibrating(false);
        }
      }}
      onApplyScale={applyScale}
      onCalibrating={startCalibrating}
      onLayers={setLayers}
      onLevel={setLevel}
      onSelect={selectAndShow}
      onTab={setTab}
      onUnderlay={setUnderlay}
    />
  );

  // --- the one line under the toolbar: the more serious notice stays (conflict, then a held Publish) ---
  const strip = conflict ? (
    <NoticeStrip
      actions={
        <>
          <Button
            data-testid="conflict-keep"
            size="sm"
            variant="secondary"
            onPress={() => void resolveConflict?.("keep-mine")}
          >
            {t("console.venueEditor.conflict.keepMine")}
          </Button>
          <Button
            data-testid="conflict-server"
            size="sm"
            variant="secondary"
            onPress={() => void resolveConflict?.("use-server")}
          >
            {t("console.venueEditor.conflict.useServer")}
          </Button>
        </>
      }
      data-testid="draft-conflict"
      kind="warning"
      layout="banner"
    >
      {t("console.venueEditor.conflict.body")}
    </NoticeStrip>
  ) : blocked ? (
    <NoticeStrip
      actions={
        <Button size="sm" variant="secondary" onPress={() => openAsideOn("checks")}>
          {t("console.venueEditor.checks.see")}
        </Button>
      }
      kind="warning"
      layout="banner"
    >
      {t("console.venueEditor.publishBlocked", { n: failing })}
    </NoticeStrip>
  ) : no3d && mode !== "plan" ? (
    <NoticeStrip kind="info" layout="banner">
      {t("console.venueEditor.no3d")}
    </NoticeStrip>
  ) : null;

  return (
    <UnderlayKeepContext.Provider value={underlayKeep}>
      <div ref={root} className="flex h-full min-h-0 w-full" data-testid="venue-editor">
        {panels.sheet ? null : (
          <DockedPanel
            container={container}
            label={t("console.venueEditor.list")}
            max={panels.list.max}
            open={panels.list.open}
            otherOpenWidth={panels.aside.open ? panels.aside.width : 0}
            side="start"
            spec={panels.list.spec}
            testId="editor-list"
            width={panels.list.width}
            onWidth={(w) => panels.setWidth("list", w)}
          >
            {library}
          </DockedPanel>
        )}

        <section aria-label={surfaceTitle} className="flex min-w-0 flex-1 flex-col">
          <EditorToolbar
            asideOpen={asideShown}
            building={levelBuilding}
            canRedo={Boolean(editor.history?.canRedo)}
            canUndo={Boolean(editor.history?.canUndo)}
            failing={failing}
            levels={levelBy}
            listOpen={listShown}
            mode={mode}
            nameBuilding={nameBuilding}
            no3d={no3d}
            publishing={editor.publishing}
            saveState={editor.saveState}
            snap={snap}
            tool={tool}
            venue={venue}
            onBack={back}
            onLevel={setLevel}
            onMode={setMode}
            onMore={onMore}
            onPublish={() => void editor.publish()}
            onRedo={editor.redo}
            onTool={(v) => {
              setTool(v);
              if (v !== "select") setAligning(false);
            }}
            onToggleAside={() =>
              panels.sheet ? toggleSheet("aside") : panels.setOpen("aside", !panels.aside.open)
            }
            onToggleList={() =>
              panels.sheet ? toggleSheet("list") : panels.setOpen("list", !panels.list.open)
            }
            onUndo={editor.undo}
          />
          {strip}

          <div className="relative flex min-h-0 flex-1">
            {showPlan ? (
              <div
                className={`relative min-w-0 ${show3d ? "flex-1 border-e border-separator" : "flex-1"}`}
              >
                <EditorPlan
                  aligning={aligning}
                  api={planApi}
                  ariaLabel={t("console.venueEditor.planOf", { venue })}
                  pins={pins}
                  arrivalKey={editor.summary?.venueId ?? venue}
                  buildingLabel={(name, n) =>
                    n > 1 ? t("console.venueEditor.buildingLabel", { name, n }) : name
                  }
                  calibration={
                    calibrating
                      ? {
                          points,
                          onPoint: (pt) =>
                            setPoints((cur) =>
                              !cur.a || (cur.a && cur.b) ? { a: pt, b: null } : { a: cur.a, b: pt },
                            ),
                        }
                      : null
                  }
                  commit={editor.commit}
                  hovered={hovered}
                  labelOf={nameOf}
                  layers={layers}
                  levels={levelBy}
                  model={model}
                  selection={selection}
                  snap={snap}
                  tool={tool}
                  underlay={underlay}
                  onDropKind={(k, at) => place(k, at)}
                  onHover={setHovered}
                  onSelect={select}
                  onTool={setTool}
                  onUnderlay={setUnderlay}
                />
                {/* the scale and the one-line hint: bottom start corner (W5) */}
                <span className="pointer-events-none absolute bottom-3 start-3 flex max-w-[60%] flex-col gap-1">
                  <span className="w-fit rounded-control bg-overlay px-2 py-1 type-caption text-muted">
                    {t("console.venueEditor.planScale", {
                      w: model.plot.size[0],
                      d: model.plot.size[1],
                    })}
                  </span>
                  <span
                    className="w-fit rounded-control bg-overlay px-2 py-1 type-caption text-foreground"
                    role="status"
                  >
                    {hint}
                  </span>
                </span>
                <SurfaceControls items={planControls} />
              </div>
            ) : null}
            {show3d ? (
              <div
                className="relative min-w-0 flex-1"
                // turning the view by dragging is what "reset north" undoes; the engine has no pose to read
                onPointerMove={(e) => {
                  if (e.buttons && !turned) setTurned(true);
                }}
              >
                <LazyVenue3D
                  hour={17}
                  hovered={hovered}
                  labelOf={nameOf}
                  levels={threeD}
                  model={model}
                  reducedMotion={reduce}
                  selected={selection?.type === "space" ? selection.id : null}
                  onHover={setHovered}
                  onSelect={(id) => select(id ? { type: "space", id } : null)}
                  onUnavailable={() => setNo3d(true)}
                  onView={(v) => {
                    view3d.current = v;
                    if (!v) setTurned(false);
                  }}
                />
                <SurfaceControls items={threeDControls} />
              </div>
            ) : null}
          </div>

          {panels.sheet ? (
            <PhoneSheet
              aside={aside}
              count={model.spaces.length}
              list={library}
              state={sheet}
              view={sheetView}
              onState={setSheet}
              onView={setSheetView}
            />
          ) : null}
        </section>

        {panels.sheet ? null : (
          <DockedPanel
            container={container}
            label={t("console.venueEditor.aside")}
            max={panels.aside.max}
            open={panels.aside.open}
            otherOpenWidth={panels.list.open ? panels.list.width : 0}
            side="end"
            spec={panels.aside.spec}
            testId="editor-aside"
            width={panels.aside.width}
            onWidth={(w) => panels.setWidth("aside", w)}
          >
            {aside}
          </DockedPanel>
        )}
      </div>
    </UnderlayKeepContext.Provider>
  );
}

/** The view, with the Venue strings (`console.venue*`, a catalogue part) loaded for its language first. */
export function VenueEditorView() {
  return (
    <VenueStrings>
      <VenueEditorBody />
    </VenueStrings>
  );
}
