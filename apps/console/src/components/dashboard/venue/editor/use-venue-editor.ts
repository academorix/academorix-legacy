import { isApiError } from "@academorix/api";
import type { VenueShape, VenueSummary } from "@academorix/api";
import {
  usePublishVenue,
  useSaveVenueDraft,
  useVenueModel,
  useVenues,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { createHistory, type History, type VenueModel } from "@academorix/venue";
import { useCallback, useEffect, useRef, useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

/*
 * The editor's draft: the model being drawn with its undo history, the autosave (1.5 s after a change, one
 * save at a time, the draft version the server last gave) and publish. Only a manager (the server's
 * `canManage`) is given the draft; everyone else never fetches it. All reads and writes go through the
 * facilities hooks. An "aborted" answer means someone else saved first: the draft is reloaded and the person
 * is told (their unsaved changes are dropped, as the server's draft wins).
 */

export const AUTOSAVE_MS = 1500;
const COALESCE_MS = 800;

export type SaveState = "saved" | "saving" | "dirty" | "failed";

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
}

export function useVenueEditor(venueId: Id<"resource">): VenueEditor {
  const t = useT();
  const venues = useVenues();
  const summary = venues.data?.venues.find((v) => v.venueId === venueId) ?? null;
  const canManage = Boolean(summary?.canManage);
  const shape = useVenueModel(canManage ? venueId : null, { draft: true });
  const save = useSaveVenueDraft();
  const publishMutation = usePublishVenue();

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

  const setBoth = (h: History | null) => {
    historyRef.current = h;
    setHistory(h);
  };

  // the first answer for this venue starts the draft; later refetches never overwrite what is being drawn
  useEffect(() => {
    const d = shape.data;
    if (!d || d.venueId !== venueId || loadedFor === venueId) return;
    setLoadedFor(venueId);
    versionRef.current = d.draftVersion;
    if (d.model) {
      savedRef.current = d.model;
      setSaved(d.model);
      setBoth(createHistory(d.model));
    }
  }, [shape.data, venueId, loadedFor]);

  const commit = useCallback((next: VenueModel, coalesce?: string) => {
    const h = historyRef.current;
    if (!h) return;
    const now = Date.now();
    const prev = last.current;
    const merge = coalesce !== undefined && prev?.key === coalesce && now - prev.at < COALESCE_MS;
    last.current = coalesce !== undefined ? { key: coalesce, at: now } : null;
    setBoth(merge ? h.replace(next) : h.push(next));
  }, []);
  const undo = useCallback(() => {
    last.current = null;
    if (historyRef.current) setBoth(historyRef.current.undo());
  }, []);
  const redo = useCallback(() => {
    last.current = null;
    if (historyRef.current) setBoth(historyRef.current.redo());
  }, []);
  const start = useCallback((model: VenueModel) => {
    last.current = null;
    setFailed(null);
    setBoth(createHistory(model));
  }, []);

  const reloadDraft = useCallback(async () => {
    const r = await shape.refetch();
    const d = r.data;
    if (d) {
      versionRef.current = d.draftVersion;
      if (d.model) {
        savedRef.current = d.model;
        setSaved(d.model);
        setBoth(createHistory(d.model));
      }
    }
    setFailed(null);
    notify.warning(t("console.venueEditor.reloaded"));
  }, [shape, t]);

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
        setFailed(null);
        return true;
      } catch (e) {
        if (isApiError(e, "aborted")) await reloadDraft();
        else {
          setFailed(model);
          notify.apiError(e);
        }
        return false;
      } finally {
        setSaving(false);
      }
    },
    [save, venueId, reloadDraft],
  );

  const flush = useCallback(async (): Promise<boolean> => {
    for (let i = 0; i < 4; i++) {
      if (inFlight.current) await inFlight.current;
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
    if (!dirty || present === failed) return;
    const id = setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => clearTimeout(id);
  }, [dirty, present, failed, flush]);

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
      if (isApiError(e, "aborted")) await reloadDraft();
      else notify.apiError(e);
    }
  }, [flush, publishMutation, venueId, reloadDraft, t]);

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
  };
}
