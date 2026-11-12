import {
  BOARD_SHAPE,
  REMOTE,
  isEmptyDoc,
  readJson,
  writeJson,
  type DocSessionState,
} from "@academorix/collaboration";
import { useLiveDoc } from "@academorix/api/react";
import type { BoardContent } from "@academorix/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { participantColour } from "@/components/dashboard/presence/presence-avatars";

import type { RemotePeer } from "../board-canvas";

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
}

export function useLiveBoard({
  boardId,
  enabled,
  present,
  replacePresent,
}: {
  boardId: string;
  enabled: boolean;
  present: BoardContent;
  replacePresent(next: BoardContent): void;
}): LiveBoard {
  const { session, state } = useLiveDoc(boardId, enabled);
  const lastSynced = useRef<BoardContent | null>(null);
  // The content the editor opened with (the board as loaded). Edits made before the first sync
  // are the difference between it and `present`; they are written into the document then.
  const base = useRef(present);
  const presentRef = useRef(present);
  presentRef.current = present;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tag] = useState(() => Math.random().toString(36).slice(2, 6));
  const synced = !!state?.synced;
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
    const pull = () => {
      if (isEmptyDoc(session.doc)) return;
      // First sync: the Coach may already have edited (the editor is usable while the socket
      // connects). Write those edits as a diff from the loaded board so the merged document
      // keeps them — otherwise the document's state replaces them and each one reads as
      // "deleted while you were editing".
      if (canEdit && !lastSynced.current && presentRef.current !== base.current)
        lastSynced.current = base.current;
      if (canEdit) flush();
      const next = readJson<BoardContent>(session.doc, BOARD_SHAPE);
      lastSynced.current = next;
      replacePresent(next);
    };
    pull();
    const onUpdate = (_u: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) pull();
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

  return {
    active: !!session,
    state,
    peers,
    setAwareness: (cursor, selection) => session?.setAwareness(cursor, [...selection]),
    idPrefix: (prefix) => (session ? `${prefix}${tag}-` : prefix),
  };
}
