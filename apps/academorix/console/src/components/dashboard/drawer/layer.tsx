import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useT } from "@/components/i18n/i18n";
import { InlineConfirm } from "@/components/platform/inline-confirm";
import type { OverlayPlacement, OverlaySize } from "./sizes";
import { whenOverlaysIdle } from "./transition-gate";
import { useLatest } from "@/hooks/use-latest";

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
  /** Whether a form lives in the layer: on a phone it is full height (R1-15). */
  hasForm: boolean;
  setHasForm(has: boolean): void;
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

/** The "Discard unsaved changes?" prompt copy, in the active language. */
export function useDiscardSpec() {
  const t = useT();
  return useMemo(
    () => ({
      title: t("console.drawer.discard.title"),
      body: t("console.drawer.discard.body"),
      confirmLabel: t("console.drawer.discard.confirm"),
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
  const discard = useDiscardSpec();
  const [isDirty, setDirtyState] = useState(false);
  const [hasForm, setHasForm] = useState(false);
  const dirtyRef = useRef(false);
  /** Set once the layer is leaving (saved or discarded): stale dirty reports are ignored. */
  const released = useRef(false);
  const [prompt, setPrompt] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const closeRef = useLatest(close);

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
      hasForm,
      setHasForm,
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
    [
      closeRef,
      id,
      depth,
      presentation,
      size,
      placement,
      isDirty,
      hasForm,
      setDirty,
      guard,
      release,
    ],
  );

  // E19: the question is asked inside the layer that owns the form (OverlaySheet renders this
  // as the last child of its dialog), never as a centred dialog over it.
  const promptElement = (
    <InlineConfirm
      body={discard.body}
      confirmLabel={discard.confirmLabel}
      isOpen={prompt}
      title={discard.title}
      tone={discard.tone}
      onCancel={() => {
        setPrompt(false);
        if (dirtyRef.current) pending.current = null;
      }}
      onConfirm={() => {
        dirtyRef.current = false;
        setDirtyState(false);
        setPrompt(false);
        const run = pending.current;
        pending.current = null;
        // Let the prompt leave before the sheet starts its own exit.
        setTimeout(() => run?.(), 0);
      }}
    />
  );

  /** A reopened layer starts clean. */
  const reset = useCallback(() => {
    released.current = false;
  }, []);

  return { layer, promptElement, promptOpen: prompt, reset };
}

export function LayerProvider({ layer, children }: { layer: OverlayLayer; children: ReactNode }) {
  return <LayerContext.Provider value={layer}>{children}</LayerContext.Provider>;
}
