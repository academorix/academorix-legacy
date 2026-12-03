import { ChevronLeft } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { Sheet } from "@heroui-pro/react/sheet";
import { clsx } from "clsx";
import {
  cloneElement,
  createContext,
  useContext,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";

import { useT } from "@/components/i18n/i18n";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { useMediaQuery } from "../crud/use-media-query";
import { DrawerSizingContext, type DrawerSizing } from "./drawer-head";
import {
  closesOnBracket,
  FULL_SCREEN_INSET,
  layerSize,
  phoneRestPoints,
  replacesSecond,
  STACK_STEP_BACK,
} from "./drawer-model";
import { shouldAskOnEscape } from "./escape-model";
import { LayerProvider, useLayerController, useOptionalOverlayLayer } from "./layer";
import { ResizeHandle } from "./resize-handle";
import {
  BOTTOM_SNAP_POINTS,
  OVERLAY_WIDTH,
  useOverlayPlacement,
  usePhone,
  type OverlayPlacementOptions,
  type OverlaySize,
} from "./sizes";
import { StackedOverlayProvider } from "./stacked-context";
import { holdOverlayGate, releaseOverlayGate } from "./transition-gate";
import { useDrawerWidth } from "./use-drawer-width";
import { useLatest } from "@/hooks/use-latest";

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
 *   - focus: returns to whatever opened it,
 *   - the scrim (R1-39, "overlays dim the page"): 55% dark with a 6px blur, solid under reduced
 *     transparency; ONE scrim for the whole stack (a stacked layer has a transparent backdrop and
 *     the lower layer steps back); the page behind is inert and Escape / close / scrim close,
 *   - the stack rule: three layers at most, two visible, the third opens as a full page,
 *   - resize + memory: a side drawer is dragged between snaps (560 / 760 / 1040), or set from the
 *     head's width menu (Narrow / Standard / Wide / Full screen, ACA-3773), remembered per `kind`,
 *   - ⌘[ / Ctrl+[ closes the top layer (a dirty one asks first); ⌘↵ runs its primary (ResourceDrawer),
 *   - the live preview pane (`preview`): a second panel on the page side of the drawer, no scrim
 *     between the two, so the page's dimmed backdrop starts after the pair,
 *   - the page presentation (`presentation="page"`, R1-116): the same route drawn as a page.
 */

/** The page colour at 55% with a 6 px blur; solid under reduced transparency (ui.md "overlays dim the page"). */
const SCRIM =
  "bg-background/55 backdrop-blur-[6px] " +
  "[@media(prefers-reduced-transparency:reduce)]:bg-background " +
  "[@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none";

/**
 * A stacked layer tells the layer below how wide it is, so the one behind can keep its 16 px step
 * back showing beside it at any width (ui.md "Stacked drawer", board DrawerSystem: the drawer
 * underneath steps back 16 px on its inner side and 12 px at the top and the bottom, and dims).
 */
const ChildWidthContext = createContext<((width: number | null) => void) | null>(null);

/** The Sheet's transition (TRANSITIONS.DURATION = 0.5s) plus a frame. */
const EXIT_MS = 520;

/**
 * ⌘[ / Ctrl+[ closes the top layer (board DrawerSystem). Mounted only while its layer is open, so a
 * declared-but-closed stacked layer never claims the key from the one beneath; the latest mounted
 * (the top layer) wins, and a covered layer's binding is off.
 */
function CloseLayerShortcut({ enabled, onClose }: { enabled: boolean; onClose: () => void }) {
  useShortcut(SHORTCUTS.closeLayer, onClose, enabled);
  return null;
}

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
  /** Accessible name when the content has no Sheet.Heading. */
  ariaLabel?: string;
  /** What this drawer is ("athlete"): its resized width is remembered under it. */
  kind?: string;
  /** A live preview beside the drawer (side placement only; phones do not show it). */
  preview?: ReactNode;
  /** Width of the preview pane in px. */
  previewWidth?: number;
  /** "page": the same content drawn as a page (no scrim, not resizable). */
  presentation?: "overlay" | "page";
  /** "bottom": a bottom sheet at any width (a work surface's panels, W10). */
  placement?: OverlayPlacementOptions["placement"];
  /** The viewport width in px below which the sheet rises from the bottom (default 900). */
  sheetBelow?: number;
  children: ReactNode;
}

export function OverlaySheet({
  isOpen,
  onOpenChange,
  onExited,
  size: askedSize = "md",
  ariaLabel,
  kind,
  preview,
  previewWidth = 480,
  presentation = "overlay",
  placement: askedPlacement,
  sheetBelow,
  children,
}: OverlaySheetProps) {
  const id = useId();
  const parent = useOptionalOverlayLayer();
  const nested = parent !== null && parent.presentation === "overlay";
  const depth = (nested ? parent.depth : 0) + 1;
  const placement = useOverlayPlacement({ placement: askedPlacement, sheetBelow });
  const bottom = placement === "bottom";
  const phone = usePhone();
  const page = presentation === "page";
  // The third layer opens as a full page; a page is as wide as the window.
  const size = page ? "full" : layerSize(depth, askedSize);
  const full = size === "full";
  const resizable = !bottom && !full && !page;
  const drawerWidth = useDrawerWidth(kind, size === "full" ? "md" : size);
  // Full screen chosen from the width menu: the window less 12 px each side, no drag edge.
  const chosenFull = resizable && drawerWidth.isFull;
  const wide = useMediaQuery("(min-width: 1024px)");
  const t = useT();
  const showPreview = Boolean(preview) && wide && !bottom && !full && !page && !chosenFull;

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
    presentation,
    size,
    placement,
    close,
  });

  // The element that had focus when the layer opened gets it back after the exit.
  const opener = useRef<HTMLElement | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onExitedRef = useLatest(onExited);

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
  }, [onExitedRef, id]);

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
  // The width of the stacked layer above, while it is open (side drawers only).
  const [childWidth, setChildWidth] = useState<number | null>(null);
  const reportWidth = useContext(ChildWidthContext);

  // Phones (R1-15): peek, half, full; a form (or a focus sheet) rests only at full. A layer that
  // replaces the second (the third deep) carries Back.
  const fullHeight = layer.hasForm || full;
  const restPoints = phone ? phoneRestPoints(fullHeight) : BOTTOM_SNAP_POINTS;
  const replacing = phone && bottom && !page && replacesSecond(depth);

  const [snap, setSnap] = useState<number | string | null>(1);
  // Each opening starts at the first snap point (adjusted while rendering, not in an effect).
  const [snapOpen, setSnapOpen] = useState(isOpen);
  if (snapOpen !== isOpen) {
    setSnapOpen(isOpen);
    if (isOpen) setSnap(1);
  }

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
  const width = full ? undefined : resizable ? drawerWidth.width : OVERLAY_WIDTH[size];
  const total = (width ?? 0) + (showPreview ? previewWidth : 0);
  // Lower levels peek out by their 16 px step back per level behind a stacked layer.
  const peek = STACK_STEP_BACK.inline * depth;
  const side = !bottom && !page;
  const ownWidth = full || chosenFull ? null : total;
  useEffect(() => {
    if (!reportWidth || !nested || !side || !isOpen) return;
    reportWidth(ownWidth);
    return () => reportWidth(null);
  }, [reportWidth, nested, side, isOpen, ownWidth]);
  // Covered by a stacked layer: never narrower than it, so the 16 px step back stays visible.
  const coveredWidth = stackedOpen && childWidth ? Math.max(total, childWidth) : total;
  // +1 when docked to the right (the step back moves toward the left), -1 when docked left.
  const dir = placement === "left" ? -1 : 1;
  const back = stackedOpen && side;
  // The head's width menu, for a layer the person can resize.
  const sizing = useMemo<DrawerSizing | null>(
    () =>
      resizable
        ? { choice: drawerWidth.choice, choices: drawerWidth.choices, choose: drawerWidth.choose }
        : null,
    [resizable, drawerWidth.choice, drawerWidth.choices, drawerWidth.choose],
  );
  const bracketCloses = closesOnBracket({
    isOpen,
    covered: stackedOpen,
    presentation,
    asking: promptOpen,
  });

  return (
    <Root
      isDismissable={!layer.isDirty && !page}
      // Floating panel (≈ HeroUI v2 `sm:data-[placement=right]:m-2 rounded-medium`): every
      // side placement is detached — 8px (0.5rem) inset from the viewport edges and the
      // brand radius (`--radius` × 2) on all corners. Bottom sheets stay full-width with
      // rounded top corners. Stacked layers keep their per-depth peek offset (width below).
      isDetached={!bottom && !page}
      isOpen={isOpen}
      placement={placement}
      {...(bottom
        ? {
            snapPoints: [...restPoints],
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
      <Sheet.Backdrop
        className={page ? "bg-background" : nested ? undefined : SCRIM}
        variant={nested ? "transparent" : "opaque"}
      >
        <Sheet.Content
          className={clsx(
            bottom
              ? "w-full"
              : page
                ? "h-dvh w-screen max-w-none"
                : "h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)]",
            // The layer behind steps back (board DrawerSystem): 16 px out past the top layer's
            // inner side and 12 px in at the top and the bottom. It replaces the Sheet's own nested
            // push. Reduced motion keeps the offset and drops only the movement.
            // The transition stays on every side layer (not only while covered), so the layer
            // behind also eases forward again while the top layer slides out.
            side &&
              "motion-safe:[transition-property:transform,translate,scale,height]! motion-safe:duration-500 " +
                "motion-safe:ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:[transition:none]!",
            back &&
              "[transform:none]! translate-x-[calc(var(--drawer-step-inline)*-1*var(--drawer-dir))] " +
                "translate-y-[var(--drawer-step-block)] h-[calc(100dvh-1rem-2*var(--drawer-step-block))]!",
          )}
          data-overlay-floating={bottom || page ? undefined : ""}
          style={
            bottom
              ? undefined
              : page
                ? undefined
                : ({
                    width: full
                      ? "calc(100vw - 1rem)"
                      : chosenFull
                        ? `calc(100vw - ${FULL_SCREEN_INSET * 2}px)`
                        : `min(${coveredWidth}px, calc(100vw - ${peek}px - 1rem))`,
                    "--drawer-dir": dir,
                    "--drawer-step-inline": `${STACK_STEP_BACK.inline}px`,
                    "--drawer-step-block": `${STACK_STEP_BACK.block}px`,
                    transformOrigin: placement === "left" ? "right center" : "left center",
                  } as CSSProperties)
          }
        >
          <Sheet.Dialog
            aria-label={ariaLabel}
            className={clsx(
              "flex h-full flex-row shadow-overlay transition-[filter] duration-500 motion-reduce:transition-none",
              page && "shadow-none",
              // The stacked layer on top: a floating shadow on its page-facing edge (black mix, dark
              // in light and dark themes alike; never --foreground, which is chalk in dark), so it
              // never meets the drawer behind at a hard seam.
              nested &&
                side &&
                !stackedOpen &&
                "[box-shadow:var(--overlay-shadow),calc(-1rem*var(--drawer-dir))_0_2.5rem_-0.75rem_color-mix(in_oklab,black_35%,transparent)]",
              // A layer below the active one: dimmed (never see-through, so the scrim behind does
              // not wash it white), not interactive (spec 056 §10).
              stackedOpen && "pointer-events-none brightness-[.9]",
            )}
            inert={stackedOpen || undefined}
            data-overlay-depth={depth}
            data-overlay-size={size}
            data-overlay-presentation={presentation}
          >
            {showPreview ? (
              <aside
                aria-label={t("console.drawer.preview")}
                className="flex min-w-0 flex-1 flex-col overflow-y-auto border-e border-separator bg-surface"
                data-slot="drawer-preview"
              >
                {preview}
              </aside>
            ) : null}
            <div
              className={clsx("relative flex min-h-0 min-w-0 flex-col", !showPreview && "flex-1")}
              style={showPreview ? { width: `${width}px`, flexShrink: 0 } : undefined}
            >
              {resizable && !stackedOpen && !chosenFull ? (
                <ResizeHandle
                  fallback={drawerWidth.fallback}
                  side={placement === "left" ? "left" : "right"}
                  width={drawerWidth.width}
                  onCommit={drawerWidth.commit}
                  onPreview={drawerWidth.preview}
                />
              ) : null}
              {/* The content goes inert behind the in-drawer confirmation (E19). */}
              <div
                className={clsx(
                  "flex min-h-0 flex-1 flex-col",
                  // Phones: no sideways scroll, and the home indicator never covers the footer.
                  bottom && "max-sm:overflow-x-hidden pb-[env(safe-area-inset-bottom)]",
                )}
                inert={promptOpen || undefined}
                onKeyDown={onDialogKeyDown}
              >
                {bottom ? <Sheet.Handle /> : null}
                {replacing ? (
                  <div className="flex shrink-0 items-center px-2 pb-1">
                    <Button
                      className="h-11 gap-1 px-2 type-small font-medium"
                      data-testid="drawer-phone-back"
                      variant="ghost"
                      onPress={layer.requestClose}
                    >
                      <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                      {t("console.drawer.back")}
                    </Button>
                  </div>
                ) : null}
                <CloseBridgeSlot capture={captureClose} />
                {isOpen && !page ? (
                  <CloseLayerShortcut enabled={bracketCloses} onClose={layer.requestClose} />
                ) : null}
                <LayerProvider layer={layer}>
                  <StackedOverlayProvider depth={depth} onAnyOpenChange={setStackedOpen}>
                    <ChildWidthContext.Provider value={side ? setChildWidth : null}>
                      <DrawerSizingContext.Provider value={sizing}>
                        {children}
                      </DrawerSizingContext.Provider>
                    </ChildWidthContext.Provider>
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
