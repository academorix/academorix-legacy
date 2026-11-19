/*
 * The rules of a confirmation (ui.md "Feedback", Confirmation): for what cannot be undone or touches other
 * people. Cancel is flat and takes the focus first (so Enter never confirms by accident); the confirm
 * button repeats the verb ("Revoke link", never "OK"); a dangerous confirm is the one red key on its ledge,
 * a plain one is the neutral secondary; the page behind is dimmed, outside press and Escape do not close it
 * (the library's alert-dialog default), and while the work runs the button waits and cannot be pressed twice.
 */
export type ConfirmTone = "danger" | "neutral";

export function confirmLook(tone: ConfirmTone): {
  iconStatus: "danger" | "accent";
  confirmVariant: "danger" | "secondary";
} {
  return tone === "danger"
    ? { iconStatus: "danger", confirmVariant: "danger" }
    : { iconStatus: "accent", confirmVariant: "secondary" };
}

/** A confirm that ends in an error stays open (the caller shows the error); one that ends well closes. */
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
