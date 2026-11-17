import { Sheet } from "@heroui-pro/react/sheet";
import { clsx } from "clsx";
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import { shouldAskOnEscape } from "./escape-model";
import { LayerProvider, useLayerController, useOptionalOverlayLayer } from "./layer";
import {
  BOTTOM_SNAP_POINTS,
  OVERLAY_WIDTH,
  useOverlayPlacement,
  type OverlayPlacementOptions,
  type OverlaySize,
} from "./sizes";
import { StackedOverlayProvider } from "./stacked-context";
import { holdOverlayGate, releaseOverlayGate } from "./transition-gate";

/*
 * The one overlay primitive every drawer in the console is built from — a HeroUI Pro
 * Sheet (not forked, not the base Drawer). It owns:
 *   - size + responsive placement (the inline end ≥ 900px; bottom sheet with snap points below),
 *   - nesting (the DrawerStack): inside another layer it mounts as `Sheet.NestedRoot`, so
 *     the parent recedes — scaled back by the Sheet, shadowed, dimmed and inert here. Esc and
 *     the backdrop close the top layer only; Cancel/Back returns to the layer below,
 *   - the animated close (through `Sheet.Close`, which also releases the parent),
 *   - the unsaved-changes guard (a dirty layer isn't dismissable by backdrop, drag or
 *     Esc — those ask first),
 *   - sequencing: its enter/exit animation holds the transition gate, and `onExited`
 *     fires only after the exit animation,
 *   - focus: returns to whatever opened it.
 */

/** The Sheet's transition (TRANSITIONS.DURATION = 0.5s) plus a frame. */
const EXIT_MS = 520;

/** Captures Sheet's own animated close (`closeSheet`) so code can call it. */
function CloseBridge({
  onPress,
  capture,
}: {
  onPress?: () => void;
  capture: (fn: (() => void) | undefined) => void;
}) {
  useEffect(() => {
    capture(onPress);
    return () => capture(undefined);
  }, [onPress, capture]);
  return null;
}

function CloseBridgeSlot({ capture }: { capture: (fn: (() => void) | undefined) => void }) {
  // Sheet.Close clones its child with `onPress = closeSheet`.
  return (
    <Sheet.Close>
      {cloneElement(<CloseBridge capture={capture} />) as ReactElement<{ onPress?: () => void }>}
    </Sheet.Close>
  );
}

export interface OverlaySheetProps {
  isOpen: boolean;
  /** Called with false once a close has been decided (the exit animation then plays). */
  onOpenChange: (open: boolean) => void;
  /** After the exit animation — navigate away / unmount here. */
  onExited?: () => void;
  size?: OverlaySize;
  /**
   * `"bottom"` makes this a bottom sheet at any width (a work surface's panels, rule W10);
   * `"auto"` (default) slides in from the inline end from 900 px and rises from the bottom below.
   */
  placement?: OverlayPlacementOptions["placement"];
  /** Viewport width in px below which the sheet rises from the bottom (default 900; work surfaces: 1000). */
  sheetBelow?: OverlayPlacementOptions["sheetBelow"];
  /** Accessible name when the content has no Sheet.Heading. */
  ariaLabel?: string;
  children: ReactNode;
}

export function OverlaySheet({
  isOpen,
  onOpenChange,
  onExited,
  size = "md",
  placement: placementProp,
  sheetBelow,
  ariaLabel,
  children,
}: OverlaySheetProps) {
  const id = useId();
  const parent = useOptionalOverlayLayer();
  const nested = parent !== null && parent.presentation === "overlay";
  const depth = (nested ? parent.depth : 0) + 1;
  const placement = useOverlayPlacement({ placement: placementProp, sheetBelow });
  const bottom = placement === "bottom";
  const full = size === "full";

  const sheetClose = useRef<(() => void) | undefined>(undefined);
  const captureClose = useCallback((fn: (() => void) | undefined) => {
    sheetClose.current = fn;
  }, []);
  /** True while a close started inside the Sheet (its own animated close path). */
  const closingViaSheet = useRef(false);

  const close = useCallback(() => {
    closingViaSheet.current = true;
    if (sheetClose.current) sheetClose.current();
    else onOpenChange(false);
  }, [onOpenChange]);

  const { layer, promptElement, promptOpen, reset } = useLayerController({
    id,
    depth,
    presentation: "overlay",
    size,
    placement,
    close,
  });

  // The element that had focus when the layer opened gets it back after the exit.
  const opener = useRef<HTMLElement | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  const finishExit = useCallback(() => {
    exitTimer.current = null;
    releaseOverlayGate(id);
    const el = opener.current;
    opener.current = null;
    onExitedRef.current?.();
    requestAnimationFrame(() => {
      if (el?.isConnected && (document.activeElement === document.body || !document.activeElement))
        el.focus();
    });
  }, [id]);

  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen === wasOpen.current) return;
    wasOpen.current = isOpen;
    holdOverlayGate(id);
    if (isOpen) {
      reset();
      closingViaSheet.current = false;
      if (exitTimer.current) clearTimeout(exitTimer.current);
      exitTimer.current = null;
      if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
      return;
    }
    // Closed from outside (a parent's state) rather than through the Sheet: still release
    // the parent layer a nested sheet pushed back.
    if (!closingViaSheet.current && nested) sheetClose.current?.();
    closingViaSheet.current = false;
    // The exit animation runs TRANSITIONS.DURATION (0.5s); finish after it, however the
    // close started (the Sheet reports onAnimationEnd only for its own closes).
    exitTimer.current = setTimeout(finishExit, EXIT_MS);
  }, [isOpen, id, reset, nested, finishExit]);
  useEffect(
    () => () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
      releaseOverlayGate(id);
    },
    [id],
  );

  const onAnimationEnd = (open: boolean) => {
    if (open) releaseOverlayGate(id);
  };

  // A stacked child is open: this layer recedes.
  const [stackedOpen, setStackedOpen] = useState(false);

  const [snap, setSnap] = useState<number | string | null>(1);
  useEffect(() => {
    if (isOpen) setSnap(1);
  }, [isOpen]);

  // E19: Escape on a dirty layer asks instead of doing nothing. A window listener (not a handler
  // on the dialog) so it works wherever focus is, including the dialog itself or the body. Only
  // the top layer listens (a layer below a stacked one is inert), and Escape inside an open
  // picker (combobox list, menu) closes that picker, not the layer.
  const { isDirty } = layer;
  const requestClose = layer.requestClose;
  // Focus inside the dialog: react-aria's overlay Escape shortcut stops the event before it
  // reaches the window, so the content wrapper's own handler (below) catches it first. This window
  // listener covers focus on the body.
  const escapeAsks = isOpen && isDirty && !stackedOpen && !promptOpen;
  const onDialogKeyDown = (e: {
    key: string;
    target: EventTarget;
    preventDefault(): void;
    stopPropagation(): void;
  }) => {
    if (!shouldAskOnEscape(escapeAsks, e.key, e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    requestClose();
  };
  useEffect(() => {
    if (!escapeAsks) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || !shouldAskOnEscape(true, e.key, e.target)) return;
      e.preventDefault();
      requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [escapeAsks, requestClose]);

  const Root = nested ? Sheet.NestedRoot : Sheet;
  const width = full ? undefined : OVERLAY_WIDTH[size];
  // Lower levels peek out ~24px per level behind a stacked layer.
  const peek = 24 * depth;

  return (
    <Root
      isDismissable={!layer.isDirty}
      // Floating panel (≈ HeroUI v2 `sm:data-[placement=right]:m-2 rounded-medium`): every
      // side placement is detached — 8px (0.5rem) inset from the viewport edges and the
      // brand radius (`--radius` × 2) on all corners. Bottom sheets stay full-width with
      // rounded top corners. Stacked layers keep their per-depth peek offset (width below).
      isDetached={!bottom}
      isOpen={isOpen}
      placement={placement}
      {...(bottom
        ? {
            snapPoints: [...BOTTOM_SNAP_POINTS],
            activeSnapPoint: snap,
            onActiveSnapPointChange: setSnap,
          }
        : {})}
      onAnimationEnd={onAnimationEnd}
      onOpenChange={(open) => {
        if (open) return;
        closingViaSheet.current = true;
        onOpenChange(false);
      }}
    >
      <Sheet.Backdrop variant={nested ? "transparent" : "opaque"}>
        <Sheet.Content
          className={clsx(bottom ? "w-full" : "h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)]")}
          data-overlay-floating={bottom ? undefined : ""}
          style={
            bottom
              ? undefined
              : {
                  width: full
                    ? "calc(100vw - 1rem)"
                    : `min(${width}px, calc(100vw - ${peek}px - 1rem))`,
                }
          }
        >
          <Sheet.Dialog
            aria-label={ariaLabel}
            className={clsx(
              "flex h-full flex-col shadow-overlay transition-[filter,opacity] duration-500",
              // A layer below the active one: dimmed, not interactive (spec 056 §10).
              stackedOpen && "pointer-events-none opacity-70 brightness-[.86] saturate-[.8]",
            )}
            inert={stackedOpen || undefined}
            data-overlay-depth={depth}
            data-overlay-size={size}
          >
            <div className="relative flex min-h-0 flex-1 flex-col">
              {/* The content goes inert behind the in-drawer confirmation (E19). */}
              <div
                className="flex min-h-0 flex-1 flex-col"
                inert={promptOpen || undefined}
                onKeyDown={onDialogKeyDown}
              >
                {bottom ? <Sheet.Handle /> : null}
                <CloseBridgeSlot capture={captureClose} />
                <LayerProvider layer={layer}>
                  <StackedOverlayProvider depth={depth} onAnyOpenChange={setStackedOpen}>
                    {children}
                  </StackedOverlayProvider>
                </LayerProvider>
              </div>
              {promptElement}
            </div>
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Root>
  );
}
