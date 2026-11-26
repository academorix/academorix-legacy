/*
 * The rules of a confirmation (ui.md "Confirming", ACA-2037): for what cannot be undone or touches other
 * people. Cancel is flat and takes the focus first (so Enter never confirms by accident); the confirm button
 * repeats the verb ("Revoke link", never "OK"); a dangerous confirm is the one red key on its ledge, a plain
 * one the neutral secondary; outside press and Escape do not close it (the alert-dialog default); while the
 * work runs both buttons wait and the confirm cannot be pressed twice; if the work throws the dialog stays
 * open and the caller shows the error (its mutation hook already toasts the `ApiError`).
 */
export type ConfirmTone = "danger" | "default";

export function confirmLook(tone: ConfirmTone | undefined): {
  iconStatus: "danger" | "accent";
  confirmVariant: "danger" | "secondary";
} {
  return tone === "default"
    ? { iconStatus: "accent", confirmVariant: "secondary" }
    : { iconStatus: "danger", confirmVariant: "danger" };
}

/** A confirm that ends in an error stays open; one that ends well closes. */
export type ConfirmOutcome = "closed" | "stayed";

export async function runConfirm(
  work: () => void | Promise<unknown>,
  hooks: { onBusy: (busy: boolean) => void; onDone: () => void },
): Promise<ConfirmOutcome> {
  hooks.onBusy(true);
  try {
    await work();
  } catch {
    return "stayed";
  } finally {
    hooks.onBusy(false);
  }
  hooks.onDone();
  return "closed";
}
