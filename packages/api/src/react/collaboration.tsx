import type {
  DocSessionState,
  LiveDocSession,
  PresenceState,
  RoomId,
  RoomView,
} from "@academorix/collaboration";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import type { Realtime } from "../http/realtime";

/*
 * Collaboration hooks (spec 047). Screens use these, never a socket:
 *
 *   usePresenceRoom(room, { editing })   join a record's Room while mounted; others + status
 *   useLiveDoc(boardId, enabled)         a Live Board's Yjs session (Phase 2)
 *   useLiveBoardsEnabled()               the `collaboration.liveBoards` flag
 *
 * Without a `RealtimeProvider` (fixture builds, tests) presence reads `unavailable` and live
 * documents are off — the screens fall back to single-editor mode with the version guard.
 */

interface RealtimeContextValue {
  realtime: Realtime | null;
  /**
   * INTEGRATION(042): replace with `useFlag("collaboration.liveBoards")` from
   * `@academorix/api/react` (spec 042 `FLAG_CATALOGUE`, default off in production) once 042's
   * config hooks are on main. Until then the app passes its build-time default.
   */
  liveBoards: boolean;
}

const RealtimeContext = createContext<RealtimeContextValue>({ realtime: null, liveBoards: false });

export function RealtimeProvider({
  realtime,
  liveBoards = false,
  children,
}: {
  realtime: Realtime | null;
  liveBoards?: boolean;
  children: ReactNode;
}) {
  return (
    <RealtimeContext.Provider value={{ realtime, liveBoards }}>{children}</RealtimeContext.Provider>
  );
}

/** INTEGRATION(042): becomes `useFlag("collaboration.liveBoards")`. */
export function useLiveBoardsEnabled(): boolean {
  const c = useContext(RealtimeContext);
  return c.liveBoards && !!c.realtime;
}

const OFF: RoomView = {
  status: "unavailable",
  others: [],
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
    const s = realtime.liveDoc(boardId).start();
    setSession(s);
    const off = s.subscribe(setState);
    return () => {
      off();
      s.close();
    };
  }, [realtime, boardId, enabled]);
  return { session, state };
}
