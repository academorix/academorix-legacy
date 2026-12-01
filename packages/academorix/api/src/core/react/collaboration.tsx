import {
  backoffDelay,
  type AgentState,
  type DocSessionState,
  type LiveDocSession,
  type PresenceState,
  type RoomId,
  type RoomView,
} from "@academorix/collaboration";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { Realtime } from "../http/realtime";
import { useFlag } from "./config";

/*
 * Collaboration hooks (spec 047). Screens use these, never a socket:
 *
 *   usePresenceRoom(room, { editing })   join a record's Room while mounted; others + status
 *   useLiveDoc(boardId, enabled)         a Live Board's Yjs session (Phase 2)
 *   useLiveBoardsEnabled()               the `collaboration.liveBoards` flag
 *   useAgentPresence(room, state)        this member's Academorix AI in a board Room (ADR 0039)
 *   useSiteLiveDoc(enabled)              the website's shared live draft (sites-builder §18)
 *   useSiteCoeditEnabled()               the `sites.coedit` flag (with `sites.builder`)
 *
 * Without a `RealtimeProvider` (fixture builds, tests) presence reads `unavailable` and live
 * documents are off — the screens fall back to single-editor mode with the version guard.
 */

interface RealtimeContextValue {
  realtime: Realtime | null;
}

const RealtimeContext = createContext<RealtimeContextValue>({ realtime: null });

export function RealtimeProvider({
  realtime,
  children,
}: {
  realtime: Realtime | null;
  children: ReactNode;
}) {
  return <RealtimeContext.Provider value={{ realtime }}>{children}</RealtimeContext.Provider>;
}

/** The app's realtime connection, or null (fixture builds, tests, no provider). */
export function useRealtime(): Realtime | null {
  return useContext(RealtimeContext).realtime;
}

/** The `collaboration.liveBoards` flag (spec 042 catalogue) and a realtime connection. */
export function useLiveBoardsEnabled(): boolean {
  const c = useContext(RealtimeContext);
  const on = useFlag("collaboration.liveBoards");
  return on && !!c.realtime;
}

const OFF: RoomView = {
  status: "unavailable",
  others: [],
  agents: [],
  total: 0,
  truncated: false,
  lastChange: null,
  lastEvent: null,
};

/**
 * Join `room` as `viewing` while mounted (1.1); `editing: true` flips the state (2.1). `null`
 * joins nothing. Re-renders on every Presence Event of the Room.
 */
export function usePresenceRoom(room: RoomId | null, opts: { editing?: boolean } = {}): RoomView {
  const { realtime } = useContext(RealtimeContext);
  const [view, setView] = useState<RoomView>(OFF);
  useEffect(() => {
    if (!realtime || !room) {
      setView(OFF);
      return;
    }
    return realtime.presence().join(room, setView);
  }, [realtime, room]);
  const state: PresenceState = opts.editing ? "editing" : "viewing";
  useEffect(() => {
    if (realtime && room) realtime.presence().setState(room, state);
  }, [realtime, room, state]);
  return view;
}

/**
 * Academorix AI on a Live Board (ADR 0039): show this member's AI in `room` while `state` is
 * `working` / `idle`; `off` (and unmounting) removes it. The server refuses it before the join and
 * while `ai.studio.liveParticipant` is off, so callers also gate on that flag.
 */
export function useAgentPresence(room: RoomId | null, state: AgentState): void {
  const { realtime } = useContext(RealtimeContext);
  useEffect(() => {
    if (realtime && room) realtime.presence().setAgent(room, state);
  }, [realtime, room, state]);
  useEffect(
    () => () => {
      if (realtime && room) realtime.presence().setAgent(room, "off");
    },
    [realtime, room],
  );
}

/** A Live Board session for `boardId` while mounted and `enabled`; null otherwise. */
export function useLiveDoc(
  boardId: string | null,
  enabled: boolean,
): { session: LiveDocSession | null; state: DocSessionState | null } {
  const { realtime } = useContext(RealtimeContext);
  const [session, setSession] = useState<LiveDocSession | null>(null);
  const [state, setState] = useState<DocSessionState | null>(null);
  useEffect(() => {
    if (!realtime || !boardId || !enabled) {
      setSession(null);
      setState(null);
      return;
    }
    let s: LiveDocSession | null = null;
    let off: (() => void) | null = null;
    let gone = false;
    void realtime.liveDoc(boardId).then(
      (doc) => {
        if (gone) return doc.close();
        s = doc.start();
        setSession(s);
        off = s.subscribe(setState);
      },
      // The session's lazy chunk failed to load (ACA-2931): no session, so the board stays a
      // single-editor board (it saves with the version guard) instead of an unhandled rejection.
      () => undefined,
    );
    return () => {
      gone = true;
      off?.();
      s?.close();
    };
  }, [realtime, boardId, enabled]);
  return { session, state };
}

/**
 * `sites.coedit` and `sites.builder` (plan sites-builder §18) and a realtime connection: the
 * Website editor binds to the shared live draft. Off: it keeps 3a's autosave, unchanged. The
 * server checks both flags itself (at open and every minute).
 */
export function useSiteCoeditEnabled(): boolean {
  const c = useContext(RealtimeContext);
  const builder = useFlag("sites.builder");
  const coedit = useFlag("sites.coedit");
  return builder && coedit && !!c.realtime;
}

/** The site session's state when its lazy chunk would not load: closed, with nothing synced. */
const SESSION_LOAD_FAILED: DocSessionState = {
  status: "unavailable",
  canEdit: false,
  synced: false,
  peers: [],
  error: "load_failed",
  saved: null,
  refused: null,
  lostChange: null,
};

/**
 * The academy website's shared live draft (`/website/sync`) while mounted and `enabled`.
 *
 * Online only (§18.6): when the connection drops, this session is closed at once (`state.status`
 * reads "reconnecting", the editor pauses) and a NEW session with a fresh copy is opened after
 * the usual backoff. A copy is never carried across a drop, so nothing stale is merged back. A
 * refusal (`not_found`: the permission or a flag went away) ends it for good ("unavailable").
 */
export function useSiteLiveDoc(enabled: boolean): {
  session: LiveDocSession | null;
  state: DocSessionState | null;
  /** The code of an update the server refused (and so dropped this copy); kept across the rejoin. */
  lostChange: string | null;
  /** The person was told; forget it. */
  ackLostChange: () => void;
} {
  const { realtime } = useContext(RealtimeContext);
  const [session, setSession] = useState<LiveDocSession | null>(null);
  const [state, setState] = useState<DocSessionState | null>(null);
  const [round, setRound] = useState(0);
  const [lostChange, setLost] = useState<string | null>(null);
  const failures = useRef(0);
  const ackLostChange = useCallback(() => setLost(null), []);
  useEffect(() => {
    if (!realtime || !enabled) {
      setSession(null);
      setState(null);
      return;
    }
    let s: LiveDocSession | null = null;
    let off: (() => void) | null = null;
    let gone = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    void realtime.siteDoc().then(
      (doc) => {
        if (gone) return doc.close();
        s = doc.start();
        setSession(s);
        off = s.subscribe((next) => {
          if (next.status === "live") failures.current = 0;
          // The refusal ends the connection and this copy with it: remember it for the new one.
          if (next.lostChange) setLost(next.lostChange);
          if (next.status === "reconnecting" && !retry) {
            // Drop this copy now; join again later with a fresh one.
            off?.();
            s?.close();
            s = null;
            setSession(null);
            setState({ ...next, synced: false, peers: [] });
            retry = setTimeout(() => setRound((r) => r + 1), backoffDelay(failures.current++));
            return;
          }
          setState(next);
        });
      },
      // The session's lazy chunk failed to load (ACA-2931). The browser may keep that failure
      // cached, so a retry here would fail the same way: say "unavailable" (the editor shows the
      // reload prompt) rather than staying "connecting" for ever. Nothing was edited yet.
      () => {
        if (!gone) setState(SESSION_LOAD_FAILED);
      },
    );
    return () => {
      gone = true;
      if (retry) clearTimeout(retry);
      off?.();
      s?.close();
    };
  }, [realtime, enabled, round]);
  return { session, state, lostChange, ackLostChange };
}
