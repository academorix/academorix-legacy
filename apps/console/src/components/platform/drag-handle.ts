/** Shared states of every drag handle: hover, theme focus ring, grabbing, lifted. */
export const DRAG_HANDLE_STATES =
  "cursor-grab touch-none rounded-control text-muted outline-none hover:bg-default hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus active:cursor-grabbing";
/** Added to the handle while its row is being dragged. */
export const DRAG_HANDLE_DRAGGING = "cursor-grabbing bg-default text-foreground";
/** Added to the row while dragged: the lifted look. */
export const DRAG_ROW_LIFTED = "relative z-10 shadow-overlay";
