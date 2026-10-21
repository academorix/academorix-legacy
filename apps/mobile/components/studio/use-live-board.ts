import {
  BOARD_SHAPE,
  REMOTE,
  isEmptyDoc,
  readJson,
  writeJson,
  type DocSessionState,
} from "@academorix/collaboration";
import { useLiveBoardsEnabled, useLiveDoc } from "@academorix/api/react";
import type { BoardContent } from "@academorix/domain";
import { useCallback, useEffect, useRef } from "react";

/*
 * Live Boards on mobile (spec 047 Phase 2): keeps the board screen's `BoardContent` and the
 * board's Yjs document in step — the same contract as the console's `useLiveBoard`, without
 * cursors (the phone editor only drags players).
 *
 *   local → doc   each change of `present` is written as a keyed diff, batched per 50 ms
 *   doc → local   a remote update flushes pending local edits, then re-reads the merged doc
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
  const lastSynced = useRef<BoardContent | null>(null);
  const presentRef = useRef(present);
  presentRef.current = present;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const synced = !!state?.synced;
  const writable = canEdit && !!state?.canEdit;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!session || !lastSynced.current) return;
    const next = presentRef.current;
    if (next === lastSynced.current) return;
    writeJson(session.doc, BOARD_SHAPE, lastSynced.current, next, "local");
    lastSynced.current = next;
  }, [session]);

  // doc → screen: first sync, then every remote update.
  useEffect(() => {
    if (!session || !synced) return;
    const pull = () => {
      if (isEmptyDoc(session.doc)) return;
      if (writable) flush();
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
  }, [session, synced, writable, flush, replacePresent]);

  // screen → doc, batched.
  useEffect(() => {
    if (!session || !synced || !writable || present === lastSynced.current) return;
    if (!timer.current) timer.current = setTimeout(flush, BATCH_MS);
  }, [present, session, synced, writable, flush]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return session ? state : null;
}
