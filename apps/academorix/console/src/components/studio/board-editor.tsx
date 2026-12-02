import type { StudioBoardView, StudioPlayer, StudioProp } from "@academorix/api";
import {
  useAgentPresence,
  useFlag,
  useLiveBoardsEnabled,
  usePresenceRoom,
  useRecordActivity,
  useRecordStudioBoardBatches,
  useArchiveStudioItem,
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
  commitBatch,
  createStudioDocument,
  curveArrow,
  draftBlockInto,
  DEFAULT_LAYER_FOR,
  drainCommitted,
  dropAthlete,
  dropCommitted,
  extendBatch,
  findElement,
  checkFormationDraft,
  formation as findFormation,
  formationDraftFromBoard,
  formationTokenIds,
  formationsFor,
  keepAiDraft,
  markSynced,
  nextElementId,
  nextMarkerLabel,
  patchesAt,
  placeFormation,
  positionsAt,
  PROP_EQUIPMENT_KIND,
  receiveRemote,
  redoBatch,
  removeFromBoard,
  replaceAthlete,
  resolveConflict as resolveRemoteDelete,
  resolveKeyframes,
  resolvePatches,
  reverseArrow,
  sealBatch,
  sidePlayers,
  sendToBack,
  sport,
  staffOnlyNoteCount,
  summarizeBatches,
  surface as surfaceOf,
  toggleLayerLock,
  totalDuration,
  undoBatch,
  ungroupFormation,
  type ArrowType,
  type BatchMeta,
  type BatchName,
  type BoardCommand,
  type BoardContent,
  type BoardElement,
  type EquipmentKind,
  type Formation,
  type Id,
  type Point,
  type StudioConflict,
  type StudioDocument,
  type StudioDraft,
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
  CloudSlash,
  FloppyDisk,
  PauseFill,
  PlayFill,
} from "@gravity-ui/icons";
import { Button, Card, Chip, Dropdown, Separator } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from "react-router";

import { Mark } from "@/components/platform/mark";
import { ConfirmDialog } from "@/components/dashboard/crud";
import { useDiscardSpec } from "@/components/dashboard/drawer";
import { singleKeyShortcutsOn } from "@/components/platform/command-center/shortcuts";
import { Notice } from "@/components/platform/notice";
import { useLatest } from "@/hooks/use-latest";
import { notify } from "@/components/platform/notify";
import { ConflictDialog } from "@/components/dashboard/presence/conflict-dialog";
import { PresenceLiveRegion } from "@/components/dashboard/presence/live-region";
import { PresenceAvatars } from "@/components/dashboard/presence/presence-avatars";
import {
  NewerVersionNotice,
  SoftLockBanner,
  editingOthers,
} from "@/components/dashboard/presence/softlock-banner";
import { formatTime } from "@/components/dashboard/format";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { BoardCanvas, type CanvasHandle, type Tool } from "./board-canvas";
import { BoardComments } from "./board-comments";
import {
  anchorFor,
  batchNameFor,
  boardPins,
  openThreadCount,
  elementCaption,
  gestureName,
  newBatchId,
} from "./board-operations";
import { menuItems, type MenuTarget } from "./context-menu-model";
import { StudioContextMenu } from "./studio-context-menu";
import { downloadPng, downloadSvg, printPdf } from "./export";
import { FormationPicker } from "./formation-picker";
import { RemoteDeleteDialog } from "./remote-delete-dialog";
import { SurfaceSvg } from "./surface-svg";
import { ElementInspector, LayersPanel } from "./inspector";
import { tokenRadius } from "./palette";
import { PropsPanel } from "./props-panel";
import { BallStarterPanel, MomentFinder, ZoneInstructionsPanel } from "./zone-panel";
import { RosterPanel, type PlayerDragData } from "./roster-panel";
import { SequenceBuilder, SwimSetBuilder } from "./set-builders";
import { SaveStateChip, SelectInput, TextInput, toastError, type SaveState } from "./studio-kit";
import { Timeline } from "./timeline";
import { useLiveBoard } from "./live/use-live-board";
import { CoachStudioShell, useStudioMode } from "./studio-shell";
import { BoardToolbar, buildToolGroups } from "./board-toolbar";
import { useStudioCommands } from "./use-studio-commands";
import { ShareMenu } from "./share-menu";
import type { AnimationSource } from "./video-export";
import { StudioAiBar } from "./studio-ai";
import { clearStudioHandOff, peekStudioHandOff, studioPrefill } from "./studio-handoff";
import { AiAction } from "@/components/platform/ai-action";
import { AiStatus } from "@/components/platform/ai-status";

import { AiAvatars } from "./v2/ai-presence";
import { followState, sameView } from "./v2/follow-model";
import { PeopleOnBoard } from "./v2/people-on-board";
import { AiDraftBar } from "./v2/ai-draft-bar";
import { BoardOverlay } from "./v2/board-overlay";
import { ContextBar } from "./v2/context-bar";
import { SessionStrip } from "./v2/session-strip";
import { StudioAiPanel } from "./v2/studio-ai-panel";
import { StudioShellV2 } from "./v2/studio-shell-v2";
import { StudioEditorClose, useStudioEditorSheet, useStudioPortal } from "./studio-page";
import { StepStrip } from "./v2/step-strip";
import { aiCursorAt, V2_MODE_LINKS, type V2PanelTab } from "./v2/studio-v2-model";
import { ToolRail } from "./v2/tool-rail";
import {
  decodeRailDrag,
  placeAtFocus,
  RAIL_DRAG_TYPE,
  railGroups,
  type RailTool,
} from "./v2/tool-rail-model";
import { useAiDrafts, type DraftBlock } from "./v2/use-ai-drafts";

/** The animated export (MP4 / WebM / GIF) loads when the Export menu opens. */
const loadVideoExport = () => import("./video-export");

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
        "relative h-full rounded-surface transition-shadow",
        isOver && "ring-4 ring-accent/60",
      )}
    >
      {children}
    </div>
  );
}

type RightTab = "props" | "formation" | "layers" | "studioProps" | "set" | "board";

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
  // The operation layer (row 12.11): every edit is a named batch — one undo step, one audit
  // event (ids and counts only) reported with the next save, or flushed while live.
  const [doc, setDoc] = useState<StudioDocument>(() => createStudioDocument(board.content));
  const history = doc.history;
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
  // Item 13: the assistant's "Try in Coach Studio" hands its instruction over in memory (labelled
  // "from the assistant"); a link's `?ai=` fills the box only while ai.studio.agent is on and is
  // never labelled (studio-handoff.ts). The coach sends it, previews and applies (nothing automatic).
  const [searchParams] = useSearchParams();
  const studioAgentOn = useFlag("ai.studio.agent");
  const [prefill] = useState(() =>
    studioPrefill({
      handedOff: peekStudioHandOff(board.id),
      linked: searchParams.get("ai"),
      agentOn: studioAgentOn,
    }),
  );
  useEffect(() => clearStudioHandOff(), []);
  const aiSuggestion = prefill.instruction;
  const [aiOpen, setAiOpen] = useState(() => !!aiSuggestion && !readOnly);
  const [aiPreview, setAiPreview] = useState<BoardContent | null>(null);
  // Coach Studio v2 (plan §13) and Academorix AI on Live Boards (ADR 0039), each behind its own
  // flag; with `studio.layout.v2` off the old shell renders exactly as before.
  const v2 = useFlag("studio.layout.v2");
  // Opened as the focus modal over Coach Studio (StudioMap: the editor's Close replaces Back).
  const inSheet = useStudioEditorSheet() !== null;
  const portalTo = useStudioPortal();
  const liveAiOn = useFlag("ai.studio.liveParticipant");
  const sessionDraftOn = useFlag("ai.studio.sessionDraft");
  const ai = useAiDrafts();
  const [panelTabV2, setPanelTabV2] = useState<V2PanelTab>(() =>
    aiSuggestion && !readOnly ? "ai" : "inspector",
  );

  const content = history.present;
  const view = aiPreview ?? content;
  const session = useConsoleSession();
  const actorRef = useRef({ userId: "", name: "" });
  const me = session.me?.user;
  actorRef.current = {
    userId: me?.id ?? "",
    name: me ? `${me.firstName} ${me.lastName}`.trim() : "",
  };
  /** A batch's meta (who, when); built outside state updaters so a re-run stays identical. */
  const meta = useCallback(
    (id: string = newBatchId(), source: "user" | "ai" = "user"): BatchMeta => ({
      id,
      actor: actorRef.current,
      source,
      reason: null,
      at: new Date().toISOString(),
    }),
    [],
  );
  /** The gesture a coalescing edit (drag, text edit, nudge) adds to until it is sealed. */
  const gesture = useRef<{ key: string; id: string } | null>(null);
  const gestureId = (key: string) => {
    if (gesture.current?.key !== key) gesture.current = { key, id: newBatchId() };
    return gesture.current.id;
  };
  const sealGesture = useCallback(() => {
    gesture.current = null;
    setDoc(sealBatch);
  }, []);

  // --- collaboration (spec 047) -------------------------------------------------------------
  // Live Boards on: co-editing over Yjs, cursors, content persisted by the server. Off (or the
  // live stream unavailable): single editor + presence soft-lock + the version guard on save.
  // A remote update replaces `present`; an element this Coach was editing that someone else
  // deleted becomes a conflict (restore it or accept the deletion).
  const remoteConflicts = useRef<StudioConflict[]>([]);
  const [conflicts, setConflicts] = useState<StudioConflict[]>([]);
  const replacePresent = useCallback(
    (next: BoardContent) =>
      setDoc((d) => {
        if (d.history.present === next) return d;
        const r = receiveRemote(d, next);
        // Same input, same answer: safe if React runs this updater twice.
        remoteConflicts.current = r.conflicts;
        return markSynced(r.doc);
      }),
    [],
  );
  useEffect(() => {
    const found = remoteConflicts.current;
    if (!found.length) return;
    remoteConflicts.current = [];
    setConflicts((cur) => [
      ...cur,
      ...found.filter((f) => !cur.some((c) => c.elementId === f.elementId)),
    ]);
  }, [doc]);
  const live = useLiveBoard({
    boardId: board.id,
    enabled: useLiveBoardsEnabled(),
    present: content,
    replacePresent,
    // ADR 0039: a remote change to an element an AI draft touches marks that draft.
    onRemoteChange: v2 ? ai.onRemoteChange : undefined,
  });
  const liveOn = live.active && live.state?.status !== "unavailable";
  // ACA-2650: the Live Board's sync code failed to load. The board says "Not synced" (word +
  // icon) and offers a retry; the edits stay in this editor and go out once the retry loads.
  const notSynced = liveOn && live.sync === "notSynced";
  const dirty = (!liveOn && history.revision !== savedRev) || metaDirty;
  // Leaving asks first while there are unsaved edits, or edits a not-synced board never sent.
  const keepEdits = dirty || (notSynced && !readOnly && history.revision !== savedRev);
  // Offline on a live board (CoachStudioLive): when the connection dropped and how many changes
  // were made since; they stay in this window and go out when it is back.
  // Only a dropped connection counts: "connecting" (the first join) is not offline.
  const offlineNow = liveOn && live.state?.status === "reconnecting";
  const [offline, setOffline] = useState<{ at: Date; revision: number } | null>(null);
  const revisionNow = history.revision;
  useEffect(() => {
    // The drop is the socket's event: recorded once (the first change after it keeps the start).
    const id = setTimeout(
      () =>
        setOffline((o) => (offlineNow ? (o ?? { at: new Date(), revision: revisionNow }) : null)),
      0,
    );
    return () => clearTimeout(id);
  }, [offlineNow, revisionNow]);
  const offlineChanges = offline ? Math.max(0, history.revision - offline.revision) : 0;
  const room = roomId("board", board.id);
  const presence = usePresenceRoom(room, { editing: !readOnly && dirty });

  // Follow (CoachStudioLive): share our step and view; following someone keeps theirs here.
  const [following, setFollowing] = useState<string | null>(null);
  const [followedName, setFollowedName] = useState<string | null>(null);
  const [viewport, setViewport] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null,
  );
  const sharedView = useRef<{
    step: number;
    viewport: { x: number; y: number; w: number; h: number };
  } | null>(null);
  const setLiveView = live.setView;
  useEffect(() => {
    if (!liveOn || !viewport) return;
    const next = { step: active, viewport };
    if (sameView(sharedView.current, next)) return;
    sharedView.current = next;
    setLiveView(next);
  }, [liveOn, active, viewport, setLiveView]);
  const follow = followState(
    following,
    liveOn ? live.peers : [],
    content.frames.length,
    followedName,
  );
  const followStep = follow.kind === "following" ? follow.step : null;
  const followRect = follow.kind === "following" ? follow.viewport : null;
  const followRectRef = useLatest(followRect);
  const followKey = followRect
    ? `${followRect.x}:${followRect.y}:${followRect.w}:${followRect.h}`
    : "";
  useEffect(() => {
    if (followStep === null) return;
    // The leader's step and view, applied after their awareness frame landed (not in render).
    const id = setTimeout(() => {
      setActive(followStep);
      const rect = followRectRef.current;
      if (rect) canvas.current?.showRect(rect);
    }, 0);
    return () => clearTimeout(id);
  }, [followStep, followKey, followRectRef]);
  const startFollowing = (key: string | null) => {
    setFollowing(key);
    const name = key ? (live.peers.find((p) => p.key === key)?.name ?? null) : null;
    setFollowedName(name);
    setAnnouncement(
      name ? tr("console.studio.follow.started", { name }) : tr("console.studio.follow.stopped"),
    );
  };
  // "Academorix AI for <name>" in the Room while it works or has drafts open (ADR 0039).
  useAgentPresence(v2 && liveAiOn && !readOnly ? room : null, ai.agentState);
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
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per status change, not per participant count (analyticsBase changes with it)
  }, [joinedStatus]);
  const softLocked = !liveOn && editingOthers(presence).length > 0;
  useEffect(() => {
    if (softLocked) trackEvent("presence_softlock_shown", { ...analyticsBase, outcome: "shown" });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once each time the soft lock appears, not per participant count
  }, [softLocked]);
  const pointerRef = useRef<Point | null>(null);
  useEffect(() => {
    if (liveOn) live.setAwareness(pointerRef.current, selection);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the selection and going live are the triggers; `live` is a new object each render
  }, [selection, liveOn]);
  const s = content.surfaceId ? surfaceOf(content.surfaceId) : null;
  // The AI's cursor and the ids it drafts on, for the other editors (ADR 0039): ids and metres
  // only, never a draft's content, never persisted.
  const aiOnBoard = v2 && liveAiOn && !readOnly;
  const aiField = s?.field ?? { x: 0, y: 0, w: 1, h: 1 };
  const aiCursor = useMemo(() => {
    if (!aiOnBoard || (!ai.drafting.length && !ai.working)) return null;
    const at = new Map<string, Point>(
      [...content.tokens, ...content.equipment, ...content.notes].map((e) => [e.id, e]),
    );
    return (
      aiCursorAt(ai.drafting, at, aiField) ?? {
        x: aiField.x + aiField.w / 2,
        y: aiField.y + aiField.h / 2,
      }
    );
    // positions only matter for the drafted ids
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiOnBoard, ai.drafting.join(","), ai.working, content, s?.id]);
  useEffect(() => {
    if (!liveOn || !aiOnBoard) return;
    live.setAiAwareness(aiCursor ? { cursor: aiCursor, drafting: ai.drafting } : null);
    // live is a fresh object each render; the inputs are the cursor and the ids
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveOn, aiOnBoard, aiCursor?.x, aiCursor?.y, ai.drafting.join(",")]);
  // Studio props (row 12.25) run on the local fake provider only: the tab is behind a capability.
  const studioPropsOn = useFlag("studio.props");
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
  const archiveItem = useArchiveStudioItem();
  const navigate = useNavigate();
  const [archiving, setArchiving] = useState(false);
  const recordBatches = useRecordStudioBoardBatches();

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

  // --- board comments (X.76) ----------------------------------------------------------------
  const activity = useRecordActivity("board", board.id);
  const pins = useMemo(
    () => boardPins(activity.data?.pages ?? [], content, positions),
    [activity.data, content, positions],
  );
  const [panelTab, setPanelTab] = useState<"props" | "comments">("props");
  const [focusComment, setFocusComment] = useState<string | null>(null);
  /** A point picked with "Comment here"; dropped as soon as an element is selected. */
  const [pointAnchor, setPointAnchor] = useState<Point | null>(null);
  useEffect(() => {
    if (selection.length) setPointAnchor(null);
  }, [selection]);
  const captions = {
    player: tr("console.studio.board.player"),
    arrow: tr("console.studio.comments.kind.arrow"),
    zone: tr("console.studio.comments.kind.zone"),
    equipment: tr("console.studio.comments.kind.equipment"),
    note: tr("console.studio.comments.kind.note"),
  };
  const commentAnchor = useMemo(() => {
    const a = anchorFor(content, positions, selection, pointAnchor);
    if (!a) return null;
    const el = a.elementId ? findElement(content, a.elementId) : null;
    return {
      value: a,
      caption: el ? elementCaption(el, captions) : tr("console.studio.comments.thisPoint"),
    };
    // captions are catalogue strings (stable per locale)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, positions, selection, pointAnchor, tr]);
  const showPin = (commentId: string) => {
    setPanelTab("comments");
    setPanelTabV2("comments");
    setFocusComment(commentId);
    const c = (activity.data?.pages ?? [])
      .flatMap((p) => [...p.pinned, ...p.comments])
      .find((x) => x.id === commentId);
    const el = c?.anchor?.elementId ? findElement(content, c.anchor.elementId) : null;
    if (el) setSelection([el.id]);
  };

  // --- commands ----------------------------------------------------------------------------
  /**
   * Runs one command as a batch: its own batch (one undo step), or — with a coalesce key — part
   * of the current gesture's batch. `name` is the audit label; by default it follows the command.
   */
  const exec = useCallback(
    (cmd: BoardCommand, coalesceKey?: string, name?: BatchName) => {
      if (readOnly) return;
      if (coalesceKey) {
        const m = meta(gestureId(coalesceKey));
        const label = name ?? gestureName(coalesceKey, cmd);
        setDoc((d) => extendBatch(d, { ...m, name: label, ops: [cmd] }));
        return;
      }
      gesture.current = null;
      const m = meta();
      const label = name ?? batchNameFor(cmd);
      setDoc((d) => commitBatch(d, { ...m, name: label, ops: [cmd] }));
    },
    // gestureId only touches a ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [readOnly, meta],
  );
  const execAs = (name: BatchName) => (cmd: BoardCommand, coalesceKey?: string) =>
    exec(cmd, coalesceKey, name);
  const undoStep = () => {
    gesture.current = null;
    const m = meta();
    setDoc((d) => undoBatch(d, m));
  };
  const redoStep = () => {
    gesture.current = null;
    const m = meta();
    setDoc((d) => redoBatch(d, m));
  };

  const onTranslate = useCallback(
    (ids: readonly string[], dx: number, dy: number, phase: "move" | "end") => {
      if (readOnly) return;
      if (phase === "end") {
        sealGesture();
        return;
      }
      const m = meta(gestureId("drag"));
      setDoc((d) => {
        const c = d.history.present;
        const movable = new Set([...c.tokens, ...c.equipment].map((e) => e.id));
        const ops: BoardCommand[] = [];
        if (active > 0 && c.frames[active - 1]) {
          // Editing a step: movable elements record where they go in this keyframe.
          const k = resolveKeyframes(c)[active]!;
          const moved = ids.filter((id) => movable.has(id));
          const rest = ids.filter((id) => !movable.has(id));
          if (moved.length)
            ops.push({
              type: "frame_positions",
              frameId: c.frames[active - 1]!.id,
              positions: Object.fromEntries(
                moved.map((id) => [id, { x: k.get(id)!.x + dx, y: k.get(id)!.y + dy }]),
              ),
            });
          if (rest.length) ops.push({ type: "translate", ids: rest, dx, dy });
        } else ops.push({ type: "translate", ids, dx, dy });
        return extendBatch(d, { ...m, name: "move", ops });
      });
    },
    // gestureId only touches a ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, readOnly, meta, sealGesture],
  );

  const addElements = (els: BoardElement[], name: BatchName = "add") => {
    exec({ type: "add", elements: els }, undefined, name);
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

  /**
   * A Studio prop (row 12.25) goes on the middle of the surface as equipment that shows the
   * prop's picture; where the picture can't be shown it is drawn as its equipment glyph.
   */
  const placeProp = (prop: StudioProp) => {
    if (!s) return;
    const id = nextElementId(content, live.idPrefix("e"));
    addElements([
      {
        el: "equipment",
        id,
        layerId: DEFAULT_LAYER_FOR.equipment,
        kind: PROP_EQUIPMENT_KIND[prop.kind],
        x: s.field.x + s.field.w / 2,
        y: s.field.y + s.field.h / 2,
        rotation: 0,
        prop: { id: prop.id, name: prop.name, imageFileId: prop.imageFileId },
      },
    ]);
    setAnnouncement(tr("console.studio.props.placed", { name: prop.name }));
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
    if (copies.length) addElements(copies, "duplicate");
  };

  const paste = (at?: Point) => {
    if (readOnly || !clipboard.current.length) return;
    const vb = s ? s.viewBox : { x: 0, y: 0, w: 105, h: 68 };
    const pasteAt = at ?? lastPointerRef.current ?? { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 };
    const copies = cloneElements(clipboard.current, { at: pasteAt });
    if (copies.length) {
      addElements(copies, "paste");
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
          exec(
            { type: "replace", content: removeFromBoard(content, target.id, "unassign") },
            undefined,
            "squad.remove",
          );
        }
        break;
      case "duplicate":
        if ("id" in target) {
          duplicate([target.id]);
        }
        break;
      case "bring-front":
        if ("id" in target) {
          exec(
            { type: "replace", content: bringToFront(content, [target.id]) },
            undefined,
            "arrange",
          );
        }
        break;
      case "send-back":
        if ("id" in target) {
          exec(
            { type: "replace", content: sendToBack(content, [target.id]) },
            undefined,
            "arrange",
          );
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
          exec(
            { type: "replace", content: toggleLayerLock(content, element.layerId) },
            undefined,
            "layer",
          );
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
      case "comment-here":
        if (target.kind === "canvas") {
          setSelection([]);
          setPointAnchor(target.at);
          setPanelTab("comments");
        }
        break;
    }
  };

  const applyShape = (f: Formation, side: "home" | "away") => {
    exec(
      {
        type: "replace",
        content: applyFormation(content, f.id, side, [f, ...academyFormations]),
      },
      undefined,
      side === "home" ? "formation.apply" : "formation.mirror",
    );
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
    // The batches committed since the last save ride along: one audit event each.
    const { batches } = drainCommitted(doc);
    const reported = new Set(batches.map((b) => b.id));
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
        batches: summarizeBatches(batches),
      },
      {
        onSuccess: (b) => {
          setDoc((d) => dropCommitted(d, reported));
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

  // Live Boards: no save carries the batches (the server persists the document as it merges),
  // so committed batches are reported a few seconds after the last edit — and on leaving.
  const docRef = useRef(doc);
  docRef.current = doc;
  const flushBatches = useCallback(() => {
    if (recordBatches.isPending) return;
    const { batches } = drainCommitted(docRef.current);
    if (!batches.length) return;
    const reported = new Set(batches.map((b) => b.id));
    recordBatches.mutate(
      { id: board.id, batches: summarizeBatches(batches) },
      { onSuccess: () => setDoc((d) => dropCommitted(d, reported)) },
    );
  }, [recordBatches, board.id]);
  const flushRef = useRef(flushBatches);
  flushRef.current = flushBatches;
  const liveEditing = liveOn && !readOnly;
  const pendingBatches = doc.committed.length - (doc.open ? 1 : 0);
  useEffect(() => {
    if (!liveEditing || pendingBatches <= 0) return;
    const t = setTimeout(() => flushRef.current(), 4000);
    return () => clearTimeout(t);
  }, [liveEditing, pendingBatches, doc.committed]);
  const liveEditingRef = useRef(liveEditing);
  liveEditingRef.current = liveEditing;
  useEffect(
    () => () => {
      if (liveEditingRef.current) flushRef.current();
    },
    [],
  );

  const conflict0 = conflicts[0] ?? null;
  const settleRemoteDelete = (choice: "restore" | "accept") => {
    if (!conflict0) return;
    const m = { ...meta(), name: "restore" as const };
    setDoc((d) =>
      resolveRemoteDelete(
        d,
        conflict0,
        choice === "restore" && !readOnly ? "restore" : "accept",
        m,
      ),
    );
    setConflicts((cur) => cur.slice(1));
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
    if (!keepEdits) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [keepEdits]);

  // In-app navigation (back link, StudioNav, sidebar, browser Back) away from unsaved edits
  // asks "Discard unsaved changes?" first — beforeunload only covers reload / tab close.
  const leaving = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      keepEdits && currentLocation.pathname !== nextLocation.pathname,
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

  // Animated export (MP4 / WebM / GIF): the saved steps played back, names shown, no selection.
  const [exporting, setExporting] = useState(false);
  const exportAnimation = async (kind: "video" | "gif") => {
    const src: AnimationSource = {
      durationMs: total,
      title,
      svgAt: (ms) => {
        const at = positionsAt(content, ms, undefined, keys);
        return staticSvgMarkup(
          <SurfaceSvg
            content={content}
            positions={at.positions}
            patches={patchesAt(content, ms, undefined, patchKeys)}
            keyframe={at.keyframe + (at.progress > 0 ? 1 : 0)}
            showNames
            label={title}
          />,
        );
      },
    };
    setExporting(true);
    try {
      const { exportGif, exportVideo } = await loadVideoExport();
      if (kind === "gif") await exportGif(src);
      else if (!(await exportVideo(src)))
        notify.warning(tr("console.studio.board.exportVideoUnsupported"));
    } catch {
      notify.danger(tr("console.studio.board.exportFailed"));
    } finally {
      setExporting(false);
    }
  };
  const onExport = (key: string) => {
    if (key === "video" || key === "gif") void exportAnimation(key);
    else exportImage(key as "png" | "pdf" | "svg");
  };

  // --- Academorix AI drafts (ADR 0039 §5) ---------------------------------------------------
  // Keep: each draft replayed on the board as it is now and committed through acceptProposal
  // (`keepAiDraft`): one batch, source `ai`, the human actor, one undo step, the normal
  // versioned save / live sync; the batch audit carries ids and counts only.
  const keepDrafts = (drafts: readonly StudioDraft[]): string[] => {
    if (readOnly) return [];
    gesture.current = null;
    let next = doc;
    const kept: string[] = [];
    for (const d of drafts) {
      const r = keepAiDraft(
        next,
        { id: newBatchId(), ops: d.ops },
        actorRef.current,
        new Date().toISOString(),
      );
      if (!r.ok) continue;
      next = r.doc;
      kept.push(d.id);
    }
    if (kept.length) setDoc(next);
    return kept;
  };
  /** Set / sequence boards: a drafted block goes into the builder as one `ai` batch. */
  const keepBlock = (b: DraftBlock): boolean => {
    if (readOnly) return false;
    const next = draftBlockInto(content, {
      id: nextElementId(content, live.idPrefix("ai")),
      title: b.title,
      durationMin: b.durationMin,
      notes: b.notes,
    });
    if (!next) return false;
    gesture.current = null;
    const m = meta(undefined, "ai");
    setDoc((d) =>
      commitBatch(d, { ...m, name: "ai.proposal", ops: [{ type: "replace", content: next }] }),
    );
    return true;
  };

  // --- studio shell commands (⌘K) -----------------------------------------------------------
  const toolGroups = useMemo(() => buildToolGroups(tr), [tr]);
  useStudioCommands({
    onTool: setTool,
    onUndo: undoStep,
    onRedo: redoStep,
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
        if (e.shiftKey) redoStep();
        else undoStep();
        return;
      }
      if (mod && k === "y") {
        e.preventDefault();
        redoStep();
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
          .filter((el): el is BoardElement => !!el);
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
      if (e.key === "Escape" && following) {
        // Esc stops following first (the banner says so); it never closes the editor.
        e.preventDefault();
        startFollowing(null);
        return;
      }
      if (e.key === "Escape") {
        // Something to clear keeps the key here; otherwise the focus modal closes on it.
        if (selection.length || tool !== "select") e.preventDefault();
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
      // Letter, digit and symbol tool keys are single-key shortcuts: off with the console's others
      // (WCAG 2.1.4). Space, Enter, Escape, Delete, arrows and Home / End above keep working.
      if (!singleKeyShortcutsOn()) return;
      // Coach Studio v2: F folds into Focus, ⇧P presents (plain P stays the player tool).
      if (v2 && e.shiftKey && k === "p") {
        e.preventDefault();
        setMode("presentation");
        return;
      }
      if (v2 && !e.shiftKey && k === "f") {
        e.preventDefault();
        setMode(mode === "focus" ? "normal" : "focus");
        return;
      }
      if (k === "g") {
        setGrid((g) => (g ? 0 : 0.5));
        return;
      }
      if (k === "k" && !readOnly && content.mode === "field") {
        exec(
          {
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
          },
          undefined,
          "keyframe",
        );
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
      if (e.key.startsWith("Arrow")) sealGesture();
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
    exec(
      { type: "replace", content: r.content },
      undefined,
      r.replaced ? "squad.replace" : "squad.place",
    );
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
  const savedLabel = notSynced
    ? tr("console.studio.board.notSynced")
    : readOnly
      ? liveOn && liveStatus === "live"
        ? tr("console.studio.board.readOnlyLive")
        : tr("console.studio.common.readOnly")
      : save.isPending
        ? tr("console.studio.common.saving")
        : liveOn && liveStatus === "connecting"
          ? tr("console.studio.board.connecting")
          : liveOn && liveStatus !== "live"
            ? tr("console.studio.board.reconnecting")
            : dirty
              ? tr("console.studio.common.unsaved")
              : liveOn
                ? tr("console.studio.board.liveSaved")
                : tr("console.studio.common.allSaved");
  const saveState: SaveState = notSynced
    ? "notSynced"
    : readOnly
      ? "readOnly"
      : save.isPending
        ? "saving"
        : liveOn && liveStatus === "connecting"
          ? "saving"
          : liveOn && liveStatus !== "live"
            ? "reconnecting"
            : dirty
              ? "unsaved"
              : "saved";

  const headerTitle = (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {inSheet ? (
        <StudioEditorClose />
      ) : (
        <Link
          aria-label={tr("console.studio.common.back")}
          className="rounded-control p-1 text-muted hover:bg-surface-secondary"
          to={board.drillId ? "/studio/drills" : "/studio"}
        >
          <ArrowLeft aria-hidden className="size-5 rtl:-scale-x-100" />
        </Link>
      )}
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

  // ACA-2650: a live board whose sync code failed to load says so and offers a retry.
  const syncNotice = notSynced ? (
    <Notice
      actions={
        <Button size="sm" variant="secondary" onPress={() => live.retrySync()}>
          {tr("console.studio.board.notSyncedRetry")}
        </Button>
      }
      kind="warning"
      title={tr("console.studio.board.notSyncedTitle")}
    >
      {tr("console.studio.board.notSyncedBody")}
    </Notice>
  ) : null;
  // Soft-lock + newer-version notice (single-editor mode only: live boards merge instead).
  const collabNotices = liveOn ? (
    syncNotice
  ) : (
    <>
      <SoftLockBanner noun="board" view={presence} />
      <NewerVersionNotice noun="board" version={version} view={presence} onReload={onReload} />
    </>
  );
  const conflictDialog = (
    <>
      <RemoteDeleteDialog
        caption={conflict0 ? elementCaption(conflict0.element, captions) : null}
        remaining={Math.max(0, conflicts.length - 1)}
        onAccept={() => settleRemoteDelete("accept")}
        onRestore={() => settleRemoteDelete("restore")}
      />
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
  const exportMenu =
    content.mode === "field" ? (
      <Dropdown
        onOpenChange={(open) => {
          // Fetch the animation encoder while the coach picks a format; a failure here is
          // reported by the export itself.
          if (open) void loadVideoExport().catch(() => undefined);
        }}
      >
        <Button isPending={exporting} size="sm" variant="secondary">
          {tr(exporting ? "console.studio.board.exporting" : "console.studio.board.export")}
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu
            aria-label={tr("console.studio.board.export")}
            disabledKeys={content.frames.length && !exporting ? [] : ["video", "gif"]}
            onAction={(key) => onExport(String(key))}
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
            <Dropdown.Item id="video" textValue={tr("console.studio.board.exportVideo")}>
              {tr("console.studio.board.exportVideo")}
            </Dropdown.Item>
            <Dropdown.Item id="gif" textValue={tr("console.studio.board.exportGif")}>
              {tr("console.studio.board.exportGif")}
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    ) : null;
  const shareMenu = !board.drillId ? (
    <ShareMenu
      boardId={board.id}
      readOnly={readOnly}
      shared={shared}
      teamId={teamId}
      teamName={teamId ? ((teams.data ?? []).find((t) => t.id === teamId)?.name ?? null) : null}
      title={title}
      fromVideo={board.origin === "video"}
      metaDirty={metaDirty}
      openThreads={openThreadCount(activity.data?.pages ?? [])}
      staffOnlyNotes={staffOnlyNoteCount(content)}
      onSharedChange={(v) => {
        setShared(v);
        setMetaDirty(true);
      }}
    />
  ) : null;
  const saveButton = !readOnly ? (
    <Button
      isDisabled={!dirty || save.isPending || title.trim().length < 2}
      size="sm"
      onPress={() => doSave()}
    >
      <FloppyDisk aria-hidden className="size-4" /> {tr("console.studio.common.save")}
    </Button>
  ) : null;
  const headerActions = (
    <div className="flex flex-wrap items-center gap-1.5">
      {content.mode === "field" && !readOnly ? (
        <AiAction
          action={tr("console.studio.ai.open")}
          isPressed={aiOpen}
          used={aiOpen}
          onPress={() => {
            if (aiOpen) setAiPreview(null);
            setAiOpen(!aiOpen);
          }}
        />
      ) : null}
      {exportMenu}
      {shareMenu}
      {saveButton}
    </div>
  );

  const changeSurface = (id: SurfaceId) => {
    const keep = formationOf(content.formationId)?.format === surfaceOf(id).format;
    exec(
      {
        type: "replace",
        content: {
          ...content,
          surfaceId: id,
          formationId: keep ? content.formationId : null,
          formations: boardFormations({ ...content, surfaceId: id }, academyFormations),
        },
      },
      undefined,
      "surface",
    );
  };

  const boardSettings = (
    <div className="space-y-3">
      {content.mode === "field" && s ? (
        <SelectInput<SurfaceId>
          disabled={readOnly}
          label={tr("console.studio.home.surface")}
          options={config.surfaces.map((id) => ({ id, label: surfaceOf(id).label }))}
          value={s.id}
          onChange={changeSurface}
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
        <label className="flex items-start gap-2 type-small">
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
        <label className="flex items-center gap-2 type-small">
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
  const builder =
    content.mode === "sets" ? (
      <SwimSetBuilder content={content} exec={execAs("sets")} readOnly={readOnly} squad={players} />
    ) : (
      <SequenceBuilder content={content} exec={execAs("sequence")} readOnly={readOnly} />
    );
  // Coach Studio v2: the set and sequence builders in the same shell, AI drafting into them.
  if (content.mode !== "field" && v2)
    return (
      <>
        <title>{tr("console.studio.board.documentTitle", { title })}</title>
        <StudioShellV2
          actions={saveButton}
          activeMode="board"
          avatars={liveAiOn ? <AiAvatars agents={presence.agents} /> : null}
          modeLinks={V2_MODE_LINKS}
          notices={
            <>
              {collabNotices}
              {conflictDialog}
            </>
          }
          panel={{
            inspector: boardSettings,
            ai: !sessionDraftOn ? undefined : (
              <StudioAiPanel
                ai={ai}
                content={content}
                readOnly={readOnly}
                sessionDraftOn={sessionDraftOn}
                teamId={teamId}
                onKeep={() => []}
                onKeepBlock={keepBlock}
                onPreview={() => undefined}
              />
            ),
          }}
          panelTab={panelTabV2}
          share={shareMenu}
          status={
            <Chip
              color={(dirty && !readOnly) || notSynced ? "warning" : "default"}
              size="sm"
              variant="soft"
            >
              <Chip.Label aria-live="polite">{savedLabel}</Chip.Label>
            </Chip>
          }
          title={headerTitle}
          undo={
            readOnly
              ? null
              : {
                  canUndo: canUndo(history),
                  canRedo: canRedo(history),
                  onUndo: undoStep,
                  onRedo: redoStep,
                }
          }
          onPanelTab={setPanelTabV2}
        >
          <div className="p-3" data-slot="studio-v2-builder">
            {builder}
          </div>
        </StudioShellV2>
      </>
    );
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
          <Button isDisabled={!canUndo(history)} size="sm" variant="ghost" onPress={undoStep}>
            <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />{" "}
            {tr("console.studio.board.undo")}
          </Button>
          <Button isDisabled={!canRedo(history)} size="sm" variant="ghost" onPress={redoStep}>
            <ArrowUturnCwRight aria-hidden className="size-4 rtl:-scale-x-100" />{" "}
            {tr("console.studio.board.redo")}
          </Button>
        </div>
        {builder}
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
            ["studioProps", "console.studio.board.tab.studioProps"],
            ["set", "console.studio.board.tab.set"],
            ["board", "console.studio.board.tab.board"],
          ] as const
        )
          .filter(([id]) => id !== "studioProps" || (studioPropsOn && s !== null))
          // R1-90: zones, the ball starter and "find your moment" are for a field set.
          .filter(([id]) => id !== "set" || content.mode === "field")
          .map(([id, label]) => (
            <button
              key={id}
              aria-selected={tab === id}
              className={clsx(
                "rounded-full px-2.5 py-1 type-caption font-semibold",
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
              exec(
                { type: "replace", content: replaceAthlete(content, selection[0], who) },
                undefined,
                "squad.replace",
              );
              const playerName = `${player.number !== null ? `#${player.number} ` : ""}${player.name}`;
              setAnnouncement(tr("console.studio.board.placedAnnounce", { player: playerName }));
            }}
            onRemoveFromBoard={() => {
              if (!selection[0]) return;
              exec(
                { type: "replace", content: removeFromBoard(content, selection[0], "delete") },
                undefined,
                "squad.remove",
              );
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
                            exec(
                              {
                                type: "replace",
                                content: ungroupFormation(content, side, academyFormations),
                              },
                              undefined,
                              "formation.detach",
                            );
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
          <LayersPanel content={content} exec={execAs("layer")} readOnly={readOnly} />
        ) : tab === "studioProps" && studioPropsOn && s ? (
          <PropsPanel readOnly={readOnly} onPlace={placeProp} />
        ) : tab === "set" && content.mode === "field" ? (
          <div className="space-y-3">
            <ZoneInstructionsPanel
              active={active}
              content={content}
              exec={exec}
              readOnly={readOnly}
              onActive={setActive}
            />
            <BallStarterPanel
              active={active}
              content={content}
              exec={exec}
              readOnly={readOnly}
              onActive={setActive}
            />
            <MomentFinder
              active={active}
              content={content}
              exec={exec}
              readOnly={readOnly}
              onActive={setActive}
            />
          </div>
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

  const aiCursors = aiOnBoard
    ? [
        ...live.peersAi.map((p) => ({
          key: p.key,
          label: tr("console.studio.ai.participant", { name: p.name }),
          cursor: p.cursor,
          drafting: p.drafting,
        })),
        ...(aiCursor
          ? [
              {
                key: "self",
                label: tr("console.studio.ai.participant", { name: actorRef.current.name }),
                cursor: aiCursor,
                drafting: ai.drafting,
              },
            ]
          : []),
      ]
    : undefined;
  const boardNode = (
    <BoardDrop>
      <BoardCanvas
        ref={canvas}
        aiCursors={aiCursors}
        anchors={anchors}
        surfaceStyle={v2 ? "realistic" : "flat"}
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
              return cur.includes(ids[0]!) ? cur.filter((x) => x !== ids[0]) : [...cur, ids[0]!];
            return [...new Set([...cur, ...ids])];
          })
        }
        onTranslate={onTranslate}
        pins={preview || aiPreview || mode === "presentation" ? undefined : pins}
        onPin={showPin}
        onZoom={setZoomPercent}
        onViewport={setViewport}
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
  );
  const timelineNode = (
    <Timeline
      active={active}
      content={content}
      exec={execAs("keyframe")}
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
  );

  const commentsNode = (
    <BoardComments
      anchor={commentAnchor}
      boardId={board.id}
      collaborating={presence.others.length > 0}
      focusId={focusComment}
      pins={pins}
      onShowPin={(c) => showPin(c.id)}
    />
  );
  const rosterNode = (
    <RosterPanel
      eventId={eventId}
      loading={squadQ.isLoading}
      players={players}
      readOnly={readOnly}
      teamId={teamId}
      onBoard={onBoard}
      onEventChange={setEventId}
    />
  );

  // --- Coach Studio v2 (`studio.layout.v2`) --------------------------------------------------
  const railGroupsV2 = railGroups(config.equipment);
  const toolIcons = new Map(toolGroups.flatMap((g) => g.tools.map((d) => [d.t, d.icon] as const)));
  const railIcon = (t: RailTool) =>
    toolIcons.get(t as Tool) ??
    (t === "coach" ? (
      <Mark className="size-3.5 bg-warning ring-1 ring-black/50" />
    ) : (
      <svg aria-hidden className="size-4" viewBox="0 0 16 16">
        <path d="M8 2 13 13H3Z" fill="currentColor" />
      </svg>
    ));
  const railLabel = (t: RailTool) =>
    tr(
      railGroupsV2.flatMap((g) => g.items).find((i) => i.tool === t)?.label ??
        "console.studio.board.tools",
    );
  /** Keyboard alternative to dragging: the element goes where the board's focus is. */
  const placeFromRail = (t: RailTool) => {
    if (readOnly || !s) return;
    const sel = selection[0] ? positions.get(selection[0]) : undefined;
    const at = placeAtFocus(sel ?? lastPointerRef.current, s.field, [
      ...content.tokens,
      ...content.equipment,
      ...content.notes,
    ]);
    onPlace(t as Tool, at);
    setTool("select");
    setAnnouncement(tr("console.studio.v2.rail.placed", { tool: railLabel(t) }));
  };
  const openDrafts = ai.drafts.some((d) => d.status === "ready" || d.status === "changed");
  const duplicateBoard = () =>
    save.mutate(
      {
        title: tr("console.studio.v2.copyTitle", { title }),
        sportKey: board.sportKey,
        teamId,
        content,
        sharedWithAthletes: false,
        ...(board.drillId ? { drillId: board.drillId } : {}),
      },
      {
        onSuccess: (b) => {
          notify.success(tr("console.studio.v2.duplicated"));
          void navigate(`/studio/boards/${b.id}`);
        },
        onError: (e) => toastError(tr("console.studio.v2.duplicateFailed"), e),
      },
    );
  const moreMenu = (
    <Dropdown>
      <Button size="sm" variant="ghost">
        {tr("console.studio.v2.more")}
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={tr("console.studio.v2.more")}
          disabledKeys={save.isPending ? ["duplicate"] : []}
          onAction={(key) => {
            if (key === "duplicate") duplicateBoard();
            else if (key === "focus") setMode(mode === "focus" ? "normal" : "focus");
            else if (key === "shortcuts") setShowKeys((v) => !v);
            else if (key === "archive") setArchiving(true);
          }}
        >
          <Dropdown.Section>
            {!readOnly ? (
              <Dropdown.Item id="duplicate" textValue={tr("console.studio.v2.duplicate")}>
                {tr("console.studio.v2.duplicate")}
              </Dropdown.Item>
            ) : null}
            <Dropdown.Item
              id="focus"
              textValue={tr(
                mode === "focus" ? "console.studio.v2.leaveFocus" : "console.studio.v2.focus",
              )}
            >
              <span className="flex w-full items-center justify-between gap-4">
                {tr(mode === "focus" ? "console.studio.v2.leaveFocus" : "console.studio.v2.focus")}
                <kbd className="type-caption text-muted">F</kbd>
              </span>
            </Dropdown.Item>
            <Dropdown.Item id="shortcuts" textValue={tr("console.studio.board.shortcuts")}>
              {tr("console.studio.board.shortcuts")}
            </Dropdown.Item>
          </Dropdown.Section>
          {!readOnly ? <Separator /> : null}
          {!readOnly ? (
            <Dropdown.Section>
              <Dropdown.Item
                id="archive"
                textValue={tr("console.studio.v2.archiveBoard")}
                variant="danger"
              >
                {tr("console.studio.v2.archiveBoard")}
              </Dropdown.Item>
            </Dropdown.Section>
          ) : null}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
  const presentButton = (
    <Button
      aria-keyshortcuts="Shift+P"
      size="sm"
      variant="secondary"
      onPress={() => setMode("presentation")}
    >
      {tr("console.studio.v2.present")}
    </Button>
  );
  const archiveDialog = (
    <ConfirmDialog
      isOpen={archiving}
      spec={{
        title: tr("console.studio.v2.archiveTitle", { title }),
        body: tr("console.studio.v2.archiveBody"),
        confirmLabel: tr("console.studio.v2.archiveBoard"),
      }}
      onConfirm={async () => {
        try {
          await archiveItem.mutateAsync({ kind: "board", id: board.id });
          notify.success(tr("console.studio.v2.archived"));
          void navigate("/studio");
        } catch (e) {
          notify.apiError(e);
        }
      }}
      onOpenChange={setArchiving}
    />
  );
  const saveStatusV2 =
    offline && !readOnly ? (
      <Chip color="warning" size="sm" variant="soft">
        <CloudSlash aria-hidden className="size-3.5" />
        <Chip.Label aria-live="polite">
          {tr("console.studio.v2.offlineChanges", { count: offlineChanges })}
        </Chip.Label>
      </Chip>
    ) : (
      <SaveStateChip label={savedLabel} state={saveState} />
    );
  // The Plan tab goes to the plan this drill's board belongs to; otherwise to Studio home's plans.
  const modeLinksV2 = board.plan
    ? { ...V2_MODE_LINKS, plan: `/studio/plans/${board.plan.planId}` }
    : V2_MODE_LINKS;
  const followNotice =
    follow.kind === "following" ? (
      <Notice
        actions={
          <Button
            aria-keyshortcuts="Escape"
            size="sm"
            variant="secondary"
            onPress={() => startFollowing(null)}
          >
            {tr("console.studio.follow.stopEsc")}
          </Button>
        }
        kind="info"
        title={tr("console.studio.follow.following", { name: follow.name })}
      >
        {tr("console.studio.follow.followingBody")}
      </Notice>
    ) : follow.kind === "left" ? (
      <Notice
        actions={
          <Button size="sm" variant="secondary" onPress={() => startFollowing(null)}>
            {tr("console.studio.follow.dismiss")}
          </Button>
        }
        kind="info"
        title={tr("console.studio.follow.left", { name: follow.name })}
      />
    ) : null;
  const offlineNotice =
    offline && !readOnly ? (
      <Notice kind="warning" title={tr("console.studio.v2.offlineTitle")}>
        {tr("console.studio.v2.offlineBody", {
          time: formatTime(offline.at.toISOString()),
        })}
      </Notice>
    ) : null;
  // Presentation keeps the old full-screen frame (it has no chrome to redesign).
  if (v2 && mode !== "presentation")
    return (
      <DndContext
        collisionDetection={pointerWithin}
        sensors={sensors}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
        onDragStart={onDragStart}
      >
        <title>{tr("console.studio.board.documentTitle", { title })}</title>
        <StudioShellV2
          activeMode="board"
          avatars={
            <PeopleOnBoard
              ai={liveAiOn ? <AiAvatars agents={presence.agents} /> : null}
              following={follow.kind === "following" ? following : null}
              peers={liveOn ? live.peers : []}
              onFollow={startFollowing}
            />
          }
          actions={
            <>
              {moreMenu}
              {saveButton}
            </>
          }
          focus={mode === "focus"}
          panelCounts={{ comments: openThreadCount(activity.data?.pages ?? []) }}
          present={presentButton}
          contextBar={
            s ? (
              <ContextBar
                aiStatus={
                  ai.working ? (
                    <AiStatus state="working" />
                  ) : openDrafts ? (
                    <AiStatus state="needsApproval" />
                  ) : null
                }
                formationId={content.formationId}
                formations={formationsFor(s.format, academyFormations)}
                readOnly={readOnly}
                surfaceId={s.id}
                surfaces={config.surfaces}
                onMoreShapes={() => {
                  setPanelTabV2("inspector");
                  setTab("formation");
                }}
                step={{ n: active + 1, total: content.frames.length + 1 }}
                onShape={(f) => applyShape(f, "home")}
                onSurface={changeSurface}
              />
            ) : null
          }
          exportMenu={exportMenu}
          modeLinks={modeLinksV2}
          notices={
            <>
              {followNotice}
              {offlineNotice}
              {collabNotices}
              {conflictDialog}
              {archiveDialog}
              {showKeys ? (
                <Card className="m-2 p-3">
                  <dl className="grid gap-x-6 gap-y-1 type-small sm:grid-cols-2 lg:grid-cols-3">
                    {SHORTCUTS.map(([k, v]) => (
                      <div key={k} className="flex gap-2">
                        <dt className="type-data w-28 shrink-0 font-semibold">{k}</dt>
                        <dd className="text-muted">{tr(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              ) : null}
            </>
          }
          panel={{
            inspector: panel,
            roster: rosterNode,
            ai: (
              <StudioAiPanel
                ai={ai}
                content={content}
                initialInstruction={aiSuggestion}
                readOnly={readOnly}
                sessionDraftOn={sessionDraftOn}
                teamId={teamId}
                onKeep={keepDrafts}
                onKeepBlock={keepBlock}
                onPreview={setAiPreview}
              />
            ),
            comments: commentsNode,
          }}
          panelTab={panelTabV2}
          rail={
            <ToolRail
              ai={
                !readOnly ? (
                  <AiAction
                    compact
                    action={tr("console.studio.ai.open")}
                    isPressed={panelTabV2 === "ai"}
                    used={ai.credits > 0}
                    working={ai.working}
                    onPress={() => setPanelTabV2("ai")}
                  />
                ) : null
              }
              groups={readOnly ? railGroupsV2.filter((g) => g.id === "select") : railGroupsV2}
              icons={railIcon}
              readOnly={readOnly}
              tool={tool}
              onPlaceAtFocus={placeFromRail}
              onTool={setTool}
            />
          }
          sessionStrip={
            <SessionStrip
              blocks={ai.blocks}
              timeline={
                <StepStrip
                  active={active}
                  content={content}
                  exec={execAs("keyframe")}
                  newFrameId={() => nextElementId(content, live.idPrefix("f"))}
                  plan={board.plan}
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
              }
              onPreview={setAiPreview}
            />
          }
          share={shareMenu}
          status={saveStatusV2}
          title={headerTitle}
          undo={
            readOnly
              ? null
              : {
                  canUndo: canUndo(history),
                  canRedo: canRedo(history),
                  onUndo: undoStep,
                  onRedo: redoStep,
                }
          }
          onPanelTab={(k) => {
            setPanelTabV2(k);
            if (k !== "comments") setFocusComment(null);
          }}
        >
          <div
            className="relative h-full min-h-[24rem] w-full p-2"
            data-slot="studio-v2-board"
            onDragOver={(e) => {
              if (readOnly || !e.dataTransfer.types.includes(RAIL_DRAG_TYPE)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDrop={(e) => {
              const t = decodeRailDrag(e.dataTransfer.getData(RAIL_DRAG_TYPE), railGroupsV2);
              if (!t || readOnly) return;
              e.preventDefault();
              const at = canvas.current?.clientToSurface(e.clientX, e.clientY);
              if (!at) return;
              onPlace(t as Tool, at);
              setAnnouncement(tr("console.studio.v2.rail.placed", { tool: railLabel(t) }));
            }}
          >
            {boardNode}
            <BoardOverlay
              replaying={playing}
              zoomPercent={zoomPercent}
              onFit={() => canvas.current?.fit()}
              onZoom={(f) => canvas.current?.zoom(f)}
            />
            {!readOnly ? (
              <AiDraftBar
                changed={ai.drafts.filter((d) => d.status === "changed").length}
                ready={ai.keepableIds.length}
                onDiscard={() => {
                  for (const id of ai.keepableIds) ai.discard(id);
                  setAiPreview(null);
                }}
                onKeep={() => {
                  const kept = keepDrafts(ai.drafts.filter((d) => ai.keepableIds.includes(d.id)));
                  if (kept.length) ai.markKept(kept);
                  setAiPreview(null);
                }}
                onReview={() => setPanelTabV2("ai")}
              />
            ) : null}
          </div>
          {announcement ? (
            <p className="sr-only" role="status">
              {announcement}
            </p>
          ) : null}
        </StudioShellV2>
        {createPortal(
          <DragOverlay dropAnimation={null}>
            {dragging ? (
              <span className="inline-flex items-center gap-2 rounded-control bg-accent px-3 py-1 type-small font-semibold text-accent-foreground shadow-lg">
                {dragging.number !== null ? `#${dragging.number}` : null} {dragging.name}
              </span>
            ) : null}
          </DragOverlay>,
          portalTo ?? document.body,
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

  return (
    <DndContext
      collisionDetection={pointerWithin}
      sensors={sensors}
      onDragCancel={() => setDragging(null)}
      onDragEnd={onDragEnd}
      onDragStart={onDragStart}
    >
      <CoachStudioShell
        comments={commentsNode}
        headerActions={headerActions}
        mode={mode}
        panel={panel}
        panelLabel={tr("console.studio.board.panels")}
        panelTab={panelTab}
        onPanelTabChange={(k) => {
          setPanelTab(k);
          if (k === "props") setFocusComment(null);
        }}
        presentationBar={presentationBar}
        statusBar={{
          zoomPercent,
          selectionCount: selection.length,
          collaborators: liveOn ? live.peers : [],
        }}
        status={<SaveStateChip label={savedLabel} state={saveState} />}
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
            onRedo={redoStep}
            onToggleKeys={() => setShowKeys((v) => !v)}
            onTool={setTool}
            onUndo={undoStep}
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
              {...(aiSuggestion
                ? { initialInstruction: aiSuggestion, fromAssistant: prefill.fromAssistant }
                : {})}
              onApply={(ops) => {
                // An applied proposal is one batch with source "ai" (its audit event says so).
                gesture.current = null;
                const m = meta(undefined, "ai");
                const cmd: BoardCommand = {
                  type: "replace",
                  content: applyAiOps(content, ops).content,
                };
                setDoc((d) => commitBatch(d, { ...m, name: "ai.proposal", ops: [cmd] }));
              }}
              onClose={() => setAiOpen(false)}
              onPreview={setAiPreview}
            />
          ) : null}
          {showKeys ? (
            <Card className="p-3">
              <dl className="grid gap-x-6 gap-y-1 type-small sm:grid-cols-2 lg:grid-cols-3">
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
                {rosterNode}
              </Card>
            ) : null}
            <div className="order-1 aspect-[4/3] w-full min-w-0 xl:order-2 xl:aspect-auto xl:h-[max(420px,calc(100dvh-19rem))]">
              {boardNode}
            </div>
          </div>
          {mode !== "presentation" ? timelineNode : null}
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
            <span className="inline-flex items-center gap-2 rounded-control bg-accent px-3 py-1 type-small font-semibold text-accent-foreground shadow-lg">
              {dragging.number !== null ? `#${dragging.number}` : null} {dragging.name}
            </span>
          ) : null}
        </DragOverlay>,
        portalTo ?? document.body,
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
