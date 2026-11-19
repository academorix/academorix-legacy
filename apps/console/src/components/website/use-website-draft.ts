import { isApiError, type SiteEditorV2View } from "@academorix/api";
import { useSaveSiteV2 } from "@academorix/api/react";
import { SITE_V2_LIMITS, siteSafetyProblems, type SiteDocumentV2 } from "@academorix/domain";
import { useCallback, useEffect, useRef, useState } from "react";

import { draftBytes, pushHistory, redo, startHistory, undo, type History } from "./website-model";

/*
 * The editor's draft: local undo / redo, and autosave (plan §3). An edit lands in the history at
 * once; 800 ms after the last one the draft is saved with the version it was loaded at
 * (optimistic). One save at a time: edits made while one is in flight are saved when it lands.
 * Nothing unsafe is sent (the same safety check the server runs; a half-typed path waits), nor a
 * draft over the 256 KB limit. A version conflict hands over to `onConflict` (the caller reloads
 * the latest copy and says so); any other refusal is shown and retried on the next edit or on
 * "Try again", never in a loop.
 */

export const AUTOSAVE_MS = 800;

export type SaveStatus =
  | { kind: "saved" }
  | { kind: "pending" }
  | { kind: "saving" }
  /** The draft fails the safety check: it is kept here and saved once fixed. */
  | { kind: "invalid"; problem: string }
  | { kind: "tooLarge"; bytes: number }
  /** `noRetry`: the shared live draft retries by itself on the next edit (no "Try again"). */
  | { kind: "error"; error: unknown; noRetry?: boolean }
  // The shared live draft only (`sites.coedit`, plan §18): never produced by the autosave here.
  | { kind: "connecting" }
  | { kind: "reconnecting" }
  | { kind: "closed" };

export interface WebsiteDraft {
  doc: SiteDocumentV2;
  /** The server version of the last save (what Publish sends). */
  version: number;
  status: SaveStatus;
  canUndo: boolean;
  canRedo: boolean;
  /** The latest draft (not the last render's): what an action that picks new ids must start from. */
  latest: () => SiteDocumentV2;
  /** Apply an edit. `key` names the field, so typing in it is one undo step. */
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2, key?: string | null) => void;
  undo: () => void;
  redo: () => void;
  /** Save now (after a refusal). */
  retry: () => void;
  /**
   * Stop saving before something replaces the draft on the server (Back to classic): cancels a
   * waiting autosave, waits for one in flight, and sends nothing more (not on leaving either).
   * Resolves with a function that resumes saving, for when the replacement is refused.
   */
  pauseSaves: () => Promise<() => void>;
  /** The shared live draft's extras (`sites.coedit`); absent with the autosave above. */
  shared?: SharedDraftExtras;
}

export interface SharedDraftExtras {
  /** This editor's mark in new page and section ids (two members never pick the same id). */
  idTag: string;
  /** Ids the shared document holds that a draft read does not show (orphans): never reused. */
  takenIds: () => ReadonlySet<string>;
  /** Tell the others which section this member is on (null: none). */
  setFocus: (sectionId: string | null) => void;
}

export function useWebsiteDraft(view: SiteEditorV2View, onConflict: () => void): WebsiteDraft {
  const [history, setHistory] = useState<History>(() => startHistory(view.draft));
  const [status, setStatus] = useState<SaveStatus>({ kind: "saved" });
  const [version, setVersion] = useState(view.version);
  // Bumped when a save lands, so edits made meanwhile get their own save.
  const [landed, setLanded] = useState(0);
  const save = useSaveSiteV2();
  // The mutation object is new on every render: read it through a ref, so `flush` (and the
  // autosave effect that depends on it) stays the same and doesn't re-run on every render.
  const saveRef = useRef(save);
  saveRef.current = save;
  const saved = useRef<SiteDocumentV2>(view.draft);
  const versionRef = useRef(view.version);
  const inFlight = useRef(false);
  /** The draft the server last refused (not retried until it changes or "Try again"). */
  const refused = useRef<SiteDocumentV2 | null>(null);
  /**
   * Someone else saved first: this copy is about to be replaced by the latest one. Nothing more
   * is sent from it — every save would carry the same stale version, be refused again and ask
   * for another reload while the first is still loading.
   */
  const conflicted = useRef(false);
  /** Saving is paused by the editor itself (a revert is about to replace the draft). */
  const paused = useRef(false);
  const flying = useRef<Promise<unknown> | null>(null);
  const conflict = useRef(onConflict);
  conflict.current = onConflict;
  const doc = history.present;
  const latestDoc = useRef(doc);
  latestDoc.current = doc;

  const flush = useCallback(async (draft: SiteDocumentV2) => {
    inFlight.current = true;
    setStatus({ kind: "saving" });
    try {
      const sending = saveRef.current.mutateAsync({ version: versionRef.current, draft });
      flying.current = sending.catch(() => undefined);
      const v = await sending;
      versionRef.current = v.version;
      saved.current = draft;
      refused.current = null;
      setVersion(v.version);
      setStatus({ kind: "saved" });
    } catch (error) {
      if (isApiError(error, "aborted")) {
        conflicted.current = true;
        conflict.current();
        return;
      }
      refused.current = draft;
      setStatus({ kind: "error", error });
    } finally {
      inFlight.current = false;
      setLanded((n) => n + 1);
    }
  }, []);

  useEffect(() => {
    if (conflicted.current || paused.current) return;
    if (doc === saved.current) {
      if (!inFlight.current) setStatus({ kind: "saved" });
      return;
    }
    if (doc === refused.current) return;
    const bytes = draftBytes(doc);
    if (bytes > SITE_V2_LIMITS.documentBytes) {
      setStatus({ kind: "tooLarge", bytes });
      return;
    }
    const problem = siteSafetyProblems(doc)[0];
    if (problem) {
      setStatus({ kind: "invalid", problem });
      return;
    }
    // A save in flight re-runs this when it lands (`landed`).
    if (inFlight.current) return;
    setStatus({ kind: "pending" });
    const timer = setTimeout(() => void flush(doc), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [doc, landed, flush]);

  // Leaving the editor (Back, another page) saves what the debounce hadn't sent yet. A stale
  // version (after a conflict or a revert) is refused by the server and dropped here.
  const latest = useRef(doc);
  latest.current = doc;
  useEffect(
    () => () => {
      const d = latest.current;
      if (conflicted.current || paused.current) return;
      if (d === saved.current || d === refused.current || inFlight.current) return;
      if (draftBytes(d) > SITE_V2_LIMITS.documentBytes || siteSafetyProblems(d).length) return;
      void saveRef.current
        .mutateAsync({ version: versionRef.current, draft: d })
        .catch(() => undefined);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on unmount
    [],
  );

  // Closing the tab with a change not yet saved asks first (the browser's own prompt).
  const unsaved = status.kind !== "saved";
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return {
    doc,
    version,
    status,
    latest: useCallback(() => latestDoc.current, []),
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    edit: useCallback(
      (f, key = null) => setHistory((h) => pushHistory(h, f(h.present), key, Date.now())),
      [],
    ),
    undo: useCallback(() => setHistory(undo), []),
    redo: useCallback(() => setHistory(redo), []),
    pauseSaves: useCallback(async () => {
      paused.current = true;
      // Re-run the autosave effect: its cleanup clears the waiting timer.
      setLanded((n) => n + 1);
      if (inFlight.current) await flying.current;
      return () => {
        paused.current = false;
        setLanded((n) => n + 1);
      };
    }, []),
    retry: useCallback(() => {
      if (conflicted.current || paused.current) return;
      refused.current = null;
      if (!inFlight.current && doc !== saved.current) void flush(doc);
    }, [doc, flush]),
  };
}
