import { ApiError, type ApiErrorCode, type SiteEditorV2View } from "@academorix/api";
import { useSiteLiveDoc } from "@academorix/api/react";
import {
  Y,
  fromBase64,
  isEmptySiteDoc,
  readSite,
  siteKeys,
  siteRoots,
  writeSite,
  type PeerView,
} from "@academorix/collaboration";
import { SITE_V2_LIMITS, siteSafetyProblems, type SiteDocumentV2 } from "@academorix/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { canEditShared, newIdTag, sharedStatus, type SharedStatus } from "./coedit-model";
import type { SaveStatus, WebsiteDraft } from "./use-website-draft";
import { COALESCE_MS, draftBytes } from "./website-model";
import { useLatest } from "@/hooks/use-latest";

/*
 * The Website editor's draft as the SHARED live draft (plan sites-builder-2026-11-12 §18, behind
 * `sites.coedit`). Same contract as `useWebsiteDraft` (the editor cannot tell them apart), but:
 *
 *   edits     written into the shared Yjs document (`writeSite`, one transaction each) and sent
 *             at once; every update, ours or another member's, re-reads the merged draft
 *   saving    the server snapshots the shared state into the stored draft (2 s, checks of a v2
 *             save); "Saved" = every edit made here is in that draft (our clock in its state
 *             vector), and Publish sends the snapshot's version
 *   undo      Y.UndoManager over the document, this member's own changes only; typing in one
 *             field is one step (capture stops when the field changes), each structural action
 *             is its own step
 *   offline   no editing while the connection is down; a fresh copy is joined when it is back
 *
 * Nothing unsafe reaches the stored draft: the server refuses it, and the editor says so before
 * (the same safety check, locally).
 */

const LOCAL = "local";

export interface SharedWebsiteDraft extends WebsiteDraft {
  /** Who else is on the shared draft, with the section each one has selected. */
  peers: PeerView[];
  /** The server refused an update from this copy and dropped it: the last change was not kept. */
  lostChange: string | null;
  /** The person was told. */
  ackLostChange: () => void;
}

function toSaveStatus(s: SharedStatus): SaveStatus {
  switch (s.kind) {
    case "refused":
      // A refused snapshot reads like a refused save: its reason in words.
      return s.code === "invalid_argument" && s.problem
        ? { kind: "invalid", problem: s.problem }
        : {
            kind: "error",
            error: new ApiError(s.code as ApiErrorCode, s.problem ?? ""),
            noRetry: true,
          };
    default:
      return s;
  }
}

export function useSharedWebsiteDraft(view: SiteEditorV2View): SharedWebsiteDraft {
  const { session, state, lostChange, ackLostChange } = useSiteLiveDoc(true);
  const [doc, setDoc] = useState<SiteDocumentV2>(view.draft);
  const docRef = useRef(doc);
  const [stacks, setStacks] = useState({ undo: 0, redo: 0 });
  const manager = useRef<Y.UndoManager | null>(null);
  const lastKey = useRef<string | null | undefined>(undefined);
  const [idTag] = useState(() => newIdTag());
  const synced = !!state?.synced;

  // doc → editor: the first sync, then every update (ours, the others', the server's fold-in).
  useEffect(() => {
    if (!session || !synced) return;
    const d = session.doc;
    const pull = () => {
      if (isEmptySiteDoc(d)) return;
      const next = readSite<SiteDocumentV2>(d);
      docRef.current = next;
      setDoc(next);
    };
    pull();
    const um = new Y.UndoManager(siteRoots(d), {
      trackedOrigins: new Set([LOCAL]),
      captureTimeout: COALESCE_MS,
    });
    manager.current = um;
    lastKey.current = undefined;
    const stack = () => setStacks({ undo: um.undoStack.length, redo: um.redoStack.length });
    um.on("stack-item-added", stack);
    um.on("stack-item-popped", stack);
    um.on("stack-cleared", stack);
    d.on("update", pull);
    return () => {
      d.off("update", pull);
      um.destroy();
      manager.current = null;
      setStacks({ undo: 0, redo: 0 });
    };
  }, [session, synced]);

  const clientId = session?.doc.clientID ?? null;
  const ownClock = session && clientId !== null ? Y.getState(session.doc.store, clientId) : 0;
  const savedClock = useMemo(() => {
    if (!state?.saved || clientId === null) return 0;
    try {
      return Y.decodeStateVector(fromBase64(state.saved.sv)).get(clientId) ?? 0;
    } catch {
      return 0;
    }
  }, [state, clientId]);
  const bytes = useMemo(() => draftBytes(doc), [doc]);
  const localProblem = useMemo(() => siteSafetyProblems(doc)[0] ?? null, [doc]);
  const shared = sharedStatus({
    state,
    ownClock,
    savedClock,
    localProblem,
    bytes,
    maxBytes: SITE_V2_LIMITS.documentBytes,
  });
  // The server says whether this member may edit (a read-only academy: hello canEdit false, M2).
  const editable = canEditShared(shared) && state?.canEdit === true;
  const editableRef = useLatest(editable);
  const sessionRef = useLatest(session);

  // Closing the tab with edits not yet in the stored draft asks first (the browser's own prompt).
  const unsaved = ownClock > savedClock;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const edit = useCallback<WebsiteDraft["edit"]>(
    (f, key = null) => {
      const s = sessionRef.current;
      if (!s || !editableRef.current) return;
      const prev = docRef.current;
      const next = f(prev);
      if (next === prev) return;
      // One undo step per field being typed in, and one per structural action.
      if (key === null || key !== lastKey.current) manager.current?.stopCapturing();
      lastKey.current = key;
      writeSite(s.doc, prev, next, LOCAL);
    },
    [sessionRef, editableRef],
  );

  const undo = useCallback(() => {
    if (!editableRef.current) return;
    manager.current?.stopCapturing();
    lastKey.current = undefined;
    manager.current?.undo();
  }, [editableRef]);
  const redo = useCallback(() => {
    if (!editableRef.current) return;
    manager.current?.redo();
  }, [editableRef]);

  // The ids the document holds, shown or not: a new page or section never reuses an orphan's.
  const takenIds = useCallback(
    (): ReadonlySet<string> => (sessionRef.current ? siteKeys(sessionRef.current.doc) : new Set()),
    [sessionRef],
  );
  const latest = useCallback(() => docRef.current, []);

  const setFocus = useCallback(
    (sectionId: string | null) => session?.setAwareness(null, sectionId ? [sectionId] : []),
    [session],
  );

  return {
    doc,
    version: state?.saved?.version ?? view.version,
    status: toSaveStatus(shared),
    canUndo: editable && stacks.undo > 0,
    canRedo: editable && stacks.redo > 0,
    edit,
    latest,
    undo,
    redo,
    // The server retries a snapshot on the next edit; there is nothing to send from here.
    retry: useCallback(() => undefined, []),
    // A revert replaces the stored draft; the shared state folds it in (three-way, §18.4).
    pauseSaves: useCallback(async () => () => undefined, []),
    shared: useMemo(() => ({ idTag, setFocus, takenIds }), [idTag, setFocus, takenIds]),
    peers: state?.peers ?? [],
    lostChange,
    ackLostChange,
  };
}
