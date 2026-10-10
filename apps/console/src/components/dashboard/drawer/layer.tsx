import { useT } from "@/lib/i18n";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ConfirmDialog } from "../crud/confirm-dialog";
import type { OverlayPlacement, OverlaySize } from "./sizes";
import { whenOverlaysIdle } from "./transition-gate";

/*
 * One overlay layer (a route drawer, a focus sheet, a stacked drawer — or the same
 * content rendered as a full page on a hard refresh). Content inside a layer reads it
 * with `useOverlayLayer()`: close it, mark it dirty, know how it is presented.
 */

export type OverlayPresentation = "overlay" | "page";

export interface OverlayLayer {
  id: string;
  /** 1 for a route/root layer, 2–3 for stacked layers. */
  depth: number;
  presentation: OverlayPresentation;
  size: OverlaySize;
  placement: OverlayPlacement;
  /** Close, asking "Discard unsaved changes?" first when the layer is dirty. */
  requestClose(): void;
  /** Close without asking (after a successful save). */
  forceClose(): void;
  /** Forms report whether they hold unsaved edits. */
  setDirty(dirty: boolean): void;
  isDirty: boolean;
  /** Live dirty flag (for navigation blockers, which run outside render). */
  isDirtyNow(): boolean;
  /** Run `action` after the discard prompt if dirty, straight away otherwise. */
  guard(action: () => void): void;
}

const LayerContext = createContext<OverlayLayer | null>(null);

export function useOverlayLayer(): OverlayLayer {
  const l = useContext(LayerContext);
  if (!l) throw new Error("useOverlayLayer must be used inside a drawer, sheet or overlay page");
  return l;
}

/** The enclosing layer, or null outside any overlay. */
export function useOptionalOverlayLayer(): OverlayLayer | null {
  return useContext(LayerContext);
}

/** The discard-changes prompt, worded in the UI language. */
export function useDiscardSpec() {
  const t = useT();
  return useMemo(
    () => ({
      title: t("console.drawer.layer.discardUnsavedChanges"),
      body: t("console.drawer.layer.discardBody"),
      confirmLabel: t("console.drawer.layer.discardConfirm"),
      tone: "danger" as const,
    }),
    [t],
  );
}

/**
 * Shared layer state: the dirty flag and the discard prompt. `close` performs the real
 * close (animated sheet close, or navigation for a page).
 */
export function useLayerController({
  id,
  depth,
  presentation,
  size,
  placement,
  close,
}: {
  id: string;
  depth: number;
  presentation: OverlayPresentation;
  size: OverlaySize;
  placement: OverlayPlacement;
  close: () => void;
}) {
  const discardSpec = useDiscardSpec();
  const [isDirty, setDirtyState] = useState(false);
  const dirtyRef = useRef(false);
  /** Set once the layer is leaving (saved or discarded): stale dirty reports are ignored. */
  const released = useRef(false);
  const [prompt, setPrompt] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const closeRef = useRef(close);
  closeRef.current = close;

  const setDirty = useCallback((d: boolean) => {
    if (released.current && d) return;
    dirtyRef.current = d;
    setDirtyState(d);
  }, []);
  const release = useCallback(() => {
    released.current = true;
    dirtyRef.current = false;
    setDirtyState(false);
  }, []);

  const guard = useCallback((action: () => void) => {
    if (!dirtyRef.current) return action();
    pending.current = action;
    // A dialog opened while a sheet animates doesn't open: wait for quiet.
    void whenOverlaysIdle().then(() => setPrompt(true));
  }, []);

  const layer = useMemo<OverlayLayer>(
    () => ({
      id,
      depth,
      presentation,
      size,
      placement,
      isDirty,
      isDirtyNow: () => dirtyRef.current,
      setDirty,
      guard,
      requestClose: () =>
        guard(() => {
          release();
          closeRef.current();
        }),
      forceClose: () => {
        release();
        closeRef.current();
      },
    }),
    [id, depth, presentation, size, placement, isDirty, setDirty, guard, release],
  );

  const promptElement = (
    <ConfirmDialog
      isOpen={prompt}
      spec={discardSpec}
      onConfirm={() => {
        dirtyRef.current = false;
        setDirtyState(false);
        const run = pending.current;
        pending.current = null;
        // Let the alert dialog leave before the sheet starts its own exit.
        setTimeout(() => run?.(), 0);
      }}
      onOpenChange={(open) => {
        setPrompt(open);
        if (!open && dirtyRef.current) pending.current = null;
      }}
    />
  );

  /** A reopened layer starts clean. */
  const reset = useCallback(() => {
    released.current = false;
  }, []);

  return { layer, promptElement, reset };
}

export function LayerProvider({ layer, children }: { layer: OverlayLayer; children: ReactNode }) {
  return <LayerContext.Provider value={layer}>{children}</LayerContext.Provider>;
}
