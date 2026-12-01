/**
 * ACA-2188: is a modal overlay open? The console's self-opening dialogs (a section's first-visit
 * story, "What's new", the welcome tour) ask this before they open, so they never land on top of
 * a drawer the person is using.
 *
 * Checking only `[role="dialog"][aria-modal="true"]` missed every drawer: HeroUI Pro's Sheet (the
 * Assistant and every OverlaySheet), HeroUI's Modal, Drawer and AlertDialog render a react-aria
 * Dialog without `aria-modal`. "What's new" then opened over the Assistant a moment after its
 * reply, took focus and made the drawer inert, and the next Escape closed "What's new" instead of
 * the Assistant (assistant.test.ts:92). The data-slot names are the libraries' own, present only
 * while the overlay is mounted.
 */
export const MODAL_OVERLAY_SELECTOR = [
  '[role="dialog"][aria-modal="true"]',
  '[role="alertdialog"]',
  '[role="dialog"][data-slot="sheet-dialog"]',
  '[role="dialog"][data-slot="modal-dialog"]',
  '[role="dialog"][data-slot="drawer-dialog"]',
  '[data-slot="alert-dialog-dialog"]',
].join(", ");

/** True while any modal overlay (drawer, sheet, modal, alert) is open in `root`. */
export function modalOverlayOpen(
  root: Pick<ParentNode, "querySelector"> | null = typeof document === "undefined"
    ? null
    : document,
): boolean {
  return root?.querySelector(MODAL_OVERLAY_SELECTOR) != null;
}
