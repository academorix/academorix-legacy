import type { StudioBoardView, StudioPlayer } from "@academorix/api";
import {
  useLiveBoardsEnabled,
  usePresenceRoom,
  useSaveStudioBoard,
  useSaveStudioFormation,
  useStudioBoard,
  useStudioFormations,
  useStudioSquad,
  useStudioTeams,
} from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { participantsBucket, roomId } from "@academorix/collaboration";
import {
  applyAiOps,
  applyFormation,
  boardFormations,
  bringToFront,
  canRedo,
  canUndo,
  createHistory,
  curveArrow,
  DEFAULT_LAYER_FOR,
  dropAthlete,
  execute,
  findElement,
  checkFormationDraft,
  formation as findFormation,
  formationDraftFromBoard,
  formationTokenIds,
  nextElementId,
  nextMarkerLabel,
  patchesAt,
  placeFormation,
  positionsAt,
  redo,
  removeFromBoard,
  replaceAthlete,
  resolveKeyframes,
  resolvePatches,
  reverseArrow,
  sidePlayers,
  seal,
  sendToBack,
  sport,
  surface as surfaceOf,
  toggleLayerLock,
  totalDuration,
  undo,
  ungroupFormation,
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
  ChevronRight,
  FloppyDisk,
  PauseFill,
  PlayFill,
  Sparkles,
} from "@gravity-ui/icons";
import { Button, Card, Chip, Dropdown } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Link, useBlocker, useParams } from "react-router";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { useDiscardSpec } from "@/components/dashboard/drawer";
import { notify } from "@/components/platform/notify";
import { ActivityPanel } from "@/components/platform/records/activity-panel";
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
import { menuItems, type MenuTarget } from "./context-menu-model";
import { StudioContextMenu } from "./studio-context-menu";
import { downloadPng, downloadSvg, printPdf } from "./export";
import { FormationPicker } from "./formation-picker";
import { SurfaceSvg } from "./surface-svg";
import { ElementInspector, LayersPanel } from "./inspector";
import { tokenRadius } from "./palette";
import { RosterPanel, type PlayerDragData } from "./roster-panel";
import { SequenceBuilder, SwimSetBuilder } from "./set-builders";
import { SelectInput, TextInput, toastError } from "./studio-kit";
import { Timeline } from "./timeline";
import { useLiveBoard } from "./live/use-live-board";
import { CoachStudioShell, useStudioMode } from "./studio-shell";
import { BoardToolbar, buildToolGroups } from "./board-toolbar";
import { useStudioCommands } from "./use-studio-commands";
import { ShareMenu } from "./share-menu";
import { StudioAiBar } from "./studio-ai";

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
  d: "draw",
  l: "line",
  m: "marker",
  u: "measure",
};

/** Keys → catalog key of what they do. */
const SHORTCUTS = [
  ["V / H", "console.studio.board.shortcut.selectPan"],
  ["P / O / B / C", "console.studio.board.shortcut.tokens"],
  ["1 2 3 4", "console.studio.board.shortcut.arrows"],
  ["R / E", "console.studio.board.shortcut.zones"],
  ["T / Q", "console.studio.board.shortcut.textCone"],
  ["D / L / M / U", "console.studio.board.shortcut.drawTools"],
  ["⌘Z / ⇧⌘Z", "console.studio.board.shortcut.undoRedo"],
  ["⌘C / ⌘V", "console.studio.board.shortcut.copyPaste"],
  ["⌘D / ⌘A", "console.studio.board.shortcut.duplicateAll"],
  ["⌫", "console.studio.board.shortcut.deleteSelection"],
  ["Arrows", "console.studio.board.shortcut.nudge"],
  ["← →", "console.studio.board.shortcut.prevNextStep"],
  ["Home / End", "console.studio.board.shortcut.firstLastStep"],
  ["G", "console.studio.board.shortcut.grid"],
  ["K / Enter", "console.studio.board.shortcut.stepPlay"],
  ["+ − 0", "console.studio.board.shortcut.zoom"],
  ["⌘S", "console.studio.board.shortcut.save"],
  ["Shift+F10", "console.studio.board.shortcut.contextMenu"],
] as const;

/**
 * An element's SVG as XML, rendered into a detached node. Replaces react-dom/server's
 * renderToStaticMarkup, which added the whole server renderer to the bundle for one export.
 */
function staticSvgMarkup(node: ReactNode): string {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    flushSync(() => root.render(node));
    const svg = host.firstElementChild;
    return svg ? new XMLSerializer().serializeToString(svg) : "";
  } finally {
    root.unmount();
  }
}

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
  const [menu, setMenu] = useState<{ target: MenuTarget; x: number; y: number } | null>(null);
  const [markerKind, setMarkerKind] = useState<"number" | "letter">("number");
  const canvas = useRef<CanvasHandle>(null);
  const clipboard = useRef<BoardElement[]>([]);
  const lastPointerRef = useRef<Point | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [mode, setMode] = useStudioMode();
  // Studio AI: while a proposal is previewed the canvas draws it (read-only); the document,
  // history and live sync keep the real board until the coach applies it.
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPreview, setAiPreview] = useState<BoardContent | null>(null);

  const content = history.present;
  const view = aiPreview ?? content;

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
  // The academy's own formations (row 2.67) sit beside the built-in library everywhere.
  const formationsQ = useStudioFormations(board.sportKey, !readOnly);
  const academyFormations = useMemo(() => formationsQ.data ?? [], [formationsQ.data]);
  const formationOf = useCallback(
    (id: string | null | undefined) => findFormation(id, academyFormations),
    [academyFormations],
  );
  const placedFormations = useMemo(
    () => boardFormations(content, academyFormations),
    [content, academyFormations],
  );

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
  const keys = useMemo(() => resolveKeyframes(view), [view]);
  const patchKeys = useMemo(() => resolvePatches(view), [view]);
  const total = totalDuration(view);
  const activePatches = useMemo(
    () => patchKeys[Math.min(active, patchKeys.length - 1)] ?? new Map(),
    [patchKeys, active],
  );
  const play = useMemo(
    () => (preview ? positionsAt(view, time, undefined, keys) : null),
    [preview, view, time, keys],
  );
  const positions = play ? play.positions : (keys[Math.min(active, keys.length - 1)] ?? keys[0]!);
  const patches = play ? patchesAt(view, time, undefined, patchKeys) : activePatches;
  const shownKeyframe = play ? play.keyframe + (play.progress > 0 ? 1 : 0) : active;
  const anchors = useMemo<Point[]>(() => {
    const fm = formationOf(view.formationId);
    return fm && view.surfaceId ? placeFormation(fm, view.surfaceId) : [];
  }, [view.formationId, view.surfaceId, formationOf]);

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
    } else if (t === "marker") {
      const id = nextElementId(content, live.idPrefix("n"));
      addElements([
        {
          el: "note",
          id,
          layerId: layerFor("note"),
          x: at.x,
          y: at.y,
          text: nextMarkerLabel(content, markerKind),
          style: "marker",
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

  const onStroke = (points: number[]) => {
    const id = nextElementId(content, live.idPrefix("a"));
    addElements([
      {
        el: "arrow",
        id,
        layerId: DEFAULT_LAYER_FOR.arrow,
        type: "run",
        points,
        fromTokenId: null,
        toTokenId: null,
        appearsAt: active,
        label: null,
        style: "freehand",
      },
    ]);
  };

  const onLine = (points: [number, number, number, number]) => {
    const id = nextElementId(content, live.idPrefix("a"));
    addElements([
      {
        el: "arrow",
        id,
        layerId: DEFAULT_LAYER_FOR.arrow,
        type: "run",
        points,
        fromTokenId: null,
        toTokenId: null,
        appearsAt: active,
        label: null,
        style: "line",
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

  /**
   * Clones elements with new ids. An arrow loses its token links; a player becomes generic.
   * opts.offset: relative offset from original; opts.at: absolute position for first element anchor.
   */
  const cloneElements = (
    els: BoardElement[],
    opts: { offset: number } | { at: Point },
  ): BoardElement[] => {
    if (!els.length || readOnly) return [];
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

    // Calculate offset for "at" mode: move group so first element anchor lands on "at"
    let dx = 0;
    let dy = 0;
    if ("at" in opts) {
      const first = els[0];
      if (!first) return [];
      const firstAnchor =
        first.el === "arrow"
          ? { x: first.points[0] ?? 0, y: first.points[1] ?? 0 }
          : { x: first.x, y: first.y };
      dx = opts.at.x - firstAnchor.x;
      dy = opts.at.y - firstAnchor.y;
    }

    const offset = "offset" in opts ? opts.offset : 0;

    return els.map((e): BoardElement => {
      if (e.el === "arrow") {
        const basePoints = e.points.map((v) => v + offset);
        return {
          ...e,
          id: fresh(live.idPrefix("a")),
          points: "at" in opts ? basePoints.map((v, i) => v + (i % 2 === 0 ? dx : dy)) : basePoints,
          fromTokenId: null,
          toTokenId: null,
        };
      }
      // A copied player is a generic token — an athlete is on the board once.
      if (e.el === "token") {
        const x = e.x + offset + ("at" in opts ? dx : 0);
        const y = e.y + offset + ("at" in opts ? dy : 0);
        return {
          ...e,
          id: fresh(live.idPrefix("p")),
          x,
          y,
          athleteId: null,
          slotId: null,
          label: e.athleteId ? (e.role ?? "") : e.label,
        };
      }
      if (e.el === "zone") {
        const x = e.x + offset + ("at" in opts ? dx : 0);
        const y = e.y + offset + ("at" in opts ? dy : 0);
        return { ...e, id: fresh(live.idPrefix("z")), x, y };
      }
      if (e.el === "equipment") {
        const x = e.x + offset + ("at" in opts ? dx : 0);
        const y = e.y + offset + ("at" in opts ? dy : 0);
        return { ...e, id: fresh(live.idPrefix("e")), x, y };
      }
      const x = e.x + offset + ("at" in opts ? dx : 0);
      const y = e.y + offset + ("at" in opts ? dy : 0);
      return { ...e, id: fresh(live.idPrefix("n")), x, y };
    });
  };

  const duplicate = (ids = selection) => {
    const els = ids.map((id) => findElement(content, id)).filter((e): e is BoardElement => !!e);
    const copies = cloneElements(els, { offset: 2 });
    if (copies.length) addElements(copies);
  };

  const paste = (at?: Point) => {
    if (readOnly || !clipboard.current.length) return;
    const vb = s ? s.viewBox : { x: 0, y: 0, w: 105, h: 68 };
    const pasteAt = at ?? lastPointerRef.current ?? { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
    const copies = cloneElements(clipboard.current, { at: pasteAt });
    if (copies.length) {
      addElements(copies);
      setSelection(copies.map((e) => e.id));
    }
  };

  const selectAll = () => {
    setSelection(
      [
        ...content.tokens,
        ...content.arrows,
        ...content.zones,
        ...content.equipment,
        ...content.notes,
      ].map((x) => x.id),
    );
  };

  const runMenuAction = (actionId: string, target: MenuTarget) => {
    setMenu(null);

    switch (actionId) {
      case "assign":
      case "replace":
        if (target.kind === "token") {
          setSelection([target.id]);
          setTab("props");
        }
        break;
      case "set-number":
      case "set-role":
        if (target.kind === "token") {
          setSelection([target.id]);
          setTab("props");
          // Focus the properties tabpanel
          requestAnimationFrame(() => {
            const tabpanel = document.querySelector('[role="tabpanel"]') as HTMLElement;
            if (tabpanel) {
              tabpanel.setAttribute("tabIndex", "-1");
              tabpanel.focus();
            }
          });
        }
        break;
      case "remove-athlete":
        if (target.kind === "token") {
          exec({ type: "replace", content: removeFromBoard(content, target.id, "unassign") });
        }
        break;
      case "duplicate":
        if ("id" in target) {
          duplicate([target.id]);
        }
        break;
      case "bring-front":
        if ("id" in target) {
          exec({ type: "replace", content: bringToFront(content, [target.id]) });
        }
        break;
      case "send-back":
        if ("id" in target) {
          exec({ type: "replace", content: sendToBack(content, [target.id]) });
        }
        break;
      case "delete":
        if ("id" in target) {
          exec({ type: "remove", ids: [target.id] });
          setSelection([]);
        }
        break;
      case "arrow-pass":
      case "arrow-run":
      case "arrow-dribble":
      case "arrow-shot":
        if (target.kind === "arrow") {
          exec({
            type: "update",
            id: target.id,
            patch: { type: actionId.replace("arrow-", "") as ArrowType },
          });
        }
        break;
      case "reverse":
        if (target.kind === "arrow") {
          exec({ type: "replace", content: reverseArrow(content, target.id) });
        }
        break;
      case "curve":
        if (target.kind === "arrow") {
          exec({ type: "replace", content: curveArrow(content, target.id) });
        }
        break;
      case "lock-layer": {
        const element =
          target.kind === "zone"
            ? content.zones.find((z) => z.id === target.id)
            : target.kind === "note"
              ? content.notes.find((n) => n.id === target.id)
              : target.kind === "equipment"
                ? content.equipment.find((e) => e.id === target.id)
                : target.kind === "token"
                  ? content.tokens.find((t) => t.id === target.id)
                  : null;
        if (element) {
          exec({ type: "replace", content: toggleLayerLock(content, element.layerId) });
        }
        break;
      }
      case "paste":
        if (target.kind === "canvas") {
          paste(target.at);
        }
        break;
      case "add-player-here":
        if (target.kind === "canvas") {
          onPlace("player", target.at);
        }
        break;
      case "select-all":
        selectAll();
        break;
    }
  };

  const applyShape = (f: Formation, side: "home" | "away") => {
    exec({
      type: "replace",
      content: applyFormation(content, f.id, side, [f, ...academyFormations]),
    });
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
  const exportImage = (kind: "png" | "pdf" | "svg") => {
    setSelection([]);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (kind === "svg") {
          const svgMarkup = staticSvgMarkup(
            <SurfaceSvg
              content={content}
              positions={positions}
              patches={patches}
              keyframe={shownKeyframe}
              showNames
              label={title}
            />,
          );
          downloadSvg(svgMarkup, title);
          return;
        }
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

  // --- studio shell commands (⌘K) -----------------------------------------------------------
  const toolGroups = useMemo(() => buildToolGroups(tr), [tr]);
  useStudioCommands({
    onTool: setTool,
    onUndo: () => setHistory(undo),
    onRedo: () => setHistory(redo),
    onSave: doSave,
    onExportPng: () => exportImage("png"),
    onExportPdf: () => exportImage("pdf"),
    onExportSvg: () => exportImage("svg"),
    onZoomIn: () => canvas.current?.zoom(1.2),
    onZoomOut: () => canvas.current?.zoom(1 / 1.2),
    onFit: () => canvas.current?.fit(),
    mode,
    onModeChange: setMode,
    onShowKeys: () => setShowKeys((v) => !v),
    readOnly,
    toolGroups,
  });

  // --- keyboard ----------------------------------------------------------------------------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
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
        selectAll();
        return;
      }
      if (mod && k === "d") {
        e.preventDefault();
        duplicate();
        return;
      }
      if (mod && k === "c") {
        e.preventDefault();
        // Copy selection to clipboard
        const els = selection
          .map((id) => findElement(content, id))
          .filter((e): e is BoardElement => !!e);
        clipboard.current = els;
        return;
      }
      if (mod && k === "v") {
        e.preventDefault();
        // Paste at last known pointer or surface centre
        paste();
        return;
      }
      // Context menu: Shift+F10 or Menu key
      if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
        e.preventDefault();
        // Find selected element or canvas centre
        if (selection.length === 1) {
          const el = findElement(content, selection[0]!);
          if (el) {
            const point =
              el.el === "arrow"
                ? { x: el.points[0] ?? 0, y: el.points[1] ?? 0 }
                : { x: el.x, y: el.y };
            const client = canvas.current?.surfaceToClient(point);
            if (client) {
              const target: MenuTarget =
                el.el === "token"
                  ? { kind: "token", id: el.id }
                  : el.el === "arrow"
                    ? { kind: "arrow", id: el.id }
                    : el.el === "zone"
                      ? { kind: "zone", id: el.id }
                      : el.el === "equipment"
                        ? { kind: "equipment", id: el.id }
                        : { kind: "note", id: el.id };
              setMenu({ target, ...client });
            }
          }
        } else {
          // Canvas centre when no selection
          const vb = s ? s.viewBox : { x: 0, y: 0, w: 105, h: 68 };
          const centre = { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
          const client = canvas.current?.surfaceToClient(centre);
          if (client) {
            setMenu({ target: { kind: "canvas", at: centre }, ...client });
          }
        }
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
      // Step through timeline when nothing selected (direction flips in RTL)
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !selection.length) {
        e.preventDefault();
        const rtl = document.documentElement.dir === "rtl";
        const dir = (e.key === "ArrowRight") !== rtl ? 1 : -1;
        selectStep(Math.min(content.frames.length, Math.max(0, active + dir)));
        return;
      }
      // Go to first/last step with Home/End when nothing selected
      if (e.key === "Home" && !selection.length) {
        e.preventDefault();
        selectStep(0);
        return;
      }
      if (e.key === "End" && !selection.length) {
        e.preventDefault();
        selectStep(content.frames.length);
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
      if (t && (!readOnly || t === "select" || t === "pan" || t === "measure")) setTool(t);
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
        to={board.drillId ? "/development/drills" : "/studio"}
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
      {content.mode === "field" && !readOnly ? (
        <Button
          aria-pressed={aiOpen}
          size="sm"
          variant={aiOpen ? "primary" : "secondary"}
          onPress={() => {
            if (aiOpen) setAiPreview(null);
            setAiOpen(!aiOpen);
          }}
        >
          <Sparkles aria-hidden className="size-4" />
          {tr("console.studio.ai.open")}
        </Button>
      ) : null}
      {content.mode === "field" ? (
        <Dropdown>
          <Button size="sm" variant="secondary">
            {tr("console.studio.board.export")}
          </Button>
          <Dropdown.Popover placement="bottom end">
            <Dropdown.Menu
              aria-label={tr("console.studio.board.export")}
              onAction={(key) => exportImage(key as "png" | "pdf" | "svg")}
            >
              <Dropdown.Item id="png" textValue={tr("console.studio.board.exportPng")}>
                {tr("console.studio.board.exportPng")}
              </Dropdown.Item>
              <Dropdown.Item id="pdf" textValue={tr("console.studio.board.exportPdf")}>
                {tr("console.studio.board.exportPdf")}
              </Dropdown.Item>
              <Dropdown.Item id="svg" textValue={tr("console.studio.board.exportSvg")}>
                {tr("console.studio.board.exportSvg")}
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      ) : null}
      {!board.drillId ? (
        <ShareMenu
          boardId={board.id}
          readOnly={readOnly}
          shared={shared}
          teamId={teamId}
          teamName={teamId ? ((teams.data ?? []).find((t) => t.id === teamId)?.name ?? null) : null}
          title={title}
          metaDirty={metaDirty}
          onSharedChange={(v) => {
            setShared(v);
            setMetaDirty(true);
          }}
        />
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
                formations: boardFormations({ ...content, surfaceId: id }, academyFormations),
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

  const equipTool = tool.startsWith("equip:") ? (tool.slice(6) as EquipmentKind) : null;

  const panel = (
    <div className="space-y-3">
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
            activeStep={active}
            content={content}
            exec={exec}
            onStepPatch={
              active > 0 && !readOnly
                ? (id, patch) => {
                    exec(
                      {
                        type: "frame_patch",
                        frameId: content.frames[active - 1]!.id,
                        patches: { [id]: patch },
                      },
                      `patch:${id}`,
                    );
                  }
                : undefined
            }
            readOnly={readOnly}
            selection={selection}
            squad={squad}
            stepPatches={activePatches}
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
              setAnnouncement(tr("console.studio.board.placedAnnounce", { player: playerName }));
            }}
            onRemoveFromBoard={() => {
              if (!selection[0]) return;
              exec({
                type: "replace",
                content: removeFromBoard(content, selection[0], "delete"),
              });
              setSelection([]);
            }}
            markerKind={markerKind}
            onMarkerKind={setMarkerKind}
          />
        ) : tab === "formation" && s ? (
          <div className="space-y-3">
            <FormationPicker
              disabled={readOnly}
              custom={academyFormations}
              surfaceId={s.id}
              value={content.formationId}
              onPick={(f) => applyShape(f, "home")}
            />
            {!readOnly ? (
              <SaveAsFormation
                content={content}
                custom={academyFormations}
                sportKey={board.sportKey}
                onSaved={(f) => applyShape(f, "home")}
              />
            ) : null}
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
            {placedFormations.length ? (
              <section
                className="space-y-2"
                aria-label={tr("console.studio.board.formationOnBoard")}
              >
                <p className="type-small font-medium">
                  {tr("console.studio.board.formationOnBoard")}
                </p>
                {placedFormations.map(({ side, formationId }) => {
                  const name = formationOf(formationId)?.name ?? formationId;
                  return (
                    <div key={side} className="flex flex-wrap items-center gap-2">
                      <span className="type-small flex-1">
                        {tr(`console.studio.board.formationSide.${side}`, { name })}
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={tr("console.studio.board.formationSelect", { name })}
                        onPress={() => setSelection(formationTokenIds(content, side))}
                      >
                        {tr("console.studio.board.group.select")}
                      </Button>
                      {!readOnly ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={() => {
                            exec({
                              type: "replace",
                              content: ungroupFormation(content, side, academyFormations),
                            });
                            notify.success(tr("console.studio.board.formationUngrouped", { name }));
                          }}
                        >
                          {tr("console.studio.board.formationUngroup", { name })}
                        </Button>
                      ) : null}
                    </div>
                  );
                })}
              </section>
            ) : null}
            <p className="type-small text-muted">{tr("console.studio.board.formationHint")}</p>
          </div>
        ) : tab === "layers" ? (
          <LayersPanel content={content} exec={exec} readOnly={readOnly} />
        ) : (
          boardSettings
        )}
      </div>
    </div>
  );

  const presentationBar = (
    <div className="flex items-center gap-1 rounded-full border border-border bg-surface p-1 shadow-lg">
      <Button
        isIconOnly
        aria-label={tr("console.studio.timeline.prev")}
        size="sm"
        variant="ghost"
        onPress={() => selectStep(Math.max(0, active - 1))}
      >
        <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
      <Button
        isIconOnly
        aria-label={tr(playing ? "console.studio.timeline.pause" : "console.studio.timeline.play")}
        size="sm"
        variant="ghost"
        onPress={togglePlay}
      >
        {playing ? (
          <PauseFill aria-hidden className="size-4" />
        ) : (
          <PlayFill aria-hidden className="size-4" />
        )}
      </Button>
      <Button
        isIconOnly
        aria-label={tr("console.studio.timeline.next")}
        size="sm"
        variant="ghost"
        onPress={() => selectStep(Math.min(content.frames.length, active + 1))}
      >
        <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
      </Button>
    </div>
  );

  return (
    <DndContext
      collisionDetection={pointerWithin}
      sensors={sensors}
      onDragCancel={() => setDragging(null)}
      onDragEnd={onDragEnd}
      onDragStart={onDragStart}
    >
      <CoachStudioShell
        comments={<ActivityPanel id={board.id} type="board" />}
        headerActions={headerActions}
        mode={mode}
        panel={panel}
        panelLabel={tr("console.studio.board.panels")}
        presentationBar={presentationBar}
        statusBar={{
          zoomPercent,
          selectionCount: selection.length,
          collaborators: liveOn ? live.peers : [],
        }}
        status={
          <Chip color={dirty && !readOnly ? "warning" : "default"} size="sm" variant="soft">
            <Chip.Label aria-live="polite">{savedLabel}</Chip.Label>
          </Chip>
        }
        title={headerTitle}
        toolbar={
          <BoardToolbar
            canRedo={canRedo(history)}
            canUndo={canUndo(history)}
            equipment={config.equipment}
            equipmentValue={equipTool ?? ""}
            groups={toolGroups}
            readOnly={readOnly}
            showKeys={showKeys}
            tool={tool}
            onEquipmentChange={(v) => setTool(v ? (`equip:${v}` as Tool) : "select")}
            onFit={() => canvas.current?.fit()}
            onRedo={() => setHistory(redo)}
            onToggleKeys={() => setShowKeys((v) => !v)}
            onTool={setTool}
            onUndo={() => setHistory(undo)}
            onZoom={(f) => canvas.current?.zoom(f)}
          />
        }
        onModeChange={setMode}
      >
        <div className="flex min-h-full flex-col gap-3 p-3">
          <title>{tr("console.studio.board.documentTitle", { title })}</title>
          {collabNotices}
          {conflictDialog}
          {aiOpen && !readOnly ? (
            <StudioAiBar
              content={content}
              onApply={(ops) =>
                exec({ type: "replace", content: applyAiOps(content, ops).content })
              }
              onClose={() => setAiOpen(false)}
              onPreview={setAiPreview}
            />
          ) : null}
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
          <div
            className={clsx(
              "grid min-h-0 grid-cols-[minmax(0,1fr)] gap-3",
              mode === "normal" && "xl:grid-cols-[15rem_minmax(0,1fr)]",
            )}
          >
            {mode === "normal" ? (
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
            ) : null}
            <div className="order-1 aspect-[4/3] w-full min-w-0 xl:order-2 xl:aspect-auto xl:h-[max(420px,calc(100dvh-19rem))]">
              <BoardDrop>
                <BoardCanvas
                  ref={canvas}
                  anchors={anchors}
                  content={view}
                  grid={grid}
                  keyframe={shownKeyframe}
                  panHeld={panHeld}
                  patches={patches}
                  playing={preview}
                  positions={positions}
                  readOnly={readOnly || preview || !!aiPreview || mode === "presentation"}
                  selection={selection}
                  squad={squad}
                  tool={mode === "presentation" ? "select" : tool}
                  onArrow={onArrow}
                  onStroke={onStroke}
                  onLine={onLine}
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
                  onZoom={setZoomPercent}
                  onZone={onZone}
                  remote={liveOn ? live.peers : undefined}
                  onPointer={
                    liveOn
                      ? (p) => {
                          pointerRef.current = p;
                          lastPointerRef.current = p;
                          live.setAwareness(p, selection);
                        }
                      : (p) => {
                          lastPointerRef.current = p;
                        }
                  }
                  onContextMenu={(target, client) => {
                    if (readOnly || preview) return;
                    // Select the target first when it's an element not already in selection
                    if ("id" in target && !selection.includes(target.id)) {
                      setSelection([target.id]);
                    }
                    setMenu({ target, x: client.x, y: client.y });
                  }}
                />
              </BoardDrop>
            </div>
          </div>
          {mode !== "presentation" ? (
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
          ) : null}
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
      </CoachStudioShell>
      {createPortal(
        <DragOverlay dropAnimation={null}>
          {dragging ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 text-sm font-semibold text-accent-foreground shadow-lg">
              {dragging.number !== null ? `#${dragging.number}` : null} {dragging.name}
            </span>
          ) : null}
        </DragOverlay>,
        document.body,
      )}
      {menu ? (
        <StudioContextMenu
          items={menuItems(menu.target, content, {
            readOnly: readOnly || preview,
            canPaste: clipboard.current.length > 0,
            squadAvailable: players.length > 0,
          })}
          label={tr("console.studio.menu.label")}
          x={menu.x}
          y={menu.y}
          onAction={(id) => runMenuAction(id, menu.target)}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </DndContext>
  );
}

/** "Save as formation" (row 2.67): the board's own players become an academy formation. */
function SaveAsFormation({
  content,
  custom,
  sportKey,
  onSaved,
}: {
  content: BoardContent;
  custom: readonly Formation[];
  sportKey: string;
  onSaved: (f: Formation) => void;
}) {
  const tr = useT();
  const [name, setName] = useState("");
  const save = useSaveStudioFormation();
  const draft = formationDraftFromBoard(content, { sportKey, name, custom });
  if (!draft) return null;
  const problem = name.trim() ? checkFormationDraft(draft) : null;
  const side = sidePlayers(draft.format);
  return (
    <section className="space-y-2" aria-label={tr("console.studio.board.saveFormation")}>
      <TextInput
        label={tr("console.studio.board.saveFormationName")}
        maxLength={40}
        value={name}
        onChange={setName}
      />
      {problem ? (
        <p className="type-small text-muted" role="status">
          {side !== null && draft.slots.length !== side
            ? tr("console.studio.board.saveFormationNeeds", { count: side })
            : tr("console.studio.board.saveFormationInvalid")}
        </p>
      ) : null}
      <Button
        isDisabled={!name.trim() || !!problem || save.isPending}
        size="sm"
        variant="secondary"
        onPress={() =>
          save.mutate(draft, {
            onSuccess: (f) => {
              setName("");
              notify.success(tr("console.studio.board.formationSaved", { name: f.name }));
              onSaved(f);
            },
            onError: (e) => toastError(tr("console.studio.board.saveFormationFailed"), e),
          })
        }
      >
        {tr("console.studio.board.saveFormation")}
      </Button>
    </section>
  );
}
