import {
  BOARD_SHAPE,
  REMOTE,
  isEmptyDoc,
  readJson,
  writeJson,
  type AiAwareWire,
  type DocSessionState,
} from "@academorix/collaboration";
import { useLiveDoc } from "@academorix/api/react";
import type { BoardContent } from "@academorix/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { participantColour } from "@/components/dashboard/presence/presence-avatars";

import type { RemotePeer } from "../board-canvas";

/** Another member's AI on the board (ADR 0039): whose it is, its cursor, what it drafts on. */
export interface RemoteAi {
  key: string;
  /** The member's display name ("Academorix AI for <name>"). */
  name: string;
  cursor: { x: number; y: number } | null;
  drafting: readonly string[];
}

/*
 * Live Boards (spec 047 Phase 2) for the board editor: keeps the editor's plain `BoardContent`
 * and the board's Yjs document in step.
 *
 *   local → doc     every change of `present` is written as a diff (keyed codec), batched to
 *                   one Yjs update per 50 ms so a drag stays well under the server's rate limit
 *   doc → local     a remote update flushes pending local edits first, then re-reads the merged
 *                   document and replaces `present` (the undo stack keeps its commands, which
 *                   apply as inverses, so undo only reverts this Coach's own steps)
 *   offline         edits keep landing in the local document; the reconnect handshake sends
 *                   them (4.6) — no outbox, no Conflict Warning
 *
 * Remote cursors and selections come from the session's awareness, in the peer's colour.
 */

const BATCH_MS = 50;

export interface LiveBoard {
  /** Live mode is on and the session exists (even while reconnecting). */
  active: boolean;
  state: DocSessionState | null;
  peers: RemotePeer[];
  /** Share our pointer (board metres) and selection. */
  setAwareness(cursor: { x: number; y: number } | null, selection: readonly string[]): void;
  /** Ids unique to this client in live mode, so two concurrent adds never share a key. */
  idPrefix(prefix: string): string;
  /** Other members' AI cursors (ADR 0039; the server drops them while the flag is off). */
  peersAi: RemoteAi[];
  /** Share this member's AI cursor + drafting ids; null removes it (Stop). */
  setAiAwareness(ai: AiAwareWire | null): void;
}

export function useLiveBoard({
  boardId,
  enabled,
  present,
  replacePresent,
  onRemoteChange,
}: {
  boardId: string;
  enabled: boolean;
  present: BoardContent;
  replacePresent(next: BoardContent): void;
  /**
   * After a remote update: the merged board and who sent it (looked up from the update's `from`
   * peer key; null = someone the editor can't name). The AI draft layer marks drafts with it.
   */
  onRemoteChange?(next: BoardContent, byName: string | null): void;
}): LiveBoard {
  const onRemoteRef = useRef(onRemoteChange);
  onRemoteRef.current = onRemoteChange;
  const { session, state } = useLiveDoc(boardId, enabled);
  const lastSynced = useRef<BoardContent | null>(null);
  const presentRef = useRef(present);
  presentRef.current = present;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tag] = useState(() => Math.random().toString(36).slice(2, 6));
  const synced = !!state?.synced;
  const cursorRef = useRef<{ x: number; y: number } | null>(null);
  const selectionRef = useRef<readonly string[]>([]);
  const canEdit = !!state?.canEdit;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!session || !lastSynced.current) return;
    const next = presentRef.current;
    if (next === lastSynced.current) return;
    writeJson(session.doc, BOARD_SHAPE, lastSynced.current, next, "local");
    lastSynced.current = next;
  }, [session]);

  // doc → editor: first sync, then every remote update.
  useEffect(() => {
    if (!session || !synced) return;
    const pull = (byName?: string | null) => {
      if (isEmptyDoc(session.doc)) return;
      if (canEdit) flush();
      const next = readJson<BoardContent>(session.doc, BOARD_SHAPE);
      lastSynced.current = next;
      replacePresent(next);
      if (byName !== undefined) onRemoteRef.current?.(next, byName);
    };
    pull();
    const onUpdate = (_u: Uint8Array, origin: unknown) => {
      // `remoteFrom` is set while the relayed update is being applied (ADR 0039).
      if (origin === REMOTE) pull(session.peerName(session.remoteFrom));
    };
    session.doc.on("update", onUpdate);
    return () => session.doc.off("update", onUpdate);
    // replacePresent is a stable setter wrapper from the editor
  }, [session, synced, canEdit, flush, replacePresent]);

  // editor → doc, batched.
  useEffect(() => {
    if (!session || !synced || !canEdit || present === lastSynced.current) return;
    if (!timer.current) timer.current = setTimeout(flush, BATCH_MS);
  }, [present, session, synced, canEdit, flush]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const peers = useMemo<RemotePeer[]>(
    () =>
      (state?.peers ?? []).map((p) => ({
        key: p.key,
        name: p.name,
        colour: participantColour(p.colour),
        cursor: p.cursor,
        selection: p.selection,
      })),
    [state?.peers],
  );

  const peersAi = useMemo<RemoteAi[]>(
    () =>
      (state?.peers ?? [])
        .filter((p) => p.ai)
        .map((p) => ({
          key: p.key,
          name: p.name,
          cursor: p.ai!.cursor,
          drafting: p.ai!.drafting,
        })),
    [state?.peers],
  );

  return {
    active: !!session,
    state,
    peers,
    setAwareness: (cursor, selection) => {
      cursorRef.current = cursor;
      selectionRef.current = selection;
      session?.setAwareness(cursor, [...selection]);
    },
    idPrefix: (prefix) => (session ? `${prefix}${tag}-` : prefix),
    peersAi,
    setAiAwareness: (ai) => {
      session?.setAwareness(cursorRef.current, [...selectionRef.current], ai);
    },
  };
}
