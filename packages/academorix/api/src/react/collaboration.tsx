import type {
  DocSessionState,
  LiveDocSession,
  PresenceState,
  RoomId,
  RoomView,
} from "@academorix/collaboration";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import type { Realtime } from "../http/realtime";
import { useFlag } from "./config";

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
    let s: LiveDocSession | null = null;
    let off: (() => void) | null = null;
    let gone = false;
    void realtime.liveDoc(boardId).then((doc) => {
      if (gone) return doc.close();
      s = doc.start();
      setSession(s);
      off = s.subscribe(setState);
    });
    return () => {
      gone = true;
      off?.();
      s?.close();
    };
  }, [realtime, boardId, enabled]);
  return { session, state };
}
