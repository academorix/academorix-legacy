import { notify } from "@/components/platform/notify";
import { ConfirmDialog } from "@/components/dashboard/crud";
import type { StudioLineupView, StudioPlayer } from "@academorix/api";
import {
  useArchiveStudioItem,
  useFlag,
  useSaveStudioLineup,
  useStudioFormations,
  useStudioLineup,
  useStudioSquad,
} from "@academorix/api/react";
import {
  assignSlot,
  changeFormation,
  checkLineup,
  emptyBoardContent,
  formation as findFormation,
  moveToBench,
  placeFormation,
  removeFromLineup,
  sport,
  surface as surfaceOf,
  type Id,
  type LineupContent,
  type SurfaceId,
} from "@academorix/domain";
import {
  closestCenter,
  DndContext,
  DragOverlay,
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
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowLeft, CircleExclamation, FloppyDisk, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Card, Chip, Dropdown, Link } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { useLeaveGuard } from "@/components/dashboard/drawer";
import { ErrorNote, Panel, RowsSkeleton } from "@/components/dashboard/ui";
import { useT } from "@/components/i18n/i18n";

import { FormationPicker } from "./formation-picker";
import { CoachStudioShell, useStudioMode } from "./studio-shell";
import { StudioEditorClose, useStudioEditorSheet } from "./studio-page";
import { StudioShellV2 } from "./v2/studio-shell-v2";
import { DraggablePlayer, type PlayerDragData } from "./roster-panel";
import {
  PlayerStatus,
  SelectInput,
  SessionAttach,
  TextArea,
  TextInput,
  toastError,
} from "./studio-kit";
import { SurfaceSvg } from "./surface-svg";

export function LineupBuilderRoute() {
  const t = useT();
  const { id } = useParams();
  const q = useStudioLineup(id as Id<"lineup">);
  if (q.isLoading) return <RowsSkeleton label={t("console.studio.lineup.loading")} rows={8} />;
  if (q.error || !q.data) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  return <LineupBuilder key={q.data.id} lineup={q.data} />;
}

type From = "squad" | "bench" | "slot";
type DragData = PlayerDragData & { from?: From };

function SlotTarget({
  slotId,
  role,
  player,
  left,
  top,
  captain,
  readOnly,
}: {
  slotId: string;
  role: string;
  player: StudioPlayer | undefined;
  left: number;
  top: number;
  captain: boolean;
  readOnly: boolean;
}) {
  const t = useT();
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: `slot:${slotId}` });
  const {
    setNodeRef: setDragRef,
    isDragging,
    attributes,
    listeners,
  } = useDraggable({
    id: `slotp:${player?.athleteId ?? slotId}`,
    data: player ? ({ type: "player", player, from: "slot" } satisfies DragData) : undefined,
    disabled: readOnly || !player,
  });
  const warn =
    player && (player.availability !== "available" || player.eligibility === "ineligible");
  return (
    <div
      ref={setDropRef}
      className="absolute flex w-24 -translate-x-1/2 -translate-y-1/2 flex-col items-center"
      // rtl-physical: pitch coordinates — the formation does not mirror in Arabic
      style={{ left: `${left}%`, top: `${top}%` }}
    >
      <div
        ref={setDragRef}
        aria-label={
          player
            ? captain
              ? t("console.studio.lineup.slotCaptain", { role, name: player.name })
              : t("console.studio.lineup.slotFilled", { role, name: player.name })
            : t("console.studio.lineup.slotEmpty", { role })
        }
        className={clsx(
          "flex size-10 items-center justify-center rounded-full border-2 type-small font-extrabold shadow",
          player
            ? "border-foreground bg-accent text-accent-foreground"
            : "border-dashed border-white/80 bg-black/25 text-white",
          isOver && "ring-4 ring-white/70",
          warn && "outline-2 outline-offset-2 outline-warning outline-dashed",
          player && !readOnly && "cursor-grab",
          isDragging && "opacity-40",
        )}
        {...attributes}
        {...listeners}
      >
        {player ? (player.number ?? player.label.slice(0, 2)) : role}
      </div>
      <span className="mt-1 max-w-full truncate rounded bg-black/55 px-1.5 text-[11px] font-semibold text-white">
        {player
          ? `${player.label}${captain ? ` ${t("console.studio.lineup.captainShort")}` : ""}`
          : role}
      </span>
    </div>
  );
}

function BenchItem({ player, readOnly }: { player: StudioPlayer; readOnly: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `bench:${player.athleteId}`,
    data: { type: "player", player, from: "bench" } satisfies DragData,
    disabled: readOnly,
  });
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "flex items-center gap-2 rounded-lg border border-border bg-surface px-2 py-1.5",
        !readOnly &&
          "cursor-grab outline-none hover:bg-default focus-visible:ring-2 focus-visible:ring-focus active:cursor-grabbing",
        isDragging && "relative z-10 cursor-grabbing opacity-70 shadow-overlay",
      )}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
    >
      <span className="type-data w-7 text-muted tabular-nums">
        {player.number !== null ? `#${player.number}` : ""}
      </span>
      <span className="min-w-0 flex-1 truncate type-small font-semibold">{player.name}</span>
      <PlayerStatus compact p={player} />
    </li>
  );
}

function DropList({
  id,
  label,
  children,
  className,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <ul
      ref={setNodeRef}
      aria-label={label}
      className={clsx(
        "min-h-16 space-y-1 rounded-xl p-1 transition-colors",
        isOver && "bg-accent/10",
        className,
      )}
    >
      {children}
    </ul>
  );
}

function LineupBuilder({ lineup }: { lineup: StudioLineupView }) {
  const t = useT();
  const readOnly = !lineup.canEdit;
  const navigate = useNavigate();
  const cfg = sport(lineup.sportKey).studio;
  const [mode, setMode] = useStudioMode();
  const v2 = useFlag("studio.layout.v2");
  const inSheet = useStudioEditorSheet() !== null;
  const [archiving, setArchiving] = useState(false);
  const [title, setTitle] = useState(lineup.title);
  const [surfaceId, setSurfaceId] = useState<SurfaceId>(
    lineup.surfaceId ?? cfg.surfaces[0] ?? "generic-field",
  );
  const [shared, setShared] = useState(lineup.sharedWithAthletes);
  const [l, setL] = useState<LineupContent>({
    formationId: lineup.formationId,
    formationVersion: lineup.formationVersion ?? null,
    slots: lineup.slots,
    bench: lineup.bench,
    captainId: lineup.captainId,
    setPieces: lineup.setPieces,
    notes: lineup.notes,
  });
  const [version, setVersion] = useState(lineup.version);
  const [seenVersion, setSeenVersion] = useState(lineup.version);
  if (seenVersion !== lineup.version) {
    setSeenVersion(lineup.version);
    setVersion((v) => Math.max(v, lineup.version));
  }
  const [dragging, setDragging] = useState<StudioPlayer | null>(null);
  const squadQ = useStudioSquad(lineup.teamId, lineup.eventId);
  const save = useSaveStudioLineup();
  const archive = useArchiveStudioItem();
  const players = useMemo(() => squadQ.data?.players ?? [], [squadQ.data]);
  const byId = useMemo(() => new Map(players.map((p) => [p.athleteId as string, p])), [players]);

  const snapshot = (x: object) => JSON.stringify(x);
  const [savedAs, setSavedAs] = useState(() =>
    snapshot({
      title: lineup.title,
      surfaceId: lineup.surfaceId ?? cfg.surfaces[0] ?? "generic-field",
      shared: lineup.sharedWithAthletes,
      l: {
        formationId: lineup.formationId,
        formationVersion: lineup.formationVersion ?? null,
        slots: lineup.slots,
        bench: lineup.bench,
        captainId: lineup.captainId,
        setPieces: lineup.setPieces,
        notes: lineup.notes,
      },
    }),
  );
  const dirty = snapshot({ title, surfaceId, shared, l }) !== savedAs;
  // Leaving the page (links, sidebar, Back, tab close) with unsaved edits asks first.
  const leave = useLeaveGuard(dirty && !readOnly);

  // The academy's own formations (row 2.67). The lineup's pinned version comes first so a lineup
  // picked against v1 still draws v1 after the formation moves on; re-picking takes the latest.
  const academyQ = useStudioFormations(lineup.sportKey, !readOnly);
  const academy = useMemo(() => academyQ.data ?? [], [academyQ.data]);
  const pinned = lineup.formation ?? null;
  const pickable = useMemo(
    () => (pinned && !academy.some((f) => f.id === pinned.id) ? [...academy, pinned] : academy),
    [academy, pinned],
  );
  const formationOf = (id: string | null | undefined) =>
    findFormation(
      id,
      pinned && l.formationVersion === pinned.version ? [pinned, ...academy] : academy,
    );
  const s = surfaceOf(surfaceId);
  const fm = formationOf(l.formationId);
  const placed = fm ? placeFormation(fm, surfaceId) : [];
  const vb = s.viewBox;
  const inLineup = new Set(
    [...l.slots.map((x) => x.athleteId), ...l.bench].filter(Boolean) as string[],
  );
  const issues = checkLineup(
    l,
    players.map((p) => ({
      athleteId: p.athleteId,
      availability: p.availability,
      eligible: p.eligibility !== "ineligible",
    })),
    { playersPerSide: s.playersPerSide, maxBench: cfg.maxBench },
  );
  const everyone = [...l.slots.map((x) => x.athleteId), ...l.bench].filter(
    (x): x is Id<"athlete"> => !!x,
  );

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const onDragStart = (e: DragStartEvent) =>
    setDragging((e.active.data.current as DragData | undefined)?.player ?? null);
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const d = e.active.data.current as DragData | undefined;
    const over = e.over?.id ? String(e.over.id) : null;
    if (!d || !over || readOnly) return;
    const who = d.player.athleteId;
    if (over.startsWith("slot:")) setL(assignSlot(l, over.slice(5), who));
    else if (over === "bench") setL(moveToBench(l, who));
    else if (over.startsWith("bench:")) {
      const target = over.slice(6) as Id<"athlete">;
      if (d.from === "bench") {
        const from = l.bench.indexOf(who);
        const to = l.bench.indexOf(target);
        if (from >= 0 && to >= 0 && from !== to)
          setL({ ...l, bench: arrayMove([...l.bench], from, to) });
      } else setL(moveToBench(l, who, l.bench.indexOf(target)));
    } else if (over === "squad") setL(removeFromLineup(l, who));
  };

  const doSave = () =>
    save.mutate(
      {
        ...l,
        id: lineup.id,
        version,
        title,
        teamId: lineup.teamId,
        eventId: lineup.eventId,
        surfaceId,
        sharedWithAthletes: shared,
      },
      {
        onSuccess: (x) => {
          setVersion(x.version);
          setSavedAs(snapshot({ title, surfaceId, shared, l }));
          notify.success(t("console.studio.lineup.saved"));
        },
        onError: (err) => toastError(t("console.studio.lineup.saveFailed"), err),
      },
    );

  const surfaces = cfg.surfaces;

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
        label={t("console.studio.lineup.titleLabel")}
        maxLength={80}
        value={title}
        onChange={setTitle}
      />
      <Chip size="sm" variant="soft">
        <Chip.Label>{lineup.team.name}</Chip.Label>
      </Chip>
      <h1 className="sr-only">{title}</h1>
    </div>
  );

  const statusChip = (
    <Chip color={dirty && !readOnly ? "warning" : "default"} size="sm" variant="soft">
      <Chip.Label aria-live="polite">
        {readOnly
          ? t("console.studio.common.readOnly")
          : save.isPending
            ? t("console.studio.common.saving")
            : dirty
              ? t("console.studio.common.unsaved")
              : t("console.studio.common.allSaved")}
      </Chip.Label>
    </Chip>
  );

  const headerActions = !readOnly ? (
    <div className="flex gap-1.5">
      <Button
        isPending={archive.isPending}
        size="sm"
        variant="danger-soft"
        onPress={() =>
          archive.mutate(
            { kind: "lineup", id: lineup.id },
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
      <Button isDisabled={!dirty || save.isPending} size="sm" onPress={doSave}>
        <FloppyDisk aria-hidden className="size-4" /> {t("console.studio.common.save")}
      </Button>
    </div>
  ) : null;

  // Presentation mode is not offered for lineups
  const handleModeChange = (m: "normal" | "focus" | "presentation") => {
    if (m !== "presentation") setMode(m);
  };

  const body = (
    <div className="grid gap-4 xl:grid-cols-[16rem_minmax(0,1fr)_20rem]">
      <Card className="order-2 max-h-[70vh] gap-2 overflow-hidden p-3 xl:order-1">
        <h2 className="type-h3">{t("console.studio.lineup.squad")}</h2>
        <p className="type-small text-muted">{t("console.studio.lineup.squadHint")}</p>
        <DropList
          className="overflow-y-auto"
          id="squad"
          label={t("console.studio.lineup.notSelected")}
        >
          {players
            .filter((p) => !inLineup.has(p.athleteId))
            .map((p) => (
              <DraggablePlayer key={p.athleteId} disabled={readOnly} idPrefix="squad" player={p} />
            ))}
          {squadQ.isLoading ? (
            <li>
              <RowsSkeleton label={t("console.studio.lineup.loadingSquad")} rows={3} />
            </li>
          ) : null}
        </DropList>
      </Card>

      <div className="order-1 space-y-3 xl:order-2">
        <div className="relative overflow-hidden rounded-xl">
          <SurfaceSvg
            content={emptyBoardContent("field", surfaceId)}
            label={t("console.studio.lineup.surfaceLabel", { surface: s.label })}
          />
          <div className="absolute inset-0">
            {placed.map((p) => {
              const slot = l.slots.find((x) => x.slotId === p.id);
              const player = slot?.athleteId ? byId.get(slot.athleteId) : undefined;
              return (
                <SlotTarget
                  key={p.id}
                  captain={!!player && l.captainId === player.athleteId}
                  left={((p.x - vb.x) / vb.w) * 100}
                  player={player}
                  readOnly={readOnly}
                  role={p.role}
                  slotId={p.id}
                  top={((p.y - vb.y) / vb.h) * 100}
                />
              );
            })}
          </div>
          {!fm ? (
            <p className="absolute inset-x-0 top-1/2 text-center type-small font-semibold text-white">
              {t("console.studio.lineup.pickFormation")}
            </p>
          ) : null}
        </div>
        {issues.length ? (
          <ul aria-label={t("console.studio.lineup.checks")} className="space-y-1">
            {issues.map((i, k) => (
              <li
                key={k}
                className={clsx(
                  "type-small flex items-center gap-1.5",
                  i.level === "error" ? "text-danger" : "text-warning",
                )}
              >
                {i.level === "error" ? (
                  <CircleExclamation aria-hidden className="size-3.5" />
                ) : (
                  <TriangleExclamation aria-hidden className="size-3.5" />
                )}
                {i.message}
                {i.athleteId && byId.get(i.athleteId) ? `: ${byId.get(i.athleteId)!.name}` : ""}
              </li>
            ))}
          </ul>
        ) : null}
        <Panel
          description={
            cfg.maxBench
              ? t("console.studio.lineup.benchUpTo", { max: cfg.maxBench })
              : t("console.studio.lineup.benchReorder")
          }
          title={t("console.studio.lineup.benchTitle", { count: l.bench.length })}
        >
          <SortableContext
            items={l.bench.map((a) => `bench:${a}`)}
            strategy={verticalListSortingStrategy}
          >
            <DropList id="bench" label={t("console.studio.lineup.bench")}>
              {l.bench.map((a) => {
                const p = byId.get(a);
                return p ? <BenchItem key={a} player={p} readOnly={readOnly} /> : null;
              })}
              {!l.bench.length ? (
                <li className="type-small p-3 text-center text-muted">
                  {t("console.studio.lineup.dropSubs")}
                </li>
              ) : null}
            </DropList>
          </SortableContext>
        </Panel>
      </div>

      <aside className="order-3 space-y-4">
        <Panel title={t("console.studio.lineup.formation")}>
          <div className="space-y-3">
            <SelectInput<SurfaceId>
              disabled={readOnly}
              label={t("console.studio.lineup.pitch")}
              options={surfaces.map((id) => ({ id, label: surfaceOf(id).label }))}
              value={surfaceId}
              onChange={(id) => {
                setSurfaceId(id);
                if (fm && surfaceOf(id).format !== fm.format)
                  setL({ ...l, formationId: null, slots: [], bench: everyone });
              }}
            />
            <FormationPicker
              disabled={readOnly}
              custom={pickable}
              surfaceId={surfaceId}
              value={l.formationId}
              onPick={(f) => setL(changeFormation(l, f.id, [f]))}
            />
          </div>
        </Panel>
        <Panel title={t("console.studio.lineup.matchDay")}>
          <div className="space-y-3">
            <SessionAttach
              canEdit={!readOnly && !dirty}
              itemId={lineup.id}
              kind="lineup"
              session={lineup.session}
              teamId={lineup.teamId}
            />
            <SelectInput
              disabled={readOnly}
              label={t("console.studio.lineup.captain")}
              options={[
                { id: "", label: t("console.studio.lineup.noCaptain") },
                ...everyone.map((a) => ({ id: a as string, label: byId.get(a)?.name ?? a })),
              ]}
              value={l.captainId ?? ""}
              onChange={(v) => setL({ ...l, captainId: v ? (v as Id<"athlete">) : null })}
            />
            {cfg.setPieces.length ? (
              <div className="space-y-2">
                <p className="type-label text-muted">{t("console.studio.lineup.setPieces")}</p>
                {cfg.setPieces.map((sp) => {
                  const cur = l.setPieces.find((x) => x.kind === sp.key);
                  return (
                    <SelectInput
                      key={sp.key}
                      disabled={readOnly}
                      label={sp.label}
                      options={[
                        { id: "", label: "—" },
                        ...everyone.map((a) => ({
                          id: a as string,
                          label: byId.get(a)?.name ?? a,
                        })),
                      ]}
                      value={cur?.takerId ?? ""}
                      onChange={(v) => {
                        const takerId = v ? (v as Id<"athlete">) : null;
                        setL({
                          ...l,
                          setPieces: cur
                            ? l.setPieces.map((x) => (x.kind === sp.key ? { ...x, takerId } : x))
                            : [
                                ...l.setPieces,
                                { kind: sp.key, takerId, boardId: null, note: null },
                              ],
                        });
                      }}
                    />
                  );
                })}
              </div>
            ) : null}
            <TextArea
              disabled={readOnly}
              label={t("console.studio.lineup.notes")}
              maxLength={500}
              value={l.notes ?? ""}
              onChange={(v) => setL({ ...l, notes: v || null })}
            />
            <label className="flex items-start gap-2 type-small">
              <input
                checked={shared}
                className="mt-1 accent-(--accent)"
                disabled={readOnly}
                type="checkbox"
                onChange={(e) => setShared(e.target.checked)}
              />
              <span>
                <span className="font-semibold">{t("console.studio.lineup.share")}</span>
                <span className="type-small block text-muted">
                  {t("console.studio.lineup.shareHint")}
                </span>
              </span>
            </label>
            {dirty && !readOnly ? (
              <p className="type-small text-muted">{t("console.studio.lineup.saveBeforeAttach")}</p>
            ) : null}
          </div>
        </Panel>
      </aside>
    </div>
  );
  const dragOverlay = (
    <DragOverlay dropAnimation={null}>
      {dragging ? (
        <span className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 type-small font-semibold text-accent-foreground shadow-lg">
          {dragging.number !== null ? `#${dragging.number}` : null} {dragging.name}
        </span>
      ) : null}
    </DragOverlay>
  );

  // Coach Studio v2: the lineup in the editor frame, the Lineup tab current (CoachStudioBoard).
  if (v2)
    return (
      <DndContext
        collisionDetection={closestCenter}
        sensors={sensors}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
        onDragStart={onDragStart}
      >
        <title>{t("console.studio.lineup.documentTitle", { title })}</title>
        <StudioShellV2
          actions={
            !readOnly ? (
              <>
                <Dropdown>
                  <Button size="sm" variant="ghost">
                    {t("console.studio.v2.more")}
                  </Button>
                  <Dropdown.Popover placement="bottom end">
                    <Dropdown.Menu
                      aria-label={t("console.studio.v2.more")}
                      onAction={(key) => {
                        if (key === "archive") setArchiving(true);
                      }}
                    >
                      <Dropdown.Item
                        id="archive"
                        textValue={t("console.studio.lineupV2.archiveLineup")}
                        variant="danger"
                      >
                        {t("console.studio.lineupV2.archiveLineup")}
                      </Dropdown.Item>
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown>
                <Button isDisabled={!dirty || save.isPending} size="sm" onPress={doSave}>
                  <FloppyDisk aria-hidden className="size-4" />{" "}
                  {t("console.studio.lineupV2.saveLineup")}
                </Button>
              </>
            ) : null
          }
          activeMode="lineup"
          modeLinks={{ plan: "/studio#plans", replay: "/studio/event-map" }}
          panel={{}}
          panelTab="inspector"
          status={statusChip}
          title={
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
                label={t("console.studio.lineup.titleLabel")}
                maxLength={80}
                value={title}
                onChange={setTitle}
              />
              <span className="type-small text-muted">{lineup.team.name}</span>
              <h1 className="sr-only">{title}</h1>
            </div>
          }
          onPanelTab={() => undefined}
        >
          <div className="p-4" data-slot="studio-v2-lineup">
            {body}
          </div>
        </StudioShellV2>
        {dragOverlay}
        <ConfirmDialog
          isOpen={archiving}
          spec={{
            title: t("console.studio.lineupV2.archiveTitle", { title }),
            body: t("console.studio.lineupV2.archiveBody"),
            confirmLabel: t("console.studio.lineupV2.archiveLineup"),
          }}
          onConfirm={async () => {
            try {
              await archive.mutateAsync({ kind: "lineup", id: lineup.id });
              leave.release();
              notify.success(t("console.studio.lineupV2.archived"));
              void navigate("/studio");
            } catch (e) {
              notify.apiError(e);
            }
          }}
          onOpenChange={setArchiving}
        />
        {leave.prompt}
      </DndContext>
    );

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
        panelLabel={t("console.studio.lineup.panelLabel")}
        status={statusChip}
        title={headerTitle}
      >
        <title>{t("console.studio.lineup.documentTitle", { title })}</title>
        {body}
        {dragOverlay}
        {leave.prompt}
      </CoachStudioShell>
    </DndContext>
  );
}
