import { isApiError, type TenantThemeInputWire } from "@academorix/api";
import {
  useDiscardThemeDraft,
  useStageThemeDraft,
  useTenantTheme,
  useThemeDraft,
} from "@academorix/api/react";
import { EMPTY_TENANT_THEME, readTenantTheme, type TenantThemeInput } from "@academorix/theming";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { toWire } from "@/components/dashboard/settings/branding-editor/controls";
import { notify } from "@/components/platform";

import type { BrandSaveState } from "./brand-model";
import { useLatest } from "@/hooks/use-latest";

/*
 * The brand staged in the Website editor (plan sites-builder-2026-11-12 §7.2, review F7), shared
 * by the Brand tab, the Mobile app / Email / Invoice samples and the Publish dialog's brand block.
 * Edits stage through `PATCH /tenancy/theme/draft` after a short pause (the console, app, emails
 * and invoices keep the live brand until the website's Publish applies it). The server says who
 * may change the brand (`canEdit`); everyone else sees it read-only. A save on the old Branding
 * page in between makes the stage `aborted`: the staged copy reloads and the tab says so.
 */

/** Quiet time before a brand edit is staged (a colour drag sends many changes). */
const STAGE_AFTER_MS = 600;

export interface BrandDraft {
  /** The staged and published brands are loaded. */
  ready: boolean;
  /** Loading or failed: the Brand tab shows it. */
  error: unknown;
  retry: () => void;
  /** This person may change the brand (server's answer). */
  canEdit: boolean;
  /** The Branding page saved after this draft was staged: Publish would refuse it. */
  stale: boolean;
  /** What visitors and members see now (null = the Academorix baseline). */
  published: TenantThemeInputWire | null;
  /** The server's staged copy (null = nothing staged). */
  staged: TenantThemeInputWire | null;
  /** What the editor shows: unsaved edits, else the staged copy, else the live brand. */
  value: TenantThemeInput;
  status: BrandSaveState;
  set: (patch: Partial<TenantThemeInput>) => void;
  /** Stage a waiting edit now (the Publish dialog asks when it opens). */
  flush: () => void;
  discard: () => Promise<void>;
  /** Throw the staged copy away, then stage the brand that is live now (a fresh start). */
  restage: () => Promise<void>;
  /** The server's words when the last Publish couldn't apply the brand (null = no problem). */
  publishError: string | null;
  reportPublishError: (error: string | null) => void;
}

const BrandDraftContext = createContext<BrandDraft | null>(null);

/** The staged brand (inside the editor's provider); null outside it. */
export const useBrandDraft = (): BrandDraft | null => useContext(BrandDraftContext);

export function BrandDraftProvider({ children }: { children: ReactNode }) {
  const draftQ = useThemeDraft();
  const liveQ = useTenantTheme();
  const stage = useStageThemeDraft();
  const discardM = useDiscardThemeDraft();
  const [publishError, setPublishError] = useState<string | null>(null);
  const [local, setLocal] = useState<TenantThemeInput | null>(null);
  const [status, setStatus] = useState<BrandSaveState>("idle");

  // Read inside timers and after unmount: refs, so a delayed save sends what is current.
  const pending = useRef<TenantThemeInput | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const baseVersion = useRef<number | null>(null);
  baseVersion.current = draftQ.data?.baseVersion ?? null;
  const alive = useRef(true);

  const published = liveQ.data?.theme ?? null;
  const staged = draftQ.data?.draft ?? null;
  const canEdit = draftQ.data?.canEdit ?? false;
  // One object per change of its sources: consumers re-render only when the brand moves.
  const value = useMemo(
    () => local ?? readTenantTheme(staged ?? published) ?? EMPTY_TENANT_THEME,
    [local, staged, published],
  );
  const { mutate, mutateAsync: stageNow } = stage;
  const { mutateAsync: discardNow } = discardM;
  const { refetch: refetchDraft } = draftQ;
  const { refetch: refetchLive } = liveQ;

  const save = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const next = pending.current;
    const base = baseVersion.current;
    if (!next || base === null) return;
    if (alive.current) setStatus("saving");
    mutate(
      { theme: toWire(next), baseVersion: base },
      {
        onSuccess: () => {
          if (!alive.current) return;
          // Typed on while it saved: keep the newer edit (its own timer stages it).
          if (pending.current === next) {
            pending.current = null;
            setLocal(null);
          }
          setStatus("saved");
        },
        onError: (e) => {
          if (!alive.current) return;
          if (isApiError(e, "aborted")) {
            // The Branding page saved first: show its brand, never overwrite it silently.
            pending.current = null;
            setLocal(null);
            setStatus("conflict");
            void refetchDraft();
            void refetchLive();
            return;
          }
          // Keep the edit so it can be fixed; no retry loop (the next edit stages again).
          setStatus("error");
          notify.apiError(e);
        },
      },
    );
  }, [mutate, refetchDraft, refetchLive]);

  const set = useCallback(
    (patch: Partial<TenantThemeInput>) => {
      if (!canEdit) return;
      const next = { ...(pending.current ?? value), ...patch };
      pending.current = next;
      setLocal(next);
      setStatus("pending");
      clearTimeout(timer.current);
      timer.current = setTimeout(save, STAGE_AFTER_MS);
    },
    [canEdit, value, save],
  );

  const flush = useCallback(() => {
    if (timer.current !== undefined) save();
  }, [save]);

  const discard = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    pending.current = null;
    setLocal(null);
    await discardNow({});
    if (alive.current) {
      setStatus("idle");
      setPublishError(null);
    }
  }, [discardNow]);

  // A fresh start: drop the staged copy, then stage the live brand on the current base.
  const restage = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    pending.current = null;
    setLocal(null);
    const view = await discardNow({});
    if (published) await stageNow({ theme: published, baseVersion: view.baseVersion });
    if (alive.current) {
      setStatus("idle");
      setPublishError(null);
    }
  }, [discardNow, stageNow, published]);

  // Leaving the editor stages a waiting edit instead of dropping it.
  const saveRef = useLatest(save);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- the latest save at unmount is the point: saveRef is a value ref (useLatest), not a DOM node
      if (timer.current !== undefined) saveRef.current();
    };
  }, [saveRef]);

  const retry = useCallback(() => {
    void refetchDraft();
    void refetchLive();
  }, [refetchDraft, refetchLive]);

  const ctx = useMemo<BrandDraft>(
    () => ({
      ready: !!draftQ.data && !!liveQ.data,
      error: draftQ.error ?? liveQ.error ?? null,
      retry,
      canEdit,
      stale: draftQ.data?.stale ?? false,
      published,
      staged,
      value,
      status,
      set,
      flush,
      discard,
      restage,
      publishError,
      reportPublishError: setPublishError,
    }),
    [
      draftQ.data,
      liveQ.data,
      draftQ.error,
      liveQ.error,
      retry,
      canEdit,
      published,
      staged,
      value,
      status,
      set,
      flush,
      discard,
      restage,
      publishError,
    ],
  );
  return <BrandDraftContext.Provider value={ctx}>{children}</BrandDraftContext.Provider>;
}
