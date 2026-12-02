import type { AiAwareWire, DocSessionState, ViewWire } from "@academorix/collaboration";
import { useLiveDoc } from "@academorix/api/react";
import type { BoardContent } from "@academorix/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { participantColour } from "@/components/dashboard/presence/presence-avatars";

import type { RemotePeer } from "../board-canvas";
import {
  lastKeepEditsReload,
  liveSyncStatus,
  loadLiveBinding,
  shouldReloadKeepingEdits,
  stashBoardEdits,
  takeStashedEdits,
  type LiveBindingState,
  type LiveSyncStatus,
} from "./live-binding";
import type { LiveBoardSync } from "./live-board-sync";
import { useLatest } from "@/hooks/use-latest";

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
 *
 * Yjs loads only with a Live Board: the session itself comes from a lazy chunk (realtime.liveDoc),
 * and the binding (live-board-sync.ts, the keyed codec) is imported once a session exists, so a
 * solo editor opens with no Yjs at all (budget audit R6). When that import fails, the board is
 * "Not synced" (live-binding.ts, ACA-2650): nothing is pulled over the editor, so its edits stay,
 * and `retrySync` loads the binding again, which writes them into the document on its first pull.
 *
 * A browser may keep the failed import cached for the life of the page, so a retry fails again
 * (ACA-2931). Then the page reloads WITH the edits: they are parked in sessionStorage and put
 * back by the reloaded editor (live-binding.ts), instead of being dropped by a plain reload.
 */

/** The document binding and the remote-update origin, from the lazy live chunk. */
interface Binding {
  sync: LiveBoardSync;
  remote: symbol;
}

const loadBinding = () => import("./live-board-sync");

/** sessionStorage, or null where the browser blocks it. */
function editsStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Reload the page keeping the board's edits (ACA-2931). Does nothing, so the edits stay in the
 * page, when they cannot be parked, when offline (the page would not come back) or when a
 * keep-edits reload just happened (no reload loop).
 */
function reloadKeepingEdits(boardId: string, canEdit: boolean, content: BoardContent): void {
  if (typeof window === "undefined") return;
  const storage = editsStorage();
  const now = Date.now();
  const go = shouldReloadKeepingEdits({
    afterRetry: true,
    canEdit,
    online: navigator.onLine !== false,
    lastReloadAt: lastKeepEditsReload(storage),
    now,
  });
  if (!go || !stashBoardEdits(storage, boardId, content, now)) return;
  // The editor's own "leave with unsaved edits?" prompt must not stop this reload: the edits go along.
  window.addEventListener("beforeunload", (e) => e.stopImmediatePropagation(), { capture: true });
  window.location.reload();
}

export interface LiveBoard {
  /** Live mode is on and the session exists (even while reconnecting). */
  active: boolean;
  state: DocSessionState | null;
  /**
   * The board's sync as the editor shows it; null without a session. `notSynced`: the sync code
   * failed to load, and the editor's edits stay in it until `retrySync` loads it (ACA-2650).
   */
  sync: LiveSyncStatus | null;
  /** Load the sync code again after a failed load. */
  retrySync(): void;
  peers: RemotePeer[];
  /** Share our pointer (board metres) and selection. */
  setAwareness(cursor: { x: number; y: number } | null, selection: readonly string[]): void;
  /** Ids unique to this client in live mode, so two concurrent adds never share a key. */
  idPrefix(prefix: string): string;
  /** Other members' AI cursors (ADR 0039; the server drops them while the flag is off). */
  peersAi: RemoteAi[];
  /** Share this member's AI cursor + drafting ids; null removes it (Stop). */
  setAiAwareness(ai: AiAwareWire | null): void;
  /** Share the step and the part of the board in view, so others can follow; null stops it. */
  setView(view: ViewWire | null): void;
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
  const onRemoteRef = useLatest(onRemoteChange);
  const { session, state } = useLiveDoc(boardId, enabled);
  // The binding (live-board-sync.ts) remembers the board as loaded: edits made before the first
  // sync are written into the document then, instead of being replaced by it.
  const [base] = useState(present);
  const [binding, setBinding] = useState<Binding | null>(null);
  const [bindingState, setBindingState] = useState<LiveBindingState>("loading");
  const sync = binding?.sync ?? null;
  const presentRef = useLatest(present);
  const [tag] = useState(() => Math.random().toString(36).slice(2, 6));
  const synced = !!state?.synced;
  const cursorRef = useRef<{ x: number; y: number } | null>(null);
  const selectionRef = useRef<readonly string[]>([]);
  const canEdit = !!state?.canEdit;
  const canEditRef = useLatest(canEdit);
  const replaceRef = useLatest(replacePresent);
  // True while a retry (not the first load) is in flight.
  const retryingRef = useRef(false);

  // After a keep-edits reload (below): put the parked edits back once, before anything loads.
  // The binding then starts from the board as loaded and writes them on its first pull.
  const restored = useRef(false);
  useEffect(() => {
    if (!enabled || restored.current) return;
    restored.current = true;
    const parked = takeStashedEdits(editsStorage(), boardId, Date.now());
    if (parked) replaceRef.current(parked as BoardContent);
  }, [boardId, enabled, replaceRef]);

  // The binding loads once, when the first session exists. A chunk that fails to load leaves the
  // board "Not synced" until retrySync loads it again (the session alone can still say synced).
  useEffect(() => {
    if (!session || binding || bindingState === "failed") return;
    let gone = false;
    void loadLiveBinding(loadBinding, ({ LiveBoardSync, REMOTE }) => ({
      sync: new LiveBoardSync(base),
      remote: REMOTE,
    })).then((out) => {
      if (gone) return;
      if (out.kind === "ready") {
        retryingRef.current = false;
        setBinding(out.binding);
        setBindingState("ready");
      } else {
        // A retry that fails too: the failed import is probably cached by the browser (ACA-2931).
        const afterRetry = retryingRef.current;
        retryingRef.current = false;
        setBindingState("failed");
        if (afterRetry) reloadKeepingEdits(boardId, canEditRef.current, presentRef.current);
      }
    });
    return () => {
      gone = true;
    };
  }, [session, binding, bindingState, base, boardId, canEditRef, presentRef]);

  // flush (and pull) drop the queued batch themselves (live-board-sync.ts).
  const flush = useCallback(() => {
    if (session && sync) sync.flush(session.doc, presentRef.current);
  }, [presentRef, session, sync]);

  // doc → editor: first sync, then every remote update.
  useEffect(() => {
    if (!session || !synced || !binding) return;
    const { sync: bound, remote } = binding;
    const pull = (byName?: string | null) => {
      const next = bound.pull(session.doc, presentRef.current, canEdit);
      if (!next) return;
      replacePresent(next);
      if (byName !== undefined) onRemoteRef.current?.(next, byName);
    };
    pull();
    const onUpdate = (_u: Uint8Array, origin: unknown) => {
      // `remoteFrom` is set while the relayed update is being applied (ADR 0039).
      if (origin === remote) pull(session.peerName(session.remoteFrom));
    };
    session.doc.on("update", onUpdate);
    return () => session.doc.off("update", onUpdate);
    // replacePresent is a stable setter wrapper from the editor
  }, [onRemoteRef, presentRef, session, synced, canEdit, binding, replacePresent]);

  // editor → doc, batched.
  useEffect(() => {
    if (!session || !synced || !canEdit || !sync || sync.inSync(present)) return;
    sync.schedule(flush);
  }, [present, session, synced, canEdit, sync, flush]);

  useEffect(() => () => sync?.cancel(), [sync]);

  const peers = useMemo<RemotePeer[]>(
    () =>
      (state?.peers ?? []).map((p) => ({
        key: p.key,
        name: p.name,
        colour: participantColour(p.colour),
        cursor: p.cursor,
        selection: p.selection,
        userId: p.userId,
        view: p.view,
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
    sync: session ? liveSyncStatus(synced, bindingState) : null,
    retrySync: () => {
      if (bindingState === "failed") {
        retryingRef.current = true;
        setBindingState("loading");
      }
    },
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
    setView: (view) => session?.setView(view),
  };
}
