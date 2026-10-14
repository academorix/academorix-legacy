import type { StudioBoardView, StudioPlayer } from "@academorix/api";
import {
  useLiveBoardsEnabled,
  usePresenceRoom,
  useSaveStudioBoard,
  useStudioBoard,
  useStudioSquad,
  useStudioTeams,
} from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { participantsBucket, roomId } from "@academorix/collaboration";
import {
  applyFormation,
  canRedo,
  canUndo,
  createHistory,
  DEFAULT_LAYER_FOR,
  dropAthlete,
  EQUIPMENT_LABEL,
  execute,
  findElement,
  formation as formationOf,
  nextElementId,
  placeFormation,
  positionsAt,
  redo,
  removeFromBoard,
  replaceAthlete,
  resolveKeyframes,
  seal,
  sport,
  surface as surfaceOf,
  totalDuration,
  undo,
  type ArrowType,
  type BoardCommand,
  type BoardContent,
  type BoardElement,
  type BoardHistory,
  type EquipmentKind,
  type Formation,
  type Id,
  type Point,
  type SurfaceId,
} from "@academorix/domain";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  ArrowLeft,
  ArrowUturnCcwLeft,
  ArrowUturnCwRight,
  ChevronLeft,
  Circle as CircleIcon,
  FloppyDisk,
  Font,
  Hand,
  HandPointUp,
  Keyboard,
  MagnifierMinus,
  MagnifierPlus,
  Picture,
  Printer,
  SquareDashed,
} from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useBlocker, useParams } from "react-router";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { useDiscardSpec } from "@/components/dashboard/drawer";
import { PageShell } from "@/components/dashboard/layout";
import { notify } from "@/components/platform/notify";
import { ConflictDialog } from "@/components/dashboard/presence/conflict-dialog";
import { PresenceLiveRegion } from "@/components/dashboard/presence/live-region";
import { PresenceAvatars } from "@/components/dashboard/presence/presence-avatars";
import {
  NewerVersionNotice,
  SoftLockBanner,
  editingOthers,
} from "@/components/dashboard/presence/softlock-banner";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { useT } from "@/lib/i18n";

import { BoardCanvas, type CanvasHandle, type Tool } from "./board-canvas";
import { downloadPng, printPdf } from "./export";
import { FormationPicker } from "./formation-picker";
import { ElementInspector, LayersPanel } from "./inspector";
import { ARROW_PAINT, tokenRadius } from "./palette";
import { RosterPanel, type PlayerDragData } from "./roster-panel";
import { SequenceBuilder, SwimSetBuilder } from "./set-builders";
import { SelectInput, TextInput, toastError } from "./studio-kit";
import { Timeline } from "./timeline";
import { useLiveBoard } from "./live/use-live-board";

/** Route: /studio/boards/:id — lazy chunk; the only place Konva is loaded. */
export function BoardEditorRoute() {
  const tr = useT();
  const { id } = useParams();
  const q = useStudioBoard(id as Id<"board">);
  // Bumped by "Reload their changes" (spec 047): remount the editor on the fresh board.
  const [reloads, setReloads] = useState(0);
  if (q.isLoading) return <RowsSkeleton label={tr("console.studio.board.loading")} rows={8} />;
  if (q.error || !q.data) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <BoardEditor
      key={`${q.data.id}:${reloads}`}
      board={q.data}
      latestVersion={async () => (await q.refetch()).data?.version ?? null}
      onReload={() => {
        void q.refetch().then(() => setReloads((n) => n + 1));
      }}
    />
  );
}

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  h: "pan",
  p: "player",
  o: "opponent",
  b: "ball",
  c: "coach",
  "1": "arrow:pass",
  "2": "arrow:run",
  "3": "arrow:dribble",
  "4": "arrow:shot",
  r: "zone-rect",
  e: "zone-ellipse",
  t: "text",
  q: "equip:cone",
};

/** Keys → catalog key of what they do. */
const SHORTCUTS = [
  ["V / H", "console.studio.board.shortcut.selectPan"],
  ["P / O / B / C", "console.studio.board.shortcut.tokens"],
  ["1 2 3 4", "console.studio.board.shortcut.arrows"],
  ["R / E", "console.studio.board.shortcut.zones"],
  ["T / Q", "console.studio.board.shortcut.textCone"],
  ["⌘Z / ⇧⌘Z", "console.studio.board.shortcut.undoRedo"],
  ["⌘D / ⌘A", "console.studio.board.shortcut.duplicateAll"],
  ["⌫", "console.studio.board.shortcut.deleteSelection"],
  ["Arrows", "console.studio.board.shortcut.nudge"],
  ["G", "console.studio.board.shortcut.grid"],
  ["K / Enter", "console.studio.board.shortcut.stepPlay"],
  ["+ − 0", "console.studio.board.shortcut.zoom"],
  ["⌘S", "console.studio.board.shortcut.save"],
] as const;

function isTyping(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

function BoardDrop({ children }: { children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: "board-drop" });
  return (
    <div
      ref={setNodeRef}
      data-testid="studio-board-canvas"
      className={clsx(
        "relative h-full rounded-xl transition-shadow",
        isOver && "ring-4 ring-accent/60",
      )}
    >
      {children}
    </div>
  );
}

function ToolButton({
  label,
  shortcut,
  active,
  onPress,
  children,
  disabled,
}: {
  label: string;
  shortcut?: string;
  active: boolean;
  onPress: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Button
      isIconOnly
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={active}
      className={clsx(active && "bg-accent text-accent-foreground")}
      isDisabled={disabled}
      size="sm"
      variant={active ? "primary" : "ghost"}
      onPress={onPress}
    >
      {children}
    </Button>
  );
}

const ArrowGlyph = ({ type }: { type: ArrowType }) => (
  <svg aria-hidden className="size-4" viewBox="0 0 16 16">
    <path
      d={type === "dribble" ? "M2 12 L5 8 L7 11 L10 6 L12 5" : "M2 13 L12 4"}
      fill="none"
      stroke={
        type === "pass"
          ? "currentColor"
          : ARROW_PAINT[type].color === "#ffffff"
            ? "currentColor"
            : ARROW_PAINT[type].color
      }
      strokeDasharray={type === "run" ? "2 1.6" : undefined}
      strokeWidth={type === "shot" ? 2.4 : 1.6}
    />
    <path d="M9 3.5 L13 3.5 L13 7.5" fill="none" stroke="currentColor" strokeWidth={1.4} />
  </svg>
);

type RightTab = "props" | "formation" | "layers" | "board";

function BoardEditor({
  board,
  onReload,
  latestVersion,
}: {
  board: StudioBoardView;
  onReload(): void;
  latestVersion(): Promise<number | null>;
}) {
  // `t` names tools and tokens throughout this file, so the translator is `tr`.
  const tr = useT();
  const discardSpec = useDiscardSpec();
  const readOnly = !board.canEdit;
  const config = sport(board.sportKey).studio;
  const [history, setHistory] = useState<BoardHistory>(() => createHistory(board.content));
  const [savedRev, setSavedRev] = useState(0);
  const [version, setVersion] = useState(board.version);
  const [title, setTitle] = useState(board.title);
  const [teamId, setTeamId] = useState<Id<"team"> | null>(board.teamId);
  const [shared, setShared] = useState(board.sharedWithAthletes);
  const [metaDirty, setMetaDirty] = useState(false);
  const [tool, setTool] = useState<Tool>("select");
  const [selection, setSelection] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [preview, setPreview] = useState(false);
  const [time, setTime] = useState(0);
  const [grid, setGrid] = useState(0.5);
  const [panHeld, setPanHeld] = useState(false);
  const [eventId, setEventId] = useState<Id<"event"> | null>(null);
  const [tab, setTab] = useState<RightTab>("props");
  const [dragging, setDragging] = useState<StudioPlayer | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const canvas = useRef<CanvasHandle>(null);

  const content = history.present;

  // --- collaboration (spec 047) -------------------------------------------------------------
  // Live Boards on: co-editing over Yjs, cursors, content persisted by the server. Off (or the
  // live stream unavailable): single editor + presence soft-lock + the version guard on save.
  const replacePresent = useCallback(
    (next: BoardContent) => setHistory((h) => (h.present === next ? h : { ...h, present: next })),
    [setHistory],
  );
  const live = useLiveBoard({
    boardId: board.id,
    enabled: useLiveBoardsEnabled(),
    present: content,
    replacePresent,
  });
  const liveOn = live.active && live.state?.status !== "unavailable";
  const dirty = (!liveOn && history.revision !== savedRev) || metaDirty;
  const room = roomId("board", board.id);
  const presence = usePresenceRoom(room, { editing: !readOnly && dirty });
  const [conflict, setConflict] = useState(false);
  const trackEvent = useTrack();
  const analyticsBase = {
    record_type: "board" as const,
    participants_bucket: participantsBucket(presence.total || presence.others.length + 1),
    surface: "console" as const,
  };
  const joinedStatus = presence.status;
  useEffect(() => {
    if (joinedStatus === "live" || joinedStatus === "partial")
      trackEvent("presence_room_joined", { ...analyticsBase, outcome: joinedStatus });
    // once per status change, not per participant count
  }, [joinedStatus]);
  const softLocked = !liveOn && editingOthers(presence).length > 0;
  useEffect(() => {
    if (softLocked) trackEvent("presence_softlock_shown", { ...analyticsBase, outcome: "shown" });
  }, [softLocked]);
  const pointerRef = useRef<Point | null>(null);
  useEffect(() => {
    if (liveOn) live.setAwareness(pointerRef.current, selection);
  }, [selection, liveOn]);
  const s = content.surfaceId ? surfaceOf(content.surfaceId) : null;

  const squadQ = useStudioSquad(teamId, eventId);
  const players = useMemo(() => squadQ.data?.players ?? [], [squadQ.data]);
  const squad = useMemo(() => new Map(players.map((p) => [p.athleteId as string, p])), [players]);
  const onBoard = useMemo(
    () => new Set(content.tokens.map((t) => t.athleteId).filter((x): x is Id<"athlete"> => !!x)),
    [content.tokens],
  );
  const teams = useStudioTeams();
  const save = useSaveStudioBoard();

  // --- positions for the current view ------------------------------------------------------
  const keys = useMemo(() => resolveKeyframes(content), [content]);
  const total = totalDuration(content);
  const play = useMemo(
    () => (preview ? positionsAt(content, time, undefined, keys) : null),
    [preview, content, time, keys],
  );
  const positions = play ? play.positions : (keys[Math.min(active, keys.length - 1)] ?? keys[0]!);
  const shownKeyframe = play ? play.keyframe + (play.progress > 0 ? 1 : 0) : active;
  const anchors = useMemo<Point[]>(() => {
    const fm = formationOf(content.formationId);
    return fm && content.surfaceId ? placeFormation(fm, content.surfaceId) : [];
  }, [content.formationId, content.surfaceId]);

  // --- commands ----------------------------------------------------------------------------
  const exec = useCallback(
    (cmd: BoardCommand, coalesceKey?: string) => {
      if (readOnly) return;
      setHistory((h) => execute(h, cmd, { coalesceKey }));
    },
    [readOnly],
  );

  const onTranslate = useCallback(
    (ids: readonly string[], dx: number, dy: number, phase: "move" | "end") => {
      if (readOnly) return;
      if (phase === "end") {
        setHistory(seal);
        return;
      }
      setHistory((h) => {
        const c = h.present;
        const movable = new Set([...c.tokens, ...c.equipment].map((e) => e.id));
        if (active > 0 && c.frames[active - 1]) {
          // Editing a step: movable elements record where they go in this keyframe.
          const k = resolveKeyframes(c)[active]!;
          const moved = ids.filter((id) => movable.has(id));
          const rest = ids.filter((id) => !movable.has(id));
          let next = h;
          if (moved.length)
            next = execute(
              next,
              {
                type: "frame_positions",
                frameId: c.frames[active - 1]!.id,
                positions: Object.fromEntries(
                  moved.map((id) => [id, { x: k.get(id)!.x + dx, y: k.get(id)!.y + dy }]),
                ),
              },
              { coalesceKey: "drag" },
            );
          if (rest.length)
            next = execute(next, { type: "translate", ids: rest, dx, dy }, { coalesceKey: "drag" });
          return next;
        }
        return execute(h, { type: "translate", ids, dx, dy }, { coalesceKey: "drag" });
      });
    },
    [active, readOnly],
  );

  const addElements = (els: BoardElement[]) => {
    exec({ type: "add", elements: els });
    setSelection(els.map((e) => e.id));
  };

  const onPlace = (t: Tool, at: Point) => {
    const layerFor = (el: BoardElement["el"]) => DEFAULT_LAYER_FOR[el];
    if (t === "player" || t === "opponent" || t === "ball" || t === "coach") {
      const id = nextElementId(
        content,
        live.idPrefix(t === "opponent" ? "o" : t === "ball" ? "ball" : t === "coach" ? "c" : "p"),
      );
      addElements([
        {
          el: "token",
          id,
          layerId: layerFor("token"),
          kind: t,
          athleteId: null,
          label: "",
          number: null,
          role: null,
          slotId: null,
          x: at.x,
          y: at.y,
          note: null,
        },
      ]);
    } else if (t === "text") {
      const id = nextElementId(content, live.idPrefix("n"));
      addElements([
        {
          el: "note",
          id,
          layerId: layerFor("note"),
          x: at.x,
          y: at.y,
          text: tr("console.studio.board.noteDefault"),
        },
      ]);
      setTab("props");
      setTool("select");
    } else if (t.startsWith("equip:")) {
      const id = nextElementId(content, live.idPrefix("e"));
      addElements([
        {
          el: "equipment",
          id,
          layerId: layerFor("equipment"),
          kind: t.slice(6) as EquipmentKind,
          x: at.x,
          y: at.y,
          rotation: 0,
        },
      ]);
    }
  };

  const onArrow = (type: ArrowType, points: number[], from: string | null, to: string | null) => {
    const id = nextElementId(content, live.idPrefix("a"));
    addElements([
      {
        el: "arrow",
        id,
        layerId: DEFAULT_LAYER_FOR.arrow,
        type,
        points,
        fromTokenId: from,
        toTokenId: to,
        appearsAt: active,
        label: null,
      },
    ]);
  };
  const onZone = (shape: "rect" | "ellipse", r: { x: number; y: number; w: number; h: number }) => {
    const id = nextElementId(content, live.idPrefix("z"));
    addElements([
      { el: "zone", id, layerId: DEFAULT_LAYER_FOR.zone, shape, ...r, tone: "accent", label: null },
    ]);
    setTool("select");
  };

  const deleteSelection = () => {
    if (!selection.length) return;
    exec({ type: "remove", ids: selection });
    setSelection([]);
  };

  const duplicate = () => {
    const els = selection
      .map((id) => findElement(content, id))
      .filter((e): e is BoardElement => !!e);
    if (!els.length || readOnly) return;
    const used = new Set(
      [
        ...content.tokens,
        ...content.arrows,
        ...content.zones,
        ...content.equipment,
        ...content.notes,
        ...content.frames,
      ].map((e) => e.id),
    );
    const fresh = (prefix: string) => {
      let n = 1;
      while (used.has(`${prefix}${n}`)) n++;
      used.add(`${prefix}${n}`);
      return `${prefix}${n}`;
    };
    const copies = els.map((e): BoardElement => {
      if (e.el === "arrow")
        return {
          ...e,
          id: fresh(live.idPrefix("a")),
          points: e.points.map((v) => v + 2),
          fromTokenId: null,
          toTokenId: null,
        };
      // A copied player is a generic token — an athlete is on the board once.
      if (e.el === "token")
        return {
          ...e,
          id: fresh(live.idPrefix("p")),
          x: e.x + 2,
          y: e.y + 2,
          athleteId: null,
          slotId: null,
          label: e.athleteId ? (e.role ?? "") : e.label,
        };
      if (e.el === "zone") return { ...e, id: fresh(live.idPrefix("z")), x: e.x + 2, y: e.y + 2 };
      if (e.el === "equipment")
        return { ...e, id: fresh(live.idPrefix("e")), x: e.x + 2, y: e.y + 2 };
      return { ...e, id: fresh(live.idPrefix("n")), x: e.x + 2, y: e.y + 2 };
    });
    addElements(copies);
  };

  const applyShape = (f: Formation, side: "home" | "away") => {
    exec({ type: "replace", content: applyFormation(content, f.id, side) });
    notify.success(
      side === "home"
        ? tr("console.studio.board.formationApplied", { name: f.name })
        : tr("console.studio.board.opponentsIn", { name: f.name }),
    );
  };

  // --- save --------------------------------------------------------------------------------
  const doSave = (overrideVersion?: number) => {
    if (readOnly || save.isPending) return;
    const rev = history.revision;
    // Live: the server bumps the version as it persists the document; its record_changed
    // events (presence) carry the latest, which a title / team / sharing save must name.
    const v =
      overrideVersion ?? (liveOn ? Math.max(version, presence.lastChange?.version ?? 0) : version);
    save.mutate(
      {
        id: board.id,
        version: v,
        title,
        sportKey: board.sportKey,
        teamId,
        content,
        sharedWithAthletes: shared,
        drillId: board.drillId,
      },
      {
        onSuccess: (b) => {
          setVersion(b.version);
          setSavedRev(rev);
          setMetaDirty(false);
          notify.success(tr("console.studio.board.saved"));
        },
        onError: (e) => {
          // A stale version (2.4): someone saved first — the Conflict Warning, not a toast.
          if ((e as { code?: string }).code === "aborted") setConflict(true);
          else toastError(tr("console.studio.board.saveFailed"), e);
        },
      },
    );
  };

  const resolveConflict = async (outcome: "reloaded" | "overwritten" | "cancelled") => {
    setConflict(false);
    trackEvent("presence_conflict", { ...analyticsBase, outcome });
    if (outcome === "reloaded") onReload();
    if (outcome === "overwritten") {
      const latest = await latestVersion();
      if (latest !== null) {
        setVersion(latest);
        doSave(latest);
      }
    }
  };

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // In-app navigation (back link, StudioNav, sidebar, browser Back) away from unsaved edits
  // asks "Discard unsaved changes?" first — beforeunload only covers reload / tab close.
  const leaving = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );

  // --- playback ----------------------------------------------------------------------------
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      setTime((t) => {
        const next = Math.max(0, t) + Math.max(0, now - last);
        if (next >= total) {
          setPlaying(false);
          return total;
        }
        return next;
      });
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, total]);

  const togglePlay = () => {
    if (!content.frames.length) return;
    if (playing) setPlaying(false);
    else {
      setPreview(true);
      setSelection([]);
      if (time >= total) setTime(0);
      setPlaying(true);
    }
  };
  const selectStep = (k: number) => {
    setPlaying(false);
    setPreview(false);
    setActive(k);
    const times = [0];
    content.frames.forEach((f) => times.push(times[times.length - 1]! + f.durationMs));
    setTime(times[k] ?? 0);
  };

  // --- export ------------------------------------------------------------------------------
  const exportImage = (kind: "png" | "pdf") => {
    setSelection([]);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const url = canvas.current?.toDataURL(2000);
        if (!url) return;
        if (kind === "png") downloadPng(url, title);
        else
          printPdf(
            url,
            title,
            content.tokens
              .filter((t) => t.note)
              .map(
                (t) =>
                  `${t.label || t.role || tr("console.studio.board.player")}${t.role && t.label ? ` (${t.role})` : ""}: ${t.note}`,
              ),
          );
      }),
    );
  };

  // --- keyboard ----------------------------------------------------------------------------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "s") {
        e.preventDefault();
        doSave();
        return;
      }
      if (mod && k === "z") {
        e.preventDefault();
        setHistory((h) => (e.shiftKey ? redo(h) : undo(h)));
        return;
      }
      if (mod && k === "y") {
        e.preventDefault();
        setHistory(redo);
        return;
      }
      if (mod && k === "a") {
        e.preventDefault();
        setSelection(
          [
            ...content.tokens,
            ...content.arrows,
            ...content.zones,
            ...content.equipment,
            ...content.notes,
          ].map((x) => x.id),
        );
        return;
      }
      if (mod && k === "d") {
        e.preventDefault();
        duplicate();
        return;
      }
      if (mod) return;
      if (e.key === " ") {
        e.preventDefault();
        setPanHeld(true);
        return;
      }
      if (e.key === "Escape") {
        setSelection([]);
        setTool("select");
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        togglePlay();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selection.length) {
        e.preventDefault();
        deleteSelection();
        return;
      }
      if (e.key.startsWith("Arrow") && selection.length && !readOnly) {
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        onTranslate(selection, dx, dy, "move");
        return;
      }
      if (k === "g") {
        setGrid((g) => (g ? 0 : 0.5));
        return;
      }
      if (k === "k" && !readOnly && content.mode === "field") {
        exec({
          type: "replace",
          content: {
            ...content,
            frames: [
              ...content.frames,
              {
                id: nextElementId(content, live.idPrefix("f")),
                durationMs: 1500,
                positions: {},
                label: null,
              },
            ],
          },
        });
        selectStep(content.frames.length + 1);
        return;
      }
      if (e.key === "+" || e.key === "=") return canvas.current?.zoom(1.2);
      if (e.key === "-") return canvas.current?.zoom(1 / 1.2);
      if (e.key === "0") return canvas.current?.fit();
      const t = TOOL_KEYS[k];
      if (t && (!readOnly || t === "select" || t === "pan")) setTool(t);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === " ") setPanHeld(false);
      if (e.key.startsWith("Arrow")) setHistory(seal);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  });

  // --- roster → board (dnd-kit) --------------------------------------------------------------
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!dragging) return;
    const track = (ev: PointerEvent) => {
      lastPointer.current = { x: ev.clientX, y: ev.clientY };
    };
    window.addEventListener("pointermove", track, { capture: true, passive: true });
    return () => window.removeEventListener("pointermove", track, { capture: true });
  }, [dragging]);
  const onDragStart = (e: DragStartEvent) => {
    const d = e.active.data.current as PlayerDragData | undefined;
    lastPointer.current = null;
    if (d?.type === "player") setDragging(d.player);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const d = e.active.data.current as PlayerDragData | undefined;
    if (readOnly || !d || d.type !== "player" || !s || !teamId) return;

    // The pointer's last client position (robust to scrolling mid-drag, unlike activator + delta).
    const start = e.activatorEvent as PointerEvent;
    const last = lastPointer.current ?? {
      x: start.clientX + e.delta.x,
      y: start.clientY + e.delta.y,
    };
    const at = canvas.current?.clientToSurface(last.x, last.y);
    if (!at) return;

    const who = { athleteId: d.player.athleteId, label: d.player.label, number: d.player.number };
    const r = dropAthlete(content, who, at, {
      positions,
      radius: tokenRadius(s.field.w) * 1.6,
    });
    exec({ type: "replace", content: r.content });
    setSelection([r.tokenId]);

    // Announce to assistive tech
    const playerName = `${d.player.number !== null ? `#${d.player.number} ` : ""}${d.player.name}`;
    if (r.replaced) {
      const tokenEl = r.content.tokens.find((t) => t.id === r.tokenId);
      const previousAthlete = tokenEl?.athleteId ? squad.get(tokenEl.athleteId) : null;
      const previousName = previousAthlete
        ? `${previousAthlete.number !== null ? `#${previousAthlete.number} ` : ""}${previousAthlete.name}`
        : (tokenEl?.role ?? tokenEl?.label ?? "generic token");
      setAnnouncement(
        tr("console.studio.board.replacedAnnounce", { player: playerName, previous: previousName }),
      );
    } else {
      setAnnouncement(tr("console.studio.board.placedAnnounce", { player: playerName }));
    }
  };

  const sameSportTeams = (teams.data ?? []).filter((t) => t.sportKey === board.sportKey);
  const liveStatus = live.state?.status;
  const savedLabel = readOnly
    ? liveOn && liveStatus === "live"
      ? tr("console.studio.board.readOnlyLive")
      : tr("console.studio.common.readOnly")
    : save.isPending
      ? tr("console.studio.common.saving")
      : liveOn && liveStatus !== "live"
        ? tr("console.studio.board.reconnecting")
        : dirty
          ? tr("console.studio.common.unsaved")
          : liveOn
            ? tr("console.studio.board.liveSaved")
            : tr("console.studio.common.allSaved");

  const headerTitle = (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Link
        aria-label={tr("console.studio.common.back")}
        className="rounded-md p-1 text-muted hover:bg-surface-secondary"
        to={board.drillId ? "/studio/drills" : "/studio"}
      >
        <ArrowLeft aria-hidden className="size-5 rtl:-scale-x-100" />
      </Link>
      <TextInput
        hideLabel
        className="w-72 max-w-full"
        disabled={readOnly}
        label={tr("console.studio.board.titleLabel")}
        maxLength={80}
        value={title}
        onChange={(v) => {
          setTitle(v);
          setMetaDirty(true);
        }}
      />
      <Chip size="sm" variant="soft">
        <Chip.Label>{sport(board.sportKey).name}</Chip.Label>
      </Chip>
      {board.drillId ? (
        <Chip color="accent" size="sm" variant="soft">
          <Chip.Label>{tr("console.studio.board.drillDiagram")}</Chip.Label>
        </Chip>
      ) : null}
      <span
        aria-live="polite"
        className={clsx("type-small", dirty && !readOnly ? "text-warning" : "text-muted")}
      >
        {savedLabel}
      </span>
      <PresenceAvatars view={presence} />
      <PresenceLiveRegion room={room} view={presence} />
      <h1 className="sr-only">{title}</h1>
    </div>
  );

  // Soft-lock + newer-version notice (single-editor mode only: live boards merge instead).
  const collabNotices = liveOn ? null : (
    <>
      <SoftLockBanner noun="board" view={presence} />
      <NewerVersionNotice noun="board" version={version} view={presence} onReload={onReload} />
    </>
  );
  const conflictDialog = (
    <>
      <ConflictDialog
        by={presence.lastChange?.by ?? editingOthers(presence)[0] ?? null}
        isOpen={conflict}
        noun="board"
        onCancel={() => void resolveConflict("cancelled")}
        onOverwrite={() => void resolveConflict("overwritten")}
        onReload={() => void resolveConflict("reloaded")}
      />
      <ConfirmDialog
        isOpen={blocker.state === "blocked"}
        spec={discardSpec}
        onConfirm={() => {
          leaving.current = true;
          blocker.proceed?.();
        }}
        onOpenChange={(open) => {
          if (open) return;
          if (!leaving.current) blocker.reset?.();
          leaving.current = false;
        }}
      />
    </>
  );
  const headerActions = (
    <div className="flex flex-wrap items-center gap-1.5">
      {content.mode === "field" ? (
        <>
          <Button size="sm" variant="secondary" onPress={() => exportImage("png")}>
            <Picture aria-hidden className="size-4" /> PNG
          </Button>
          <Button size="sm" variant="secondary" onPress={() => exportImage("pdf")}>
            <Printer aria-hidden className="size-4" /> PDF
          </Button>
        </>
      ) : null}
      {!readOnly ? (
        <Button
          isDisabled={!dirty || save.isPending || title.trim().length < 2}
          size="sm"
          onPress={() => doSave()}
        >
          <FloppyDisk aria-hidden className="size-4" /> {tr("console.studio.common.save")}
        </Button>
      ) : null}
    </div>
  );

  const boardSettings = (
    <div className="space-y-3">
      {content.mode === "field" && s ? (
        <SelectInput<SurfaceId>
          disabled={readOnly}
          label={tr("console.studio.home.surface")}
          options={config.surfaces.map((id) => ({ id, label: surfaceOf(id).label }))}
          value={s.id}
          onChange={(id) => {
            const keep = formationOf(content.formationId)?.format === surfaceOf(id).format;
            exec({
              type: "replace",
              content: {
                ...content,
                surfaceId: id,
                formationId: keep ? content.formationId : null,
              },
            });
          }}
        />
      ) : null}
      {!board.drillId ? (
        <SelectInput
          disabled={readOnly}
          label={tr("console.studio.plan.team")}
          options={[
            { id: "", label: tr("console.studio.board.noTeamPersonal") },
            ...sameSportTeams.map((t) => ({ id: t.id as string, label: t.name })),
          ]}
          value={teamId ?? ""}
          onChange={(v) => {
            setTeamId(v ? (v as Id<"team">) : null);
            setMetaDirty(true);
          }}
        />
      ) : null}
      {!board.drillId ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            checked={shared}
            className="mt-1 accent-(--accent)"
            disabled={readOnly || !teamId}
            type="checkbox"
            onChange={(e) => {
              setShared(e.target.checked);
              setMetaDirty(true);
            }}
          />
          <span>
            <span className="font-semibold">{tr("console.studio.board.share")}</span>
            <span className="type-small block text-muted">
              {tr("console.studio.board.shareHint")}
            </span>
          </span>
        </label>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            checked={grid > 0}
            className="accent-(--accent)"
            type="checkbox"
            onChange={(e) => setGrid(e.target.checked ? 0.5 : 0)}
          />
          {tr("console.studio.board.snapGrid")} <kbd className="text-[10px] text-muted">G</kbd>
        </label>
      </div>
    </div>
  );

  // --- non-field modes: set builder / sequences --------------------------------------------
  if (content.mode !== "field")
    return (
      <div className="space-y-4">
        <title>{tr("console.studio.board.documentTitle", { title })}</title>
        <header className="flex flex-wrap items-center justify-between gap-2">
          {headerTitle}
          {headerActions}
        </header>
        {collabNotices}
        {conflictDialog}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            isDisabled={!canUndo(history)}
            size="sm"
            variant="ghost"
            onPress={() => setHistory(undo)}
          >
            <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />{" "}
            {tr("console.studio.board.undo")}
          </Button>
          <Button
            isDisabled={!canRedo(history)}
            size="sm"
            variant="ghost"
            onPress={() => setHistory(redo)}
          >
            <ArrowUturnCwRight aria-hidden className="size-4 rtl:-scale-x-100" />{" "}
            {tr("console.studio.board.redo")}
          </Button>
        </div>
        {content.mode === "sets" ? (
          <SwimSetBuilder content={content} exec={exec} readOnly={readOnly} squad={players} />
        ) : (
          <SequenceBuilder content={content} exec={exec} readOnly={readOnly} />
        )}
        <Card className="max-w-xl p-3">{boardSettings}</Card>
      </div>
    );

  const tools: { t: Tool; label: string; key: string; icon: ReactNode }[] = [
    {
      t: "select",
      label: tr("console.studio.board.tool.select"),
      key: "V",
      icon: <HandPointUp aria-hidden className="size-4" />,
    },
    {
      t: "pan",
      label: tr("console.studio.board.tool.pan"),
      key: "H",
      icon: <Hand aria-hidden className="size-4" />,
    },
    {
      t: "player",
      label: tr("console.studio.inspector.ourPlayer"),
      key: "P",
      icon: (
        <span aria-hidden className="size-3.5 rounded-full bg-[#c6f432] ring-1 ring-black/50" />
      ),
    },
    {
      t: "opponent",
      label: tr("console.studio.inspector.opponent"),
      key: "O",
      icon: (
        <span aria-hidden className="size-3.5 rounded-full bg-[#e5484d] ring-1 ring-black/50" />
      ),
    },
    {
      t: "ball",
      label: tr("console.studio.inspector.ball"),
      key: "B",
      icon: <CircleIcon aria-hidden className="size-3" />,
    },
    {
      t: "arrow:pass",
      label: tr("console.studio.board.tool.passArrow"),
      key: "1",
      icon: <ArrowGlyph type="pass" />,
    },
    {
      t: "arrow:run",
      label: tr("console.studio.board.tool.runArrow"),
      key: "2",
      icon: <ArrowGlyph type="run" />,
    },
    {
      t: "arrow:dribble",
      label: tr("console.studio.board.tool.dribbleArrow"),
      key: "3",
      icon: <ArrowGlyph type="dribble" />,
    },
    {
      t: "arrow:shot",
      label: tr("console.studio.board.tool.shotArrow"),
      key: "4",
      icon: <ArrowGlyph type="shot" />,
    },
    {
      t: "zone-rect",
      label: tr("console.studio.board.tool.rectZone"),
      key: "R",
      icon: <SquareDashed aria-hidden className="size-4" />,
    },
    {
      t: "zone-ellipse",
      label: tr("console.studio.board.tool.ellipseZone"),
      key: "E",
      icon: <CircleIcon aria-hidden className="size-4 opacity-70" />,
    },
    {
      t: "text",
      label: tr("console.studio.inspector.text"),
      key: "T",
      icon: <Font aria-hidden className="size-4" />,
    },
  ];
  const equipTool = tool.startsWith("equip:") ? (tool.slice(6) as EquipmentKind) : null;

  return (
    <DndContext
      collisionDetection={pointerWithin}
      sensors={sensors}
      onDragCancel={() => setDragging(null)}
      onDragEnd={onDragEnd}
      onDragStart={onDragStart}
    >
      <PageShell actions={headerActions} pageId="studio-board" title={headerTitle} variant="canvas">
        <div className="flex min-h-full flex-col gap-3 p-3">
          <title>{tr("console.studio.board.documentTitle", { title })}</title>
          {collabNotices}
          {conflictDialog}
          <div
            aria-label={tr("console.studio.board.tools")}
            className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1"
            role="toolbar"
          >
            {tools.map((x) => (
              <ToolButton
                key={x.t}
                active={tool === x.t}
                disabled={readOnly && x.t !== "select" && x.t !== "pan"}
                label={x.label}
                shortcut={x.key}
                onPress={() => setTool(x.t)}
              >
                {x.icon}
              </ToolButton>
            ))}
            <SelectInput
              hideLabel
              className="w-40"
              disabled={readOnly}
              label={tr("console.studio.board.equipmentTool")}
              options={[
                { id: "", label: tr("console.studio.board.equipmentPlaceholder") },
                ...config.equipment.map((k) => ({ id: k, label: EQUIPMENT_LABEL[k] })),
              ]}
              value={equipTool ?? ""}
              onChange={(v) => setTool(v ? (`equip:${v}` as Tool) : "select")}
            />
            <span aria-hidden className="mx-1 h-5 w-px bg-border" />
            <Button
              isDisabled={!canUndo(history) || readOnly}
              isIconOnly
              aria-label={tr("console.studio.board.undoShortcut")}
              size="sm"
              variant="ghost"
              onPress={() => setHistory(undo)}
            >
              <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <Button
              isDisabled={!canRedo(history) || readOnly}
              isIconOnly
              aria-label={tr("console.studio.board.redoShortcut")}
              size="sm"
              variant="ghost"
              onPress={() => setHistory(redo)}
            >
              <ArrowUturnCwRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
            <span aria-hidden className="mx-1 h-5 w-px bg-border" />
            <Button
              isIconOnly
              aria-label={tr("console.studio.board.zoomOut")}
              size="sm"
              variant="ghost"
              onPress={() => canvas.current?.zoom(1 / 1.2)}
            >
              <MagnifierMinus aria-hidden className="size-4" />
            </Button>
            <Button
              isIconOnly
              aria-label={tr("console.studio.board.zoomIn")}
              size="sm"
              variant="ghost"
              onPress={() => canvas.current?.zoom(1.2)}
            >
              <MagnifierPlus aria-hidden className="size-4" />
            </Button>
            <Button size="sm" variant="ghost" onPress={() => canvas.current?.fit()}>
              {tr("console.studio.board.fit")}
            </Button>
            <Button
              aria-expanded={showKeys}
              className="ms-auto"
              size="sm"
              variant="ghost"
              onPress={() => setShowKeys((v) => !v)}
            >
              <Keyboard aria-hidden className="size-4" /> {tr("console.studio.board.shortcuts")}
            </Button>
          </div>
          {showKeys ? (
            <Card className="p-3">
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {SHORTCUTS.map(([k, v]) => (
                  <div key={k} className="flex gap-2">
                    <dt className="type-data w-28 shrink-0 font-semibold">{k}</dt>
                    <dd className="text-muted">{tr(v)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ) : null}
          <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[15rem_minmax(0,1fr)_18rem]">
            <Card className="order-2 max-h-[max(420px,calc(100dvh-19rem))] min-h-0 gap-2 overflow-hidden p-3 xl:order-1">
              <h2 className="type-h3">{tr("console.studio.lineup.squad")}</h2>
              <RosterPanel
                eventId={eventId}
                loading={squadQ.isLoading}
                players={players}
                readOnly={readOnly}
                teamId={teamId}
                onBoard={onBoard}
                onEventChange={setEventId}
              />
            </Card>
            <div className="order-1 aspect-[4/3] w-full min-w-0 xl:order-2 xl:aspect-auto xl:h-[max(420px,calc(100dvh-19rem))]">
              <BoardDrop>
                <BoardCanvas
                  ref={canvas}
                  anchors={anchors}
                  content={content}
                  grid={grid}
                  keyframe={shownKeyframe}
                  panHeld={panHeld}
                  playing={preview}
                  positions={positions}
                  readOnly={readOnly || preview}
                  selection={selection}
                  squad={squad}
                  tool={tool}
                  onArrow={onArrow}
                  onPlace={onPlace}
                  onResizeZone={(id, r) => exec({ type: "update", id, patch: r })}
                  onSelect={(ids, additive) =>
                    setSelection((cur) => {
                      if (!additive) return ids;
                      // Shift-click toggles one element; a shift-marquee adds to the selection.
                      if (ids.length === 1)
                        return cur.includes(ids[0]!)
                          ? cur.filter((x) => x !== ids[0])
                          : [...cur, ids[0]!];
                      return [...new Set([...cur, ...ids])];
                    })
                  }
                  onTranslate={onTranslate}
                  onZone={onZone}
                  remote={liveOn ? live.peers : undefined}
                  onPointer={
                    liveOn
                      ? (p) => {
                          pointerRef.current = p;
                          live.setAwareness(p, selection);
                        }
                      : undefined
                  }
                />
              </BoardDrop>
            </div>
            <Card className="order-3 max-h-[max(420px,calc(100dvh-19rem))] min-h-0 gap-3 overflow-y-auto p-3">
              <div
                aria-label={tr("console.studio.board.panels")}
                className="flex flex-wrap gap-1"
                role="tablist"
              >
                {(
                  [
                    ["props", "console.studio.board.tab.props"],
                    ["formation", "console.studio.board.tab.formation"],
                    ["layers", "console.studio.board.tab.layers"],
                    ["board", "console.studio.board.tab.board"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    aria-selected={tab === id}
                    className={clsx(
                      "rounded-full px-2.5 py-1 text-xs font-semibold",
                      tab === id
                        ? "bg-foreground text-background"
                        : "text-muted hover:bg-surface-secondary",
                    )}
                    role="tab"
                    type="button"
                    onClick={() => setTab(id)}
                  >
                    {tr(label)}
                  </button>
                ))}
              </div>
              <div role="tabpanel">
                {tab === "props" ? (
                  <ElementInspector
                    content={content}
                    exec={exec}
                    readOnly={readOnly}
                    selection={selection}
                    squad={squad}
                    onDelete={deleteSelection}
                    onReplaceAthlete={(player) => {
                      if (!selection[0]) return;
                      const who = {
                        athleteId: player.athleteId,
                        label: player.label,
                        number: player.number,
                      };
                      exec({
                        type: "replace",
                        content: replaceAthlete(content, selection[0], who),
                      });
                      const playerName = `${player.number !== null ? `#${player.number} ` : ""}${player.name}`;
                      setAnnouncement(
                        tr("console.studio.board.placedAnnounce", { player: playerName }),
                      );
                    }}
                    onRemoveFromBoard={() => {
                      if (!selection[0]) return;
                      exec({
                        type: "replace",
                        content: removeFromBoard(content, selection[0], "delete"),
                      });
                      setSelection([]);
                    }}
                  />
                ) : tab === "formation" && s ? (
                  <div className="space-y-3">
                    <FormationPicker
                      disabled={readOnly}
                      surfaceId={s.id}
                      value={content.formationId}
                      onPick={(f) => applyShape(f, "home")}
                    />
                    {content.formationId &&
                    formationOf(content.formationId)?.area === "full" &&
                    !readOnly ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => applyShape(formationOf(content.formationId)!, "away")}
                      >
                        {tr("console.studio.board.mirror")}
                      </Button>
                    ) : null}
                    <p className="type-small text-muted">
                      {tr("console.studio.board.formationHint")}
                    </p>
                  </div>
                ) : tab === "layers" ? (
                  <LayersPanel content={content} exec={exec} readOnly={readOnly} />
                ) : (
                  boardSettings
                )}
              </div>
            </Card>
          </div>
          <Timeline
            active={active}
            content={content}
            exec={exec}
            newFrameId={() => nextElementId(content, live.idPrefix("f"))}
            playing={playing}
            readOnly={readOnly}
            time={time}
            onActive={selectStep}
            onPlay={togglePlay}
            onScrub={(t) => {
              setPlaying(false);
              setPreview(true);
              setTime(t);
            }}
          />
          {active > 0 && !preview ? (
            <p className="type-small flex items-center gap-1 text-muted">
              <ChevronLeft aria-hidden className="size-3 rtl:-scale-x-100" />
              {tr("console.studio.board.editingStep", { n: active })}
            </p>
          ) : null}
          {announcement ? (
            <p className="sr-only" role="status">
              {announcement}
            </p>
          ) : null}
        </div>
      </PageShell>
      {createPortal(
        <DragOverlay dropAnimation={null}>
          {dragging ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-[#c6f432] px-3 py-1 text-sm font-semibold text-[#141612] shadow-lg">
              {dragging.number !== null ? `#${dragging.number}` : null} {dragging.name}
            </span>
          ) : null}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
