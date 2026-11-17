import { isApiError } from "@academorix/api";
import type { VenueShape, VenueSummary } from "@academorix/api";
import {
  usePublishVenue,
  useSaveVenueDraft,
  useVenueModel,
  useVenues,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { createHistory, parseVenueModel, type History, type VenueModel } from "@academorix/venue";
import { useCallback, useEffect, useRef, useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

/*
 * The editor's draft: the model being drawn with its undo history, the autosave (1.5 s after a change, one
 * save at a time, the draft version the server last gave) and publish. Only a manager (the server's
 * `canManage`) is given the draft; everyone else never fetches it. All reads and writes go through the
 * facilities hooks.
 *
 * An "aborted" answer means someone else saved first. The person's edits and undo history are KEPT and a
 * `conflict` is opened (autosave stops while it is open): `resolveConflict("keep-mine")` rebases the drawing on
 * the server's draft version and saves it (the next save wins); `"use-server"` loads the server's draft and
 * clears the history. A save that fails for another reason (the network) keeps the edits in memory and mirrors
 * the draft to this browser (key with the academy and the venue, cleared after a save works); on the next open
 * a mirrored draft that sits on top of the server's is offered through the same conflict.
 *
 * A pending autosave is also sent when the tab is hidden or the page is left, not only after 1.5 s.
 */

export const AUTOSAVE_MS = 1500;
const COALESCE_MS = 800;

export type SaveState = "saved" | "saving" | "dirty" | "failed";

/** The server's draft changed under the person's edits (or a browser-mirrored draft sits beside it). */
export interface DraftConflict {
  serverDraftVersion: number;
}

const MIRROR_PREFIX = "academorix.venue-draft";
interface Mirror {
  /** The server draft version the edits sit on. */
  base: number;
  model: VenueModel;
  at: number;
}

function mirrorWrite(key: string | null, model: VenueModel, base: number) {
  if (!key) return;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ base, model, at: Date.now() } satisfies Mirror),
    );
  } catch {
    // storage full or blocked: the edits are still in memory
  }
}
function mirrorClear(key: string | null) {
  if (!key) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // nothing to clear
  }
}
function mirrorRead(key: string | null): Mirror | null {
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Mirror> | null;
    if (!v || typeof v.base !== "number") return null;
    const parsed = parseVenueModel(v.model);
    return parsed.ok ? { base: v.base, model: parsed.model, at: Number(v.at) || 0 } : null;
  } catch {
    return null;
  }
}

export interface VenueEditor {
  summary: VenueSummary | null;
  /** The venue list answered. */
  listed: boolean;
  /** The server says this person may draw and publish. */
  canManage: boolean;
  shape: VenueShape | undefined;
  loading: boolean;
  /** The venue list or the draft could not be loaded. */
  failed: boolean;
  reload(): void;
  /** The model being drawn; null until the venue is set up (start empty or from a sample). */
  model: VenueModel | null;
  history: History | null;
  /** Change the model: one undo step (the same `coalesce` key within a moment joins the last step). */
  commit(next: VenueModel, coalesce?: string): void;
  undo(): void;
  redo(): void;
  /** Begin a venue that is not set up with this model. */
  start(model: VenueModel): void;
  saveState: SaveState;
  /** There are changes the server does not have yet. */
  dirty: boolean;
  flush(): Promise<boolean>;
  publish(): Promise<void>;
  publishing: boolean;
  publishedVersion: number | null;
  /** The server's draft changed under the edits; autosave is stopped until it is resolved. */
  conflict: DraftConflict | null;
  resolveConflict(choice: "keep-mine" | "use-server"): Promise<void>;
}

export function useVenueEditor(venueId: Id<"resource">): VenueEditor {
  const t = useT();
  const venues = useVenues();
  const summary = venues.data?.venues.find((v) => v.venueId === venueId) ?? null;
  const canManage = Boolean(summary?.canManage);
  const shape = useVenueModel(canManage ? venueId : null, { draft: true });
  const save = useSaveVenueDraft();
  const publishMutation = usePublishVenue();
  const { tenant } = useTenant();
  const mirrorKey = tenant?.id ? `${MIRROR_PREFIX}.${tenant.id}.${venueId}` : null;

  const [history, setHistory] = useState<History | null>(null);
  const historyRef = useRef<History | null>(null);
  const [saved, setSaved] = useState<VenueModel | null>(null);
  const savedRef = useRef<VenueModel | null>(null);
  const versionRef = useRef(0);
  const [failed, setFailed] = useState<VenueModel | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [published, setPublished] = useState<number | null>(null);
  const last = useRef<{ key: string; at: number } | null>(null);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const [conflict, setConflict] = useState<DraftConflict | null>(null);
  const conflictRef = useRef<DraftConflict | null>(null);
  const failedRef = useRef<VenueModel | null>(null);
  const setConflictBoth = useCallback((c: DraftConflict | null) => {
    conflictRef.current = c;
    setConflict(c);
  }, []);
  const setFailedBoth = useCallback((m: VenueModel | null) => {
    failedRef.current = m;
    setFailed(m);
  }, []);

  const setBoth = useCallback((h: History | null) => {
    historyRef.current = h;
    setHistory(h);
  }, []);

  // the first answer for this venue starts the draft; later refetches never overwrite what is being drawn
  useEffect(() => {
    const d = shape.data;
    if (!d || d.venueId !== venueId || loadedFor === venueId) return;
    setLoadedFor(venueId);
    versionRef.current = d.draftVersion;
    // edits this browser kept after a failed save, sitting on top of the server's draft: offer them
    const mirror = mirrorRead(mirrorKey);
    const sameAsServer =
      mirror && d.model && JSON.stringify(mirror.model) === JSON.stringify(d.model);
    if (mirror && !sameAsServer && mirror.base >= d.draftVersion) {
      savedRef.current = d.model;
      setSaved(d.model);
      setBoth(createHistory(mirror.model));
      setConflictBoth({ serverDraftVersion: d.draftVersion });
      return;
    }
    if (mirror) mirrorClear(mirrorKey);
    if (d.model) {
      savedRef.current = d.model;
      setSaved(d.model);
      setBoth(createHistory(d.model));
    }
  }, [shape.data, venueId, loadedFor, mirrorKey, setBoth, setConflictBoth]);

  const commit = useCallback(
    (next: VenueModel, coalesce?: string) => {
      const h = historyRef.current;
      if (!h) return;
      const now = Date.now();
      const prev = last.current;
      const merge = coalesce !== undefined && prev?.key === coalesce && now - prev.at < COALESCE_MS;
      last.current = coalesce !== undefined ? { key: coalesce, at: now } : null;
      setBoth(merge ? h.replace(next) : h.push(next));
    },
    [setBoth],
  );
  const undo = useCallback(() => {
    last.current = null;
    if (historyRef.current) setBoth(historyRef.current.undo());
  }, [setBoth]);
  const redo = useCallback(() => {
    last.current = null;
    if (historyRef.current) setBoth(historyRef.current.redo());
  }, [setBoth]);
  const start = useCallback(
    (model: VenueModel) => {
      last.current = null;
      setFailedBoth(null);
      setBoth(createHistory(model));
    },
    [setBoth, setFailedBoth],
  );

  /** Someone else saved first: keep the edits and the history, ask which draft wins. */
  const openConflict = useCallback(async () => {
    let version = versionRef.current;
    try {
      const r = await shape.refetch();
      if (r.data) version = r.data.draftVersion;
    } catch {
      // keep the version we had: the choice is still offered
    }
    const present = historyRef.current?.present;
    if (present) mirrorWrite(mirrorKey, present, version);
    setConflictBoth({ serverDraftVersion: version });
  }, [shape, mirrorKey, setConflictBoth]);

  const saveOnce = useCallback(
    async (model: VenueModel): Promise<boolean> => {
      setSaving(true);
      try {
        const out = await save.mutateAsync({
          venueId,
          draftVersion: versionRef.current,
          model,
        });
        versionRef.current = out.draftVersion;
        savedRef.current = model;
        setSaved(model);
        setFailedBoth(null);
        mirrorClear(mirrorKey);
        return true;
      } catch (e) {
        if (isApiError(e, "aborted")) await openConflict();
        else {
          setFailedBoth(model);
          mirrorWrite(mirrorKey, model, versionRef.current);
          notify.apiError(e);
        }
        return false;
      } finally {
        setSaving(false);
      }
    },
    [save, venueId, openConflict, mirrorKey, setFailedBoth],
  );

  const flush = useCallback(async (): Promise<boolean> => {
    for (let i = 0; i < 4; i++) {
      if (inFlight.current) await inFlight.current;
      if (conflictRef.current) return false;
      const h = historyRef.current;
      if (!h || h.present === savedRef.current) return true;
      const run = saveOnce(h.present);
      inFlight.current = run;
      const ok = await run;
      inFlight.current = null;
      if (!ok) return false;
    }
    return historyRef.current?.present === savedRef.current;
  }, [saveOnce]);

  const present = history?.present ?? null;
  const dirty = present !== null && present !== saved;
  useEffect(() => {
    if (!dirty || present === failed || conflict) return;
    const id = setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => clearTimeout(id);
  }, [dirty, present, failed, conflict, flush]);

  // a pending autosave is sent as the tab is hidden or the page is left (fire and forget: never blocks)
  useEffect(() => {
    const sendPending = () => {
      const h = historyRef.current;
      if (!h || h.present === savedRef.current) return;
      if (conflictRef.current || failedRef.current === h.present) return;
      void flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") sendPending();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", sendPending);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", sendPending);
    };
  }, [flush]);

  const resolveConflict = useCallback(
    async (choice: "keep-mine" | "use-server") => {
      const c = conflictRef.current;
      if (!c) return;
      if (choice === "keep-mine") {
        // rebase on the server's draft version so this save wins, and save even if the model equals the last save
        versionRef.current = c.serverDraftVersion;
        savedRef.current = null;
        setSaved(null);
        setConflictBoth(null);
        last.current = null;
        await flush();
        return;
      }
      const r = await shape.refetch();
      const d = r.data;
      if (!d) {
        notify.apiError(r.error);
        return;
      }
      versionRef.current = d.draftVersion;
      savedRef.current = d.model;
      setSaved(d.model);
      last.current = null;
      setBoth(d.model ? createHistory(d.model) : null);
      setFailedBoth(null);
      setConflictBoth(null);
      mirrorClear(mirrorKey);
      notify.warning(t("console.venueEditor.reloaded"));
    },
    [flush, shape, t, mirrorKey, setBoth, setConflictBoth, setFailedBoth],
  );

  const publish = useCallback(async () => {
    if (!(await flush())) return;
    try {
      const out = await publishMutation.mutateAsync({
        venueId,
        draftVersion: versionRef.current,
      });
      setPublished(out.publishedVersion);
      notify.success(t("console.venueEditor.published", { n: out.publishedVersion ?? 0 }));
    } catch (e) {
      if (isApiError(e, "aborted")) await openConflict();
      else notify.apiError(e);
    }
  }, [flush, publishMutation, venueId, openConflict, t]);

  const saveState: SaveState = saving
    ? "saving"
    : failed && failed === present
      ? "failed"
      : dirty
        ? "dirty"
        : "saved";

  return {
    summary,
    listed: venues.isSuccess,
    canManage,
    shape: shape.data,
    // one more render after the answer arrives, until the effect has started the draft from it
    loading:
      venues.isLoading ||
      (canManage && shape.isLoading) ||
      (canManage && Boolean(shape.data?.model) && history === null),
    failed: venues.isError || (canManage && shape.isError),
    reload: () => {
      void venues.refetch();
      if (canManage) void shape.refetch();
    },
    model: present,
    history,
    commit,
    undo,
    redo,
    start,
    saveState,
    dirty,
    flush,
    publish,
    publishing: publishMutation.isPending,
    publishedVersion: published ?? shape.data?.publishedVersion ?? null,
    conflict,
    resolveConflict,
  };
}
