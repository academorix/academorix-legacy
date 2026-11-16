import type { VenueScheduleSpace } from "@academorix/api";
import type { Id } from "@academorix/domain";
import {
  calibratePlacement,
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
import {
  ArrowLeft,
  ArrowsExpand,
  ArrowUturnCcwLeft,
  ArrowUturnCwRight,
  CircleExclamationFill,
  Cube,
  Flag,
  LayersVertical,
  LayoutColumns,
  LayoutSideContentLeft,
  LayoutSideContentRight,
  Minus,
  Plus,
  Route,
  Square,
  SquareDashed,
  VectorSquare,
} from "@gravity-ui/icons";
import { Button, Dropdown, Tooltip } from "@heroui/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type SVGProps,
} from "react";
import { useNavigate, useParams } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { useLeaveGuard } from "@/components/dashboard/drawer/leave-guard";
import { usePersistentFlag } from "@/components/dashboard/layout/page-shell";
import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { ToolbarToggle } from "@/components/platform/toolbar-toggle";
import { useT } from "@/lib/i18n";

import { LazyVenue3D } from "../venue-3d";
import { EditorAside, type AsideTab } from "./editor-aside";
import { EditorLibrary, kindForResource } from "./editor-library";
import { EditorPlan, type EditorPlanApi } from "./editor-plan";
import { MetreField } from "./fields";
import { plainName, useKindLabel } from "./kind-label";
import { placeKind } from "./place";
import type { CalibrationPoints, EditorMode, EditorTool, Selection, Underlay } from "./types";
import { useVenueDescribe } from "./use-venue-describe";
import { useVenueEditor, type VenueEditor } from "./use-venue-editor";

/*
 * The venue editor (Venue in 3D, step 2; VENUE-3D-REQUIREMENTS E1, E3, E4, E7). Draw a venue to scale: pick a
 * space from the library, place it, move, turn and resize it with snapping; draw buildings and levels; trace
 * over a picture or a DXF; see the Plan and the 3D scene as you go; the draft saves itself and Publish makes it
 * live. A work surface (W1 to W12): the rail folds, no page header, one 48 px toolbar, the library docked at the
 * start and the aside at the end, both pushing the surface. Only a manager (the server's `canManage`) edits.
 * Places only: no person is drawn or named here.
 */

const RAIL = 64;
const LIST_W = 320;
const ASIDE_W = 360;
const SURFACE_MIN = 640;
const NO_SPACES: VenueScheduleSpace[] = [];

const TOOL_ICON: Record<EditorTool, ComponentType<SVGProps<SVGSVGElement>>> = {
  select: SquareDashed,
  building: VectorSquare,
  gate: Flag,
  path: Route,
};

export function VenueEditorView() {
  const t = useT();
  const params = useParams();
  const venueId = (params.venueId ?? "") as Id<"resource">;
  const wide = useMediaQuery("(min-width: 1024px)");
  useShellChrome("canvas", wide);
  const navigate = useNavigate();
  const editor = useVenueEditor(venueId);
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

function IconTip({
  label,
  icon: Icon,
  onPress,
  isDisabled,
  pressed,
  flip,
  testId,
  expanded,
}: {
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  onPress(): void;
  isDisabled?: boolean;
  pressed?: boolean;
  flip?: boolean;
  testId?: string;
  expanded?: boolean;
}) {
  return (
    <Tooltip delay={300}>
      <Button
        isIconOnly
        aria-expanded={expanded}
        aria-label={label}
        aria-pressed={pressed}
        data-testid={testId}
        isDisabled={isDisabled}
        size="sm"
        variant="ghost"
        onPress={onPress}
      >
        <Icon aria-hidden className={`size-4 ${flip ? "rtl:-scale-x-100" : ""}`} />
      </Button>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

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
  const [level, setLevel] = useState(0);
  const [tab, setTab] = useState<AsideTab>("properties");
  const [listOpen, setListOpen] = usePersistentFlag("academorix.venueEditor.list", true);
  const [asideOpen, setAsideOpen] = usePersistentFlag("academorix.venueEditor.aside", true);
  const [no3d, setNo3d] = useState(false);
  const [underlay, setUnderlay] = useState<Underlay | null>(null);
  const [aligning, setAligning] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [points, setPoints] = useState<CalibrationPoints>({ a: null, b: null });
  const planApi = useRef<EditorPlanApi>(null);

  // --- panels: docked, pushing the surface; never under 640 px of surface (W5) ----------------------
  const roomy = useMediaQuery(`(min-width: ${RAIL + LIST_W + ASIDE_W + SURFACE_MIN}px)`);
  const openList = (v: boolean) => {
    setListOpen(v);
    if (v && !roomy) setAsideOpen(false);
  };
  const openAside = useCallback(
    (v: boolean) => {
      setAsideOpen(v);
      if (v && !roomy) setListOpen(false);
    },
    [roomy, setAsideOpen, setListOpen],
  );
  useEffect(() => {
    if (!roomy && listOpen && asideOpen) setListOpen(false);
  }, [roomy, listOpen, asideOpen, setListOpen]);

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
  const levelList = useMemo(
    () =>
      model.buildings.reduce(
        (best, b) => (b.levels.length > best.length ? b.levels : best),
        [] as VenueModel["buildings"][number]["levels"],
      ),
    [model.buildings],
  );
  const activeLevel = Math.min(level, Math.max(0, levelList.length - 1));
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

  const select = useCallback(
    (s: Selection) => {
      setSelection(s);
      if (!s) return;
      setTab("properties");
      openAside(true);
      if (s.type === "space") {
        const sp = model.spaces.find((x) => x.id === s.id);
        if (sp && sp.level !== null) setLevel(sp.level);
      }
    },
    [model.spaces, openAside],
  );

  // "Describe it" (E5): the Assistant's draft waits here until "Use this draft" (one undoable step)
  const describe = useVenueDescribe(
    editor.summary?.venueId,
    model,
    editor.commit,
    () => {
      setSelection(null);
      setLevel(0);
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
    const r = placeKind(
      model,
      kindKey,
      at,
      { level: activeLevel, snap, parentId, name },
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
  const saveText = t(`console.venueEditor.save.${editor.saveState}`);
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

  const threeD = useMemo(() => ({ explode: false, isolate: null as number | null }), []);
  const nameOf = useCallback(
    (id: string) => model.spaces.find((s) => s.id === id)?.name ?? id,
    [model.spaces],
  );

  return (
    <div className="flex h-full min-h-0 w-full" data-testid="venue-editor">
      {listOpen ? (
        <aside
          aria-label={t("console.venueEditor.list")}
          className="flex h-full w-80 shrink-0 flex-col border-e border-separator bg-surface"
        >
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
            onSelect={select}
          />
        </aside>
      ) : null}

      <section aria-label={surfaceTitle} className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-separator px-2">
          <IconTip
            expanded={listOpen}
            flip
            icon={LayoutSideContentLeft} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
            label={t("console.venueEditor.toggleList")}
            onPress={() => openList(!listOpen)}
          />
          <IconTip
            flip
            icon={ArrowLeft} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
            label={t("console.venueEditor.backToVenue")}
            onPress={back}
          />
          <span className="max-w-48 truncate type-label" title={venue}>
            {venue}
          </span>
          <span
            className={`hidden whitespace-nowrap type-caption md:inline ${editor.saveState === "failed" ? "text-danger" : "text-muted"}`}
            data-testid="save-state"
            role="status"
          >
            {saveText}
          </span>
          <IconTip
            flip
            icon={ArrowUturnCcwLeft} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
            isDisabled={!editor.history?.canUndo}
            label={t("console.venueEditor.undo")}
            testId="undo"
            onPress={editor.undo}
          />
          <IconTip
            flip
            icon={ArrowUturnCwRight} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
            isDisabled={!editor.history?.canRedo}
            label={t("console.venueEditor.redo")}
            testId="redo"
            onPress={editor.redo}
          />
          <ViewSegment
            ariaLabel={t("console.venueEditor.tools")}
            options={(["select", "building", "gate", "path"] as const).map((k) => ({
              id: k,
              icon: TOOL_ICON[k],
              textValue: t(`console.venueEditor.tool.${k}`),
              label: <span className="sr-only">{t(`console.venueEditor.tool.${k}`)}</span>,
            }))}
            size="sm"
            value={tool}
            onChange={(v) => {
              setTool(v);
              if (v !== "select") setAligning(false);
            }}
          />
          <ToolbarToggle isSelected={snap} onChange={setSnap}>
            {t("console.venueEditor.snap")}
          </ToolbarToggle>
          <span className="flex-1" />
          <ViewSegment
            ariaLabel={t("console.venueEditor.mode")}
            options={[
              { id: "plan", label: t("console.venueEditor.modePlan"), icon: Square },
              { id: "side", label: t("console.venueEditor.modeSide"), icon: LayoutColumns },
              { id: "3d", label: t("console.venueEditor.mode3d"), icon: Cube, isDisabled: no3d },
            ]}
            size="sm"
            value={mode}
            onChange={setMode}
          />
          {blocked ? (
            <span
              className="hidden whitespace-nowrap type-caption text-danger xl:inline"
              id="publish-reason"
            >
              {t("console.venueEditor.publishBlocked", { n: failing })}
            </span>
          ) : null}
          <Button
            aria-describedby={blocked ? "publish-reason" : undefined}
            data-testid="publish"
            isDisabled={blocked}
            isPending={editor.publishing}
            size="sm"
            variant="primary"
            onPress={() => void editor.publish()}
          >
            {t("console.venueEditor.publish")}
          </Button>
          <IconTip
            expanded={asideOpen}
            flip
            icon={LayoutSideContentRight} // rtl-mirrored: IconTip flips it with rtl:-scale-x-100
            label={t("console.venueEditor.toggleAside")}
            onPress={() => openAside(!asideOpen)}
          />
        </div>

        {no3d && mode !== "plan" ? (
          <p className="border-b border-separator px-4 py-2 type-small text-muted" role="status">
            {t("console.venueEditor.no3d")}
          </p>
        ) : null}
        {blocked ? (
          <p
            className="flex items-center gap-2 border-b border-separator px-4 py-1.5 type-small text-danger xl:hidden"
            role="status"
          >
            <CircleExclamationFill aria-hidden className="size-4 shrink-0" />
            {t("console.venueEditor.publishBlocked", { n: failing })}
          </p>
        ) : null}

        <div className="relative flex min-h-0 flex-1">
          {showPlan ? (
            <div
              className={`relative min-w-0 ${show3d ? "flex-1 border-e border-separator" : "flex-1"}`}
            >
              <EditorPlan
                aligning={aligning}
                api={planApi}
                ariaLabel={t("console.venueEditor.planOf", { venue })}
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
                level={activeLevel}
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
              {/* controls: bottom end corner, one stack (W8) */}
              <div className="absolute bottom-3 end-3 flex flex-col gap-1 rounded-surface border border-separator bg-overlay p-1 shadow-[var(--overlay-shadow)]">
                <IconTip
                  icon={Plus}
                  label={t("console.venueBench.control.zoomIn")}
                  onPress={() => planApi.current?.zoomBy(1.4)}
                />
                <IconTip
                  icon={Minus}
                  label={t("console.venueBench.control.zoomOut")}
                  onPress={() => planApi.current?.zoomBy(0.7)}
                />
                <IconTip
                  icon={ArrowsExpand}
                  label={t("console.venueBench.control.fit")}
                  onPress={() => planApi.current?.fit()}
                />
              </div>
            </div>
          ) : null}
          {show3d ? (
            <div className="relative min-w-0 flex-1">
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
                onView={() => undefined}
              />
            </div>
          ) : null}
          {levelList.length > 1 ? (
            <div
              aria-label={t("console.venueBench.levels")}
              className="absolute start-3 top-3 flex flex-col gap-1 rounded-surface border border-separator bg-overlay p-1"
              role="group"
            >
              {levelList
                .map((l, k) => ({ l, k }))
                .reverse()
                .map(({ l, k }) => (
                  <Button
                    key={`${l.id}-${k}`}
                    isIconOnly
                    aria-label={t("console.venueBench.levelNamed", { name: l.name })}
                    aria-pressed={activeLevel === k}
                    data-testid={`level-${k}`}
                    size="sm"
                    variant={activeLevel === k ? "secondary" : "ghost"}
                    onPress={() => setLevel(k)}
                  >
                    {l.short}
                  </Button>
                ))}
              <LayersVertical aria-hidden className="mx-auto size-4 text-muted" />
            </div>
          ) : null}
        </div>
      </section>

      {asideOpen ? (
        <aside
          aria-label={t("console.venueEditor.aside")}
          className="flex h-full w-[360px] shrink-0 flex-col border-s border-separator bg-surface"
        >
          <EditorAside
            aligning={aligning}
            calibrating={calibrating}
            checks={checks}
            commit={editor.commit}
            describe={describe}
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
            onSelect={select}
            onTab={setTab}
            onUnderlay={setUnderlay}
          />
        </aside>
      ) : null}
    </div>
  );
}
