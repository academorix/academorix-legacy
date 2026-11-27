/**
 * ACA-2188: Escape closes the Assistant drawer even when focus fell to the page body.
 *
 * A clean drawer closes on Escape through react-aria's dialog handler, which only hears keys
 * pressed inside the dialog. When the reply finishes on a slow machine the element that held
 * focus can be replaced, focus drops to `<body>`, and Escape then did nothing: the panel stayed
 * open. The panel adds a window listener that closes it in exactly that case.
 *
 * True only for an unhandled Escape whose target is the body (or nothing), while the Assistant's
 * dialog is the top one (a stacked drawer above it, its settings gear, keeps its own Escape).
 */
export function escapeFellToPage(input: {
  key: string;
  defaultPrevented: boolean;
  /** The event's target is `document.body` or there is no target element. */
  targetIsPage: boolean;
  /** The Assistant's dialog is the last open dialog in the document. */
  panelOnTop: boolean;
}): boolean {
  return (
    input.key === "Escape" && !input.defaultPrevented && input.targetIsPage && input.panelOnTop
  );
}
