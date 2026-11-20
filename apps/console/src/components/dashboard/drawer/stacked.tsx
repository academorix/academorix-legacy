import { useEffect, type ReactNode } from "react";

import { OverlaySheet } from "./overlay-sheet";
import { canOpenLayer, MAX_STACK_DEPTH } from "./drawer-model";
import type { OverlaySize } from "./sizes";
import { useStackedOverlay } from "./stacked-context";

/*
 * Stacked layers (≈ Medusa's StackedDrawer / StackedFocusModal): declared inside a route
 * drawer or focus sheet, opened by id through `useStackedOverlay().setIsOpen(id, true)`,
 * rendered as `Sheet.NestedRoot` so the host recedes. The host keeps its own state — a
 * half-filled parent form is untouched while a stacked "Add guardian" is open.
 * Max depth 3 (route layer + two stacked) with two visible: the third opens as a full page
 * (OverlaySheet applies it); a fourth is refused. On a phone (R1-15) two are deep at most: the third
 * replaces the second, full screen, with a Back button (`replacesSecond` in drawer-model). Each open layer has an address (`?layer=`,
 * see stacked-context).
 */

interface StackedProps {
  /** Unique among the stacked layers of the same host. */
  id: string;
  size?: OverlaySize;
  ariaLabel?: string;
  onExited?: () => void;
  children: ReactNode;
}

function Stacked({
  id,
  size,
  ariaLabel,
  onExited,
  children,
}: StackedProps & { size: OverlaySize }) {
  const { register, unregister, getIsOpen, setIsOpen, depth } = useStackedOverlay();
  useEffect(() => {
    register(id);
    return () => unregister(id);
  }, [id, register, unregister]);

  if (!canOpenLayer(depth + 1)) {
    if (import.meta.env.DEV)
      console.error(`StackedDrawer "${id}": overlays stack at most ${MAX_STACK_DEPTH} deep.`);
    return null;
  }
  return (
    <OverlaySheet
      ariaLabel={ariaLabel}
      isOpen={getIsOpen(id)}
      size={size}
      onExited={onExited}
      onOpenChange={(open) => setIsOpen(id, open)}
    >
      {children}
    </OverlaySheet>
  );
}

/** A drawer stacked over the current overlay. Default size `md`. */
export function StackedDrawer({ size = "md", ...rest }: StackedProps) {
  return <Stacked size={size} {...rest} />;
}

/** A full-screen focus sheet stacked over the current overlay. */
export function StackedFocusSheet(props: Omit<StackedProps, "size">) {
  return <Stacked size="full" {...props} />;
}

/**
 * The DrawerStack (spec 056 §10): Athlete → Guardian → Edit guardian. Declare a layer inside
 * any drawer, open it by id with `DrawerStack.use().setIsOpen(id, true)`. The layers below
 * stay visible — scaled, shadowed, dimmed, inert; Esc / backdrop / Cancel close the top layer
 * only (a dirty one asks first) and return to the layer beneath.
 */
export const DrawerStack = {
  Drawer: StackedDrawer,
  FocusSheet: StackedFocusSheet,
  use: useStackedOverlay,
};
