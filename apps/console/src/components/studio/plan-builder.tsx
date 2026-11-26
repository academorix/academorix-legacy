import type { StudioDrillView, StudioPlanView } from "@academorix/api";
import {
  useArchiveStudioItem,
  useSaveStudioPlan,
  useStudioDrills,
  useStudioPlan,
  useStudioTeams,
} from "@academorix/api/react";
import {
  blockStarts,
  checkPlan,
  DRILL_CATEGORY_LABEL,
  fitToSession,
  INTENSITY_LABEL,
  PLAN_PHASE_LABEL,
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
import { Button, Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { useLeaveGuard } from "@/components/dashboard/drawer";
import { SearchFilter } from "@/components/dashboard/filters";
import { notify } from "@/components/platform/notify";
import { KpiStrip } from "@/components/dashboard/analytics/kpi-strip";
import { MetricKpi } from "@/components/dashboard/analytics/metric-kpi";
import { ErrorNote, Panel, RowsSkeleton } from "@/components/dashboard/ui";
import { useT } from "@/lib/i18n";

import {
  fieldClass,
  minutesLabel,
  SaveStateChip,
  SelectInput,
  SessionAttach,
  TextArea,
  TextInput,
  toastError,
} from "./studio-kit";
import { CoachStudioShell, useStudioMode } from "./studio-shell";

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
        {DRILL_CATEGORY_LABEL[drill.category]} · {drill.durationMin} min ·{" "}
        {INTENSITY_LABEL[drill.intensity as IntensityLevel]}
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
            options={PLAN_PHASES.map((p) => ({ id: p, label: PLAN_PHASE_LABEL[p] }))}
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
              label: `${i} · ${INTENSITY_LABEL[i]}`,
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
                  <Link className="text-link underline" to={`/studio/boards/${drill.boardId}`}>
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

function PlanBuilder({ plan }: { plan: StudioPlanView }) {
  const t = useT();
  const readOnly = !plan.canEdit;
  const navigate = useNavigate();
  const [mode, setMode] = useStudioMode();
  const [title, setTitle] = useState(plan.title);
  const [teamId, setTeamId] = useState<Id<"team"> | null>(plan.teamId);
  const [objectives, setObjectives] = useState(plan.objectives);
  const [blocks, setBlocks] = useState<PlanBlock[]>(plan.blocks.map((b) => ({ ...b })));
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

  const headerTitle = (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Link
        aria-label={t("console.studio.common.back")}
        className="rounded-md p-1 text-muted hover:bg-surface-secondary"
        to="/studio"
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
                  display={minutesLabel(totals.minutes)}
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
                      title={`${PLAN_PHASE_LABEL[p]} ${t("console.studio.plan.minutesShort", { minutes: totals.byPhase[p] })}`}
                    />
                  ) : null,
                )}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {PLAN_PHASES.map((p) => (
                  <li key={p} className="type-small flex items-center gap-1.5">
                    <span aria-hidden className={clsx("size-2.5 rounded-sm", PHASE_TONE[p])} />
                    {PLAN_PHASE_LABEL[p]}{" "}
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
                          title: PLAN_PHASE_LABEL[p],
                          drillId: null,
                          durationMin: p === "cool_down" ? 8 : p === "warm_up" ? 12 : 15,
                          intensity:
                            p === "cool_down" ? 1 : p === "warm_up" ? 2 : p === "game" ? 4 : 3,
                          notes: null,
                        },
                      ])
                    }
                  >
                    <Plus aria-hidden className="size-4" /> {PLAN_PHASE_LABEL[p]}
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
                <Link className="type-small text-link underline" to="/development/drills">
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
