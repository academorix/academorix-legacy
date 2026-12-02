import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { StudioDrillView, StudioPlanView } from "@academorix/api";
import {
  useArchiveStudioItem,
  useFlag,
  useSaveStudioPlan,
  useStudioDrills,
  useStudioPlan,
  useStudioTeams,
} from "@academorix/api/react";
import {
  blockStarts,
  checkPlan,
  fitToSession,
  PLAN_PHASES,
  planTotals,
  sport,
  type Id,
  type IntensityLevel,
  type PlanBlock,
  type PlanPhase,
} from "@academorix/domain";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowLeft,
  CircleExclamation,
  FloppyDisk,
  Grip,
  Plus,
  TrashBin,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Card, Chip, Dropdown, Link, Separator } from "@heroui/react";
import { Sheet } from "@heroui-pro/react/sheet";
import { clsx } from "clsx";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { OverlaySheet, useLeaveGuard } from "@/components/dashboard/drawer";
import { SearchFilter } from "@/components/dashboard/filters";
import { ConfirmDialog } from "@/components/dashboard/crud";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useLatest } from "@/hooks/use-latest";
import { useTenant } from "@academorix/tenancy";
import { KpiStrip } from "@/components/dashboard/analytics/kpi-strip";
import { MetricKpi } from "@/components/dashboard/analytics/metric-kpi";
import { ErrorNote, Panel, RowsSkeleton } from "@/components/dashboard/ui";
import { useT } from "@/components/i18n/i18n";

import {
  fieldClass,
  SaveStateChip,
  SelectInput,
  SessionAttach,
  TextArea,
  TextInput,
  toastError,
} from "./studio-kit";
import { CoachStudioShell, useStudioMode } from "./studio-shell";
import { StudioEditorClose, useStudioEditorSheet } from "./studio-page";
import {
  amendHistory,
  continuesTyping,
  fitRows,
  historyOf,
  planTimeline,
  pushHistory,
  redoHistory,
  undoHistory,
  type History,
} from "./v2/plan-model";
import { PlanBlockCard, PlanDrillTile, PlanFitTable, PlanTimelineBar } from "./v2/plan-parts";
import { StudioShellV2 } from "./v2/studio-shell-v2";
import { categoryWord, intensityWord, minutesWord, phaseWord } from "./studio-words";

export function PlanBuilderRoute() {
  const t = useT();
  const { id } = useParams();
  const q = useStudioPlan(id as Id<"sessionPlan">);
  if (q.isLoading) return <RowsSkeleton label={t("console.studio.plan.loading")} rows={8} />;
  if (q.error || !q.data) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  return <PlanBuilder key={q.data.id} plan={q.data} />;
}

// Phase tones in the timeline bar: distinct theme tokens; the phase label carries the meaning.
const PHASE_TONE: Record<PlanPhase, string> = {
  warm_up: "bg-warning",
  drill: "bg-accent-soft",
  game: "bg-accent",
  cool_down: "bg-default",
};

const phaseForCategory = (c: StudioDrillView["category"]): PlanPhase =>
  c === "warm_up" ? "warm_up" : c === "cool_down" ? "cool_down" : c === "game" ? "game" : "drill";

type DragData = { type: "drill"; drill: StudioDrillView } | { type: "block"; block: PlanBlock };

function DrillTile({ drill, disabled }: { drill: StudioDrillView; disabled: boolean }) {
  const t = useT();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `drill:${drill.id}`,
    data: { type: "drill", drill } satisfies DragData,
    disabled,
  });
  return (
    <li
      ref={setNodeRef}
      aria-label={t("console.studio.plan.drillTileLabel", {
        title: drill.title,
        minutes: drill.durationMin,
      })}
      className={clsx(
        "rounded-lg border border-border bg-surface p-2",
        !disabled && "cursor-grab active:cursor-grabbing",
        isDragging && "opacity-40",
      )}
      {...attributes}
      {...listeners}
    >
      <p className="type-small font-semibold">{drill.title}</p>
      <p className="type-small text-muted">
        {categoryWord(t, drill.category)} · {minutesWord(t, drill.durationMin)} ·{" "}
        {intensityWord(t, drill.intensity)}
        {drill.source !== "own"
          ? ` · ${drill.source === "academy" ? t("console.studio.plan.sourceAcademy") : t("console.studio.plan.sourceTemplate")}`
          : ""}
      </p>
    </li>
  );
}

function BlockRow({
  block,
  start,
  drill,
  readOnly,
  onChange,
  onRemove,
  flagged,
}: {
  block: PlanBlock;
  start: number;
  drill: StudioDrillView | undefined;
  readOnly: boolean;
  onChange: (b: PlanBlock) => void;
  onRemove: () => void;
  flagged: boolean;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
    data: { type: "block", block } satisfies DragData,
    disabled: readOnly,
  });
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "relative flex gap-2 rounded-xl border bg-surface p-2.5 ps-3",
        flagged ? "border-warning" : "border-border",
        isDragging && "opacity-70 shadow-overlay",
      )}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <span
        aria-hidden
        className={clsx("absolute inset-y-2 start-0 w-1 rounded-full", PHASE_TONE[block.phase])}
      />
      {!readOnly ? (
        <button
          aria-label={t("console.studio.plan.reorder", { title: block.title })}
          className={clsx("self-start p-1", DRAG_HANDLE_STATES, isDragging && DRAG_HANDLE_DRAGGING)}
          type="button"
          {...attributes}
          {...listeners}
        >
          <Grip aria-hidden className="size-4" />
        </button>
      ) : null}
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <span className="type-data w-12 pb-1.5 type-data text-muted tabular-nums">
            {Math.floor(start / 60)}:{String(start % 60).padStart(2, "0")}
          </span>
          <SelectInput
            className="w-32"
            disabled={readOnly}
            label={t("console.studio.plan.phase")}
            options={PLAN_PHASES.map((p) => ({ id: p, label: phaseWord(t, p) }))}
            value={block.phase}
            onChange={(phase) => onChange({ ...block, phase })}
          />
          <TextInput
            className="min-w-48 flex-1"
            disabled={readOnly}
            label={t("console.studio.plan.block")}
            maxLength={80}
            value={block.title}
            onChange={(title) => onChange({ ...block, title })}
          />
          <label className="flex w-24 flex-col gap-1">
            <span className="type-label text-muted">{t("console.studio.plan.minutes")}</span>
            <input
              className={`tabular-nums ${fieldClass}`}
              disabled={readOnly}
              max={180}
              min={1}
              type="number"
              value={block.durationMin}
              onChange={(e) => {
                const v = Math.round(Number(e.target.value));
                if (Number.isFinite(v))
                  onChange({ ...block, durationMin: Math.max(0, Math.min(180, v)) });
              }}
            />
          </label>
          <SelectInput
            className="w-36"
            disabled={readOnly}
            label={t("console.studio.plan.intensity")}
            options={([1, 2, 3, 4, 5] as const).map((i) => ({
              id: String(i) as `${IntensityLevel}`,
              label: `${i} · ${intensityWord(t, i)}`,
            }))}
            value={String(block.intensity) as `${IntensityLevel}`}
            onChange={(v) => onChange({ ...block, intensity: Number(v) })}
          />
          {!readOnly ? (
            <Button
              isIconOnly
              aria-label={t("console.studio.plan.remove", { title: block.title })}
              size="sm"
              variant="ghost"
              onPress={onRemove}
            >
              <TrashBin aria-hidden className="size-4" />
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {drill ? (
            <span className="type-small text-muted">
              {t("console.studio.plan.drillPrefix")}{" "}
              <span className="font-semibold text-foreground">{drill.title}</span>
              {drill.boardId ? (
                <>
                  {" · "}
                  <Link className="text-link underline" href={`/studio/boards/${drill.boardId}`}>
                    {t("console.studio.plan.openDiagram")}
                  </Link>
                </>
              ) : null}
            </span>
          ) : null}
          <input
            aria-label={t("console.studio.plan.notesFor", { title: block.title })}
            className="min-w-48 flex-1 rounded-field bg-transparent px-1.5 py-0.5 type-small text-field-foreground outline-none transition-colors placeholder:text-field-placeholder hover:bg-field focus:bg-field focus-visible:ring-2 focus-visible:ring-focus"
            disabled={readOnly}
            maxLength={500}
            placeholder={t("console.studio.plan.notesPlaceholder")}
            value={block.notes ?? ""}
            onChange={(e) => onChange({ ...block, notes: e.target.value || null })}
          />
        </div>
      </div>
    </li>
  );
}

function PlanList({ children }: { children: React.ReactNode }) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: "plan-list" });
  return (
    <ol
      ref={setNodeRef}
      aria-label={t("console.studio.plan.blocks")}
      className={clsx(
        "min-h-24 space-y-2 rounded-xl p-1 transition-colors",
        isOver && "bg-accent/10",
      )}
    >
      {children}
    </ol>
  );
}

/** The session plan's keys (More › Shortcuts). */
const PLAN_SHORTCUTS: readonly [string, AcademorixMessageKey][] = [
  ["⌘S / Ctrl S", "console.studio.planV2.keySave"],
  ["⌘Z / Ctrl Z", "console.studio.board.undo"],
  ["⇧⌘Z / Ctrl Y", "console.studio.board.redo"],
  ["Space, ↑ ↓", "console.studio.planV2.keyMove"],
];

interface PlanDraft {
  title: string;
  teamId: Id<"team"> | null;
  objectives: string;
  blocks: PlanBlock[];
}

const sameDraft = (a: PlanDraft, b: PlanDraft) => JSON.stringify(a) === JSON.stringify(b);

function PlanBuilder({ plan }: { plan: StudioPlanView }) {
  const t = useT();
  const readOnly = !plan.canEdit;
  const navigate = useNavigate();
  const [mode, setMode] = useStudioMode();
  // The plan's edits as one undo history (StudioSessionPlan: Undo / Redo, "Undo takes it back").
  const [hist, setHist] = useState<History<PlanDraft>>(() =>
    historyOf({
      title: plan.title,
      teamId: plan.teamId,
      objectives: plan.objectives,
      blocks: plan.blocks.map((b) => ({ ...b })),
    }),
  );
  const { title, teamId, objectives, blocks } = hist.present;
  const typing = useRef<{ field: string; at: number } | null>(null);
  const change = (patch: Partial<PlanDraft>) => {
    typing.current = null;
    setHist((h) => pushHistory(h, { ...h.present, ...patch }, sameDraft));
  };
  /** A text field: a pause (or another change) between keys starts a new Undo step. */
  const type = (field: "title" | "objectives", patch: Partial<PlanDraft>) => {
    const at = Date.now();
    const amend = continuesTyping(typing.current, field, at);
    typing.current = { field, at };
    setHist((h) => (amend ? amendHistory : pushHistory)(h, { ...h.present, ...patch }, sameDraft));
  };
  const setTitle = (v: string) => type("title", { title: v });
  const setTeamId = (v: Id<"team"> | null) => change({ teamId: v });
  const setObjectives = (v: string) => type("objectives", { objectives: v });
  const setBlocks = (v: PlanBlock[]) => change({ blocks: v });
  const v2 = useFlag("studio.layout.v2");
  const inSheet = useStudioEditorSheet() !== null;
  const { tenant } = useTenant();
  const [archiving, setArchiving] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [drillsSheet, setDrillsSheet] = useState(false);
  const [version, setVersion] = useState(plan.version);
  // Attaching to a session bumps the server version; follow it.
  const [seenVersion, setSeenVersion] = useState(plan.version);
  if (seenVersion !== plan.version) {
    setSeenVersion(plan.version);
    setVersion((v) => Math.max(v, plan.version));
  }
  const [q, setQ] = useState("");
  const [dragging, setDragging] = useState<DragData | null>(null);
  const drillsQ = useStudioDrills({ sportKey: plan.sportKey });
  const teams = useStudioTeams();
  const save = useSaveStudioPlan();
  const archive = useArchiveStudioItem();
  const drills = useMemo(() => drillsQ.data ?? [], [drillsQ.data]);
  const byId = useMemo(() => new Map(drills.map((d) => [d.id as string, d])), [drills]);
  const visibleDrills = drills.filter(
    (d) =>
      !q ||
      d.title.toLowerCase().includes(q.toLowerCase()) ||
      d.tags.some((tag) => tag.includes(q.toLowerCase())),
  );

  const baseline = JSON.stringify([plan.title, plan.teamId, plan.objectives, plan.blocks]);
  const [savedAs, setSavedAs] = useState(baseline);
  const dirty = JSON.stringify([title, teamId, objectives, blocks]) !== savedAs;
  // Leaving the page (links, sidebar, Back, tab close) with unsaved edits asks first.
  const leave = useLeaveGuard(dirty && !readOnly);

  const totals = planTotals({ blocks });
  const starts = blockStarts(blocks);
  const advice = checkPlan({ objectives, blocks }, plan.session?.minutes ?? null);
  const flagged = new Set(advice.map((a) => a.blockId).filter(Boolean));

  const newId = () => {
    let n = blocks.length + 1;
    while (blocks.some((b) => b.id === `b${n}`)) n++;
    return `b${n}`;
  };
  const blockFromDrill = (d: StudioDrillView): PlanBlock => ({
    id: newId(),
    phase: phaseForCategory(d.category),
    title: d.title,
    drillId: d.id,
    durationMin: d.durationMin,
    intensity: d.intensity,
    notes: null,
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragStart = (e: DragStartEvent) =>
    setDragging((e.active.data.current as DragData) ?? null);
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const data = e.active.data.current as DragData | undefined;
    if (!data || readOnly || !e.over) return;
    const overIndex = blocks.findIndex((b) => b.id === e.over!.id);
    if (data.type === "drill") {
      const at = overIndex >= 0 ? overIndex : blocks.length;
      const next = [...blocks];
      next.splice(at, 0, blockFromDrill(data.drill));
      setBlocks(next);
    } else if (overIndex >= 0) {
      const from = blocks.findIndex((b) => b.id === data.block.id);
      if (from !== overIndex) setBlocks(arrayMove(blocks, from, overIndex));
    }
  };

  const doSave = () =>
    save.mutate(
      { id: plan.id, version, title, sportKey: plan.sportKey, teamId, objectives, blocks },
      {
        onSuccess: (p) => {
          setVersion(p.version);
          setSavedAs(JSON.stringify([title, teamId, objectives, blocks]));
          notify.success(t("console.studio.plan.saved"));
        },
        onError: (err) => toastError(t("console.studio.plan.saveFailed"), err),
      },
    );

  const sameSportTeams = (teams.data ?? []).filter((tm) => tm.sportKey === plan.sportKey);
  const errors = advice.filter((a) => a.level === "error");

  // "Add to a session plan" from the drill library opens the plan with `?addDrill=`: the drill is
  // added once as a new block (an unsaved change, so Undo and the leave guard cover it).
  const [params, setParams] = useSearchParams();
  const addDrill = params.get("addDrill");
  const addRef = useLatest({
    blocks,
    byId,
    params,
    readOnly,
    blockFromDrill,
    setBlocks,
    setParams,
    t,
  });
  useEffect(() => {
    if (!addDrill || !drillsQ.data) return;
    const id = setTimeout(() => {
      const c = addRef.current;
      const next = new URLSearchParams(c.params);
      next.delete("addDrill");
      c.setParams(next, { replace: true });
      if (c.readOnly) return;
      const d = c.byId.get(addDrill);
      if (!d) {
        notify.warning(c.t("console.studio.planV2.drillGone"));
        return;
      }
      c.setBlocks([...c.blocks, c.blockFromDrill(d)]);
      notify.success(c.t("console.studio.planV2.drillAdded", { title: d.title }));
    }, 0);
    return () => clearTimeout(id);
  }, [addDrill, drillsQ.data, addRef]);

  const headerTitle = (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Link
        aria-label={t("console.studio.common.back")}
        className="rounded-md p-1 text-muted hover:bg-surface-secondary"
        href="/studio"
      >
        <ArrowLeft aria-hidden className="size-5 rtl:-scale-x-100" />
      </Link>
      <TextInput
        hideLabel
        className="w-80 max-w-full"
        disabled={readOnly}
        label={t("console.studio.plan.titleLabel")}
        maxLength={80}
        value={title}
        onChange={setTitle}
      />
      <Chip size="sm" variant="soft">
        <Chip.Label>{sport(plan.sportKey).name}</Chip.Label>
      </Chip>
      <h1 className="sr-only">{title}</h1>
    </div>
  );

  const statusChip = (
    <SaveStateChip
      label={
        readOnly
          ? t("console.studio.common.readOnly")
          : save.isPending
            ? t("console.studio.common.saving")
            : dirty
              ? t("console.studio.common.unsaved")
              : t("console.studio.common.allSaved")
      }
      state={readOnly ? "readOnly" : save.isPending ? "saving" : dirty ? "unsaved" : "saved"}
    />
  );

  const headerActions = !readOnly ? (
    <div className="flex gap-1.5">
      <Button
        isDisabled={archive.isPending}
        size="sm"
        variant="danger-soft"
        onPress={() =>
          archive.mutate(
            { kind: "plan", id: plan.id },
            {
              onSuccess: () => {
                leave.release();
                void navigate("/studio");
              },
              onError: (err) => notify.apiError(err),
            },
          )
        }
      >
        {t("console.studio.common.archive")}
      </Button>
      <Button isDisabled={!dirty || save.isPending || errors.length > 0} size="sm" onPress={doSave}>
        <FloppyDisk aria-hidden className="size-4" /> {t("console.studio.common.save")}
      </Button>
    </div>
  ) : null;

  // Presentation mode is not offered for session plans
  const handleModeChange = (m: "normal" | "focus" | "presentation") => {
    if (m !== "presentation") setMode(m);
  };

  // --- Coach Studio v2: the plan in the editor frame (StudioSessionPlan) ----------------------
  const canSave = !readOnly && dirty && !save.isPending && errors.length === 0;
  useEffect(() => {
    if (!v2) return;
    const down = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "s") {
        e.preventDefault();
        if (canSave) doSave();
        return;
      }
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)))
        return;
      if (readOnly) return;
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        setHist(undoHistory);
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        setHist(redoHistory);
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  });

  if (v2) {
    const { segments, fit } = planTimeline(blocks, plan.session?.minutes ?? null);
    const startsAt = plan.session?.startsAt ?? null;
    const fitted = plan.session ? fitToSession(blocks, plan.session.minutes) : blocks;
    const inPlan = new Set(blocks.map((b) => b.drillId).filter(Boolean));
    const firstBoard = blocks
      .map((b) => (b.drillId ? byId.get(b.drillId)?.boardId : null))
      .find(Boolean);
    const teamName = sameSportTeams.find((tm) => tm.id === teamId)?.name ?? null;
    const addBlock = (p: PlanPhase) =>
      setBlocks([
        ...blocks,
        {
          id: newId(),
          phase: p,
          title: phaseWord(t, p),
          drillId: null,
          durationMin: p === "cool_down" ? 8 : p === "warm_up" ? 12 : 15,
          intensity: p === "cool_down" ? 1 : p === "warm_up" ? 2 : p === "game" ? 4 : 3,
          notes: null,
        },
      ]);
    const titleV2 = (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {inSheet ? (
          <StudioEditorClose />
        ) : (
          <Link
            aria-label={t("console.studio.common.back")}
            className="rounded-control p-1 text-muted hover:bg-surface-secondary"
            href="/studio"
          >
            <ArrowLeft aria-hidden className="size-5 rtl:-scale-x-100" />
          </Link>
        )}
        <TextInput
          hideLabel
          className="w-72 max-w-full"
          disabled={readOnly}
          label={t("console.studio.plan.titleLabel")}
          maxLength={80}
          value={title}
          onChange={setTitle}
        />
        {teamName ? <span className="type-small text-muted">{teamName}</span> : null}
        <h1 className="sr-only">{title}</h1>
      </div>
    );
    const more = (
      <Dropdown>
        <Button size="sm" variant="ghost">
          {t("console.studio.v2.more")}
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu
            aria-label={t("console.studio.v2.more")}
            onAction={(key) => {
              if (key === "archive") setArchiving(true);
              else if (key === "shortcuts") setShowKeys((v) => !v);
            }}
          >
            <Dropdown.Section>
              <Dropdown.Item id="shortcuts" textValue={t("console.studio.board.shortcuts")}>
                {t("console.studio.board.shortcuts")}
              </Dropdown.Item>
            </Dropdown.Section>
            {!readOnly ? <Separator /> : null}
            {!readOnly ? (
              <Dropdown.Section>
                <Dropdown.Item
                  id="archive"
                  textValue={t("console.studio.planV2.archivePlan")}
                  variant="danger"
                >
                  {t("console.studio.planV2.archivePlan")}
                </Dropdown.Item>
              </Dropdown.Section>
            ) : null}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    );
    const shortcutsCard = showKeys ? (
      <Card className="m-3 p-3" data-slot="plan-shortcuts">
        <dl className="grid gap-x-6 gap-y-1 type-small sm:grid-cols-2">
          {PLAN_SHORTCUTS.map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="type-data w-28 shrink-0 font-semibold">{k}</dt>
              <dd className="text-muted">{t(v)}</dd>
            </div>
          ))}
        </dl>
      </Card>
    ) : null;
    const saveV2 = !readOnly ? (
      <Button aria-keyshortcuts="Control+S Meta+S" isDisabled={!canSave} size="sm" onPress={doSave}>
        <FloppyDisk aria-hidden className="size-4" /> {t("console.studio.planV2.savePlan")}
      </Button>
    ) : null;
    const drillsList = (
      <>
        <div className="flex items-center justify-between gap-2">
          <h2 className="type-h3">{t("console.studio.plan.drills")}</h2>
          <Link className="type-small font-semibold text-link" href="/studio/drills">
            {t("console.studio.kit.drillLibrary")}
          </Link>
        </div>
        <SearchFilter
          label={t("console.studio.plan.searchDrills")}
          placeholder={t("console.studio.plan.searchDrills")}
          value={q}
          onChange={setQ}
        />
        {drillsQ.isLoading ? (
          <RowsSkeleton rows={4} />
        ) : drillsQ.error ? (
          <ErrorNote error={drillsQ.error} onRetry={() => void drillsQ.refetch()} />
        ) : (
          <ul aria-label={t("console.studio.kit.drillLibrary")} className="space-y-1.5">
            {visibleDrills.map((d) => (
              <PlanDrillTile
                key={d.id}
                disabled={readOnly}
                drill={d}
                inPlan={inPlan.has(d.id)}
                onAdd={() => setBlocks([...blocks, blockFromDrill(d)])}
              />
            ))}
          </ul>
        )}
        <p className="type-caption text-muted">{t("console.studio.planV2.drillsHint")}</p>
      </>
    );
    // The drills column: beside the plan from 768 px; on a narrower window "Add a drill" opens
    // the same list in a sheet, so a drill can always be added.
    const drillsColumn = (
      <section
        aria-label={t("console.studio.plan.drills")}
        className="hidden w-64 shrink-0 flex-col gap-2 overflow-y-auto border-e border-separator bg-surface p-3 md:flex"
        data-slot="plan-drills"
      >
        {drillsList}
      </section>
    );
    const side = (
      <div className="space-y-4">
        <section aria-labelledby="plan-session" className="space-y-2">
          <h3 className="type-label" id="plan-session">
            {t("console.studio.plan.attachTitle")}
          </h3>
          <SelectInput
            disabled={readOnly || !!plan.session}
            label={t("console.studio.plan.team")}
            options={[
              { id: "", label: t("console.studio.plan.noTeam") },
              ...sameSportTeams.map((tm) => ({ id: tm.id as string, label: tm.name })),
            ]}
            value={teamId ?? ""}
            onChange={(v) => setTeamId(v ? (v as Id<"team">) : null)}
          />
          <SessionAttach
            canEdit={!readOnly && !dirty}
            itemId={plan.id}
            kind="plan"
            session={plan.session}
            teamId={plan.teamId}
          />
          {dirty && !readOnly ? (
            <p className="type-small text-muted">{t("console.studio.plan.saveBeforeAttach")}</p>
          ) : null}
          {plan.session ? (
            <Link
              className="type-small font-semibold text-link"
              href={`/schedule/events/${plan.session.id}`}
            >
              {t("console.studio.planV2.openInSchedule")}
            </Link>
          ) : null}
        </section>
        <section aria-labelledby="plan-totals" className="space-y-2">
          <h3 className="type-label" id="plan-totals">
            {t("console.studio.plan.totals")}
          </h3>
          <KpiStrip label={t("console.studio.plan.totals")}>
            <MetricKpi
              display={minutesWord(t, totals.minutes)}
              label={t("console.studio.plan.minutes")}
              value={totals.minutes}
            />
            <MetricKpi label={t("console.studio.plan.load")} value={totals.load} />
          </KpiStrip>
          <ul aria-label={t("console.studio.plan.minutesByPhase")} className="space-y-1">
            {PLAN_PHASES.map((p) => (
              <li key={p} className="type-small flex items-center justify-between gap-2">
                <span>{phaseWord(t, p)}</span>
                <span className="font-semibold tabular-nums">
                  {t("console.studio.plan.minutesShort", { minutes: totals.byPhase[p] })}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="plan-checks" className="space-y-1">
          <h3 className="type-label" id="plan-checks">
            {t("console.studio.plan.checks")}
          </h3>
          {advice.length ? (
            <ul className="space-y-1">
              {advice.map((a, i) => (
                <li
                  key={i}
                  className={clsx(
                    "type-small flex items-center gap-1.5",
                    a.level === "error" ? "text-danger" : "text-warning-text",
                  )}
                >
                  {a.level === "error" ? (
                    <CircleExclamation aria-hidden className="size-3.5" />
                  ) : (
                    <TriangleExclamation aria-hidden className="size-3.5" />
                  )}
                  {a.message}
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">{t("console.studio.planV2.noWarnings")}</p>
          )}
        </section>
      </div>
    );
    return (
      <DndContext
        collisionDetection={closestCenter}
        sensors={sensors}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
        onDragStart={onDragStart}
      >
        <title>{t("console.studio.plan.documentTitle", { title })}</title>
        <StudioShellV2
          actions={
            <>
              {more}
              {saveV2}
            </>
          }
          activeMode="plan"
          modeLinks={{
            ...(firstBoard ? { board: `/studio/boards/${firstBoard}` } : {}),
            lineup: "/studio#lineups",
            replay: "/studio/event-map",
          }}
          notices={
            <>
              {shortcutsCard}
              {readOnly ? (
                <div className="p-3">
                  <Notice kind="info" title={t("console.studio.planV2.readOnlyTitle")}>
                    {tenant?.name
                      ? t("console.studio.planV2.readOnlyBodyNamed", { academy: tenant.name })
                      : t("console.studio.planV2.readOnlyBody")}
                  </Notice>
                </div>
              ) : null}
            </>
          }
          panel={{ inspector: side }}
          panelTab="inspector"
          rail={drillsColumn}
          status={statusChip}
          title={titleV2}
          undo={
            readOnly
              ? null
              : {
                  canUndo: hist.past.length > 0,
                  canRedo: hist.future.length > 0,
                  onUndo: () => setHist(undoHistory),
                  onRedo: () => setHist(redoHistory),
                }
          }
          onPanelTab={() => undefined}
        >
          <div className="mx-auto max-w-4xl space-y-4 p-4" data-slot="studio-v2-plan">
            <TextArea
              disabled={readOnly}
              label={t("console.studio.plan.objectives")}
              maxLength={500}
              value={objectives}
              onChange={setObjectives}
            />
            <PlanTimelineBar fit={fit} segments={segments} startsAt={startsAt} />
            {fit.kind === "over" && !readOnly && plan.session ? (
              <Notice
                actions={
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => setBlocks(fitted.map((b) => ({ ...b })))}
                  >
                    {t("console.studio.plan.fitTo", { minutes: fit.session })}
                  </Button>
                }
                kind="warning"
                title={t("console.studio.planV2.overTitle", { minutes: fit.by })}
              >
                <div className="space-y-2">
                  <p>{t("console.studio.planV2.overBody", { minutes: fit.session })}</p>
                  <PlanFitTable blocks={blocks} rows={fitRows(blocks, fitted)} />
                </div>
              </Notice>
            ) : null}
            <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              <PlanList>
                {blocks.map((b, i) => (
                  <PlanBlockCard
                    key={b.id}
                    block={b}
                    drill={b.drillId ? byId.get(b.drillId) : undefined}
                    flagged={flagged.has(b.id)}
                    readOnly={readOnly}
                    start={starts[i]!}
                    startsAt={startsAt}
                    onChange={(next) => setBlocks(blocks.map((x) => (x.id === b.id ? next : x)))}
                    onRemove={() => setBlocks(blocks.filter((x) => x.id !== b.id))}
                  />
                ))}
                {!blocks.length ? (
                  <li className="type-small rounded-surface border border-dashed border-separator p-6 text-center text-muted">
                    {t("console.studio.planV2.empty")}
                  </li>
                ) : null}
              </PlanList>
            </SortableContext>
            {!readOnly ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  className="md:hidden"
                  size="sm"
                  variant="secondary"
                  onPress={() => setDrillsSheet(true)}
                >
                  <Plus aria-hidden className="size-4" /> {t("console.studio.planV2.addDrillSheet")}
                </Button>
                <span className="type-label text-muted">{t("console.studio.planV2.addBlock")}</span>
                {PLAN_PHASES.map((p) => (
                  <Button key={p} size="sm" variant="secondary" onPress={() => addBlock(p)}>
                    <Plus aria-hidden className="size-4" /> {phaseWord(t, p)}
                  </Button>
                ))}
                <span className="type-caption ms-auto text-muted tabular-nums">
                  {t("console.studio.planV2.blockCount", { count: blocks.length, max: 40 })}
                </span>
              </div>
            ) : null}
          </div>
        </StudioShellV2>
        <DragOverlay dropAnimation={null}>
          {dragging?.type === "drill" ? (
            <span className="inline-flex rounded-control bg-surface px-3 py-2 type-small font-semibold shadow-lg ring-1 ring-separator">
              {dragging.drill.title}
            </span>
          ) : null}
        </DragOverlay>
        <ConfirmDialog
          isOpen={archiving}
          spec={{
            title: t("console.studio.planV2.archiveTitle", { title }),
            body: t("console.studio.planV2.archiveBody"),
            confirmLabel: t("console.studio.planV2.archivePlan"),
          }}
          onConfirm={async () => {
            try {
              await archive.mutateAsync({ kind: "plan", id: plan.id });
              leave.release();
              notify.success(t("console.studio.planV2.archived"));
              void navigate("/studio");
            } catch (e) {
              notify.apiError(e);
            }
          }}
          onOpenChange={setArchiving}
        />
        <OverlaySheet
          ariaLabel={t("console.studio.plan.drills")}
          isOpen={drillsSheet}
          placement="bottom"
          size="md"
          onOpenChange={setDrillsSheet}
        >
          <Sheet.Header className="pb-2">
            <Sheet.Heading className="type-h3">
              {t("console.studio.planV2.addDrillSheet")}
            </Sheet.Heading>
          </Sheet.Header>
          <Sheet.Body
            className="flex flex-col gap-2 overflow-y-auto pb-4"
            data-slot="plan-drills-sheet"
          >
            {drillsList}
          </Sheet.Body>
        </OverlaySheet>
        {leave.prompt}
      </DndContext>
    );
  }

  return (
    <DndContext
      collisionDetection={closestCenter}
      sensors={sensors}
      onDragCancel={() => setDragging(null)}
      onDragEnd={onDragEnd}
      onDragStart={onDragStart}
    >
      <CoachStudioShell
        bodyScroll
        headerActions={headerActions}
        mode={mode}
        onModeChange={handleModeChange}
        panelLabel={t("console.studio.plan.panelLabel")}
        status={statusChip}
        title={headerTitle}
      >
        <title>{t("console.studio.plan.documentTitle", { title })}</title>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-4">
            <Card className="gap-3 p-4">
              {/* Session totals on the KPI primitive (E23). */}
              <KpiStrip label={t("console.studio.plan.totals")}>
                <MetricKpi
                  detail={
                    plan.session
                      ? t("console.studio.plan.ofSession", { minutes: plan.session.minutes })
                      : undefined
                  }
                  display={minutesWord(t, totals.minutes)}
                  label={t("console.studio.plan.minutes")}
                  value={totals.minutes}
                />
                <MetricKpi label={t("console.studio.plan.load")} value={totals.load} />
                <MetricKpi
                  display={`${totals.avgIntensity} / 5`}
                  label={t("console.studio.plan.averageIntensity")}
                  value={totals.avgIntensity}
                />
              </KpiStrip>
              {plan.session &&
              totals.minutes !== plan.session.minutes &&
              !readOnly &&
              blocks.length ? (
                <Button
                  className="self-start"
                  size="sm"
                  variant="secondary"
                  onPress={() => setBlocks(fitToSession(blocks, plan.session!.minutes))}
                >
                  {t("console.studio.plan.fitTo", { minutes: plan.session.minutes })}
                </Button>
              ) : null}
              <div
                aria-label={t("console.studio.plan.minutesByPhase")}
                className="flex h-3 overflow-hidden rounded-full bg-surface-secondary"
                role="img"
              >
                {PLAN_PHASES.map((p) =>
                  totals.byPhase[p] ? (
                    <span
                      key={p}
                      className={PHASE_TONE[p]}
                      style={{
                        width: `${(totals.byPhase[p] / Math.max(1, totals.minutes)) * 100}%`,
                      }}
                      title={`${phaseWord(t, p)} ${t("console.studio.plan.minutesShort", { minutes: totals.byPhase[p] })}`}
                    />
                  ) : null,
                )}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {PLAN_PHASES.map((p) => (
                  <li key={p} className="type-small flex items-center gap-1.5">
                    <span aria-hidden className={clsx("size-2.5 rounded-sm", PHASE_TONE[p])} />
                    {phaseWord(t, p)}{" "}
                    <span className="font-semibold tabular-nums">
                      {t("console.studio.plan.minutesShort", { minutes: totals.byPhase[p] })}
                    </span>
                  </li>
                ))}
              </ul>
              {advice.length ? (
                <ul aria-label={t("console.studio.plan.checks")} className="space-y-1">
                  {advice.map((a, i) => (
                    <li
                      key={i}
                      className={clsx(
                        "type-small flex items-center gap-1.5",
                        a.level === "error" ? "text-danger" : "text-warning",
                      )}
                    >
                      {a.level === "error" ? (
                        <CircleExclamation aria-hidden className="size-3.5" />
                      ) : (
                        <TriangleExclamation aria-hidden className="size-3.5" />
                      )}
                      {a.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Card>

            <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              <PlanList>
                {blocks.map((b, i) => (
                  <BlockRow
                    key={b.id}
                    block={b}
                    drill={b.drillId ? byId.get(b.drillId) : undefined}
                    flagged={flagged.has(b.id)}
                    readOnly={readOnly}
                    start={starts[i]!}
                    onChange={(next) => setBlocks(blocks.map((x) => (x.id === b.id ? next : x)))}
                    onRemove={() => setBlocks(blocks.filter((x) => x.id !== b.id))}
                  />
                ))}
                {!blocks.length ? (
                  <li className="type-small rounded-xl border border-dashed border-border p-6 text-center text-muted">
                    {t("console.studio.plan.empty")}
                  </li>
                ) : null}
              </PlanList>
            </SortableContext>
            {!readOnly ? (
              <div className="flex flex-wrap gap-2">
                {PLAN_PHASES.map((p) => (
                  <Button
                    key={p}
                    size="sm"
                    variant="secondary"
                    onPress={() =>
                      setBlocks([
                        ...blocks,
                        {
                          id: newId(),
                          phase: p,
                          title: phaseWord(t, p),
                          drillId: null,
                          durationMin: p === "cool_down" ? 8 : p === "warm_up" ? 12 : 15,
                          intensity:
                            p === "cool_down" ? 1 : p === "warm_up" ? 2 : p === "game" ? 4 : 3,
                          notes: null,
                        },
                      ])
                    }
                  >
                    <Plus aria-hidden className="size-4" /> {phaseWord(t, p)}
                  </Button>
                ))}
              </div>
            ) : null}
            <TextArea
              disabled={readOnly}
              label={t("console.studio.plan.objectives")}
              maxLength={500}
              value={objectives}
              onChange={setObjectives}
            />
          </div>

          <aside className="min-w-0 space-y-4">
            <Panel title={t("console.studio.plan.attachTitle")}>
              <div className="space-y-3">
                <SelectInput
                  disabled={readOnly || !!plan.session}
                  label={t("console.studio.plan.team")}
                  options={[
                    { id: "", label: t("console.studio.plan.noTeam") },
                    ...sameSportTeams.map((tm) => ({ id: tm.id as string, label: tm.name })),
                  ]}
                  value={teamId ?? ""}
                  onChange={(v) => setTeamId(v ? (v as Id<"team">) : null)}
                />
                <SessionAttach
                  canEdit={!readOnly && !dirty}
                  itemId={plan.id}
                  kind="plan"
                  session={plan.session}
                  teamId={plan.teamId}
                />
                {dirty && !readOnly ? (
                  <p className="type-small text-muted">
                    {t("console.studio.plan.saveBeforeAttach")}
                  </p>
                ) : null}
              </div>
            </Panel>
            <Panel
              description={t("console.studio.plan.drillsHint")}
              title={t("console.studio.plan.drills")}
            >
              <div className="space-y-2">
                <SearchFilter
                  label={t("console.studio.plan.searchDrills")}
                  placeholder={t("console.studio.plan.searchDrills")}
                  value={q}
                  onChange={setQ}
                />
                {drillsQ.isLoading ? (
                  <RowsSkeleton rows={4} />
                ) : drillsQ.error ? (
                  <ErrorNote error={drillsQ.error} onRetry={() => void drillsQ.refetch()} />
                ) : (
                  <ul
                    aria-label={t("console.studio.kit.drillLibrary")}
                    className="max-h-[50vh] space-y-1.5 overflow-y-auto"
                  >
                    {visibleDrills.map((d) => (
                      <DrillTile key={d.id} disabled={readOnly} drill={d} />
                    ))}
                  </ul>
                )}
                <Link className="type-small text-link underline" href="/studio/drills">
                  {t("console.studio.plan.openLibrary")}
                </Link>
              </div>
            </Panel>
          </aside>
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging?.type === "drill" ? (
            <span className="inline-flex rounded-lg bg-surface px-3 py-2 type-small font-semibold shadow-lg ring-1 ring-border">
              {dragging.drill.title}
            </span>
          ) : null}
        </DragOverlay>
        {leave.prompt}
      </CoachStudioShell>
    </DndContext>
  );
}
