import { REMOTE, type DocSessionState } from "@academorix/collaboration";
import { useLiveBoardsEnabled, useLiveDoc } from "@academorix/api/react";
import type { BoardContent } from "@academorix/domain";
import { useCallback, useEffect, useRef, useState } from "react";

import { LiveBoardSync } from "./live-board-sync";

/*
 * Live Boards on mobile (spec 047 Phase 2): keeps the board screen's `BoardContent` and the
 * board's Yjs document in step — the same contract as the console's `useLiveBoard`, without
 * cursors (the phone editor only drags players).
 *
 *   local → doc   each change of `present` is written as a keyed diff, batched per 50 ms
 *   doc → local   a remote update flushes pending local edits, then re-reads the merged doc;
 *                 the first sync first writes the edits made since load (the editor is usable
 *                 while the socket connects), so they are kept, not replaced
 *   offline       edits land in the local document; the reconnect handshake sends them
 */

const BATCH_MS = 50;

export function useLiveBoard({
  boardId,
  canEdit,
  present,
  replacePresent,
}: {
  boardId: string;
  canEdit: boolean;
  present: BoardContent;
  replacePresent(next: BoardContent): void;
}): DocSessionState | null {
  const { session, state } = useLiveDoc(boardId, useLiveBoardsEnabled());
  // The binding (live-board-sync.ts) remembers the board as loaded: edits made before the first
  // sync are written into the document then, instead of being replaced by it.
  const [sync] = useState(() => new LiveBoardSync(present));
  const presentRef = useRef(present);
  presentRef.current = present;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const synced = !!state?.synced;
  const writable = canEdit && !!state?.canEdit;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (session) sync.flush(session.doc, presentRef.current);
  }, [session, sync]);

  // doc → screen: first sync, then every remote update.
  useEffect(() => {
    if (!session || !synced) return;
    const pull = () => {
      // The pull writes pending edits itself, so a queued batch is dropped (as before).
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const next = sync.pull(session.doc, presentRef.current, writable);
      if (next) replacePresent(next);
    };
    pull();
    const onUpdate = (_u: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) pull();
    };
    session.doc.on("update", onUpdate);
    return () => session.doc.off("update", onUpdate);
  }, [session, synced, writable, sync, replacePresent]);

  // screen → doc, batched.
  useEffect(() => {
    if (!session || !synced || !writable || sync.inSync(present)) return;
    if (!timer.current) timer.current = setTimeout(flush, BATCH_MS);
  }, [present, session, synced, writable, sync, flush]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return session ? state : null;
}
