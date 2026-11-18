import { toast } from "@heroui/react";

import { failureBus } from "@/lib/failure-bus";

/*
 * The one place the app raises a toast (ui.md §3: toasts go through `notify`). Screens pass a
 * catalogue message; nothing else imports `toast`.
 *
 * `FailureHost` speaks first for what every screen says the same way (no connection, wait and try
 * again, "Already done") and hushes the toasts for a moment: the screen's own toast for the same
 * press would only contradict it ("Saved" after "Already done", "That did not work" after "No
 * connection"), so it stays quiet. A toast for anything else is never held back.
 */
export const notify = {
  success: (message: string) => {
    if (failureBus.isHushed("success")) return;
    toast.success(message);
  },
  error: (message: string) => {
    if (failureBus.isHushed("error")) return;
    toast.danger(message);
  },
  info: (message: string) => toast.info(message),
  /** A toast that stays until it is answered, with one button (a new version is ready: Reload). */
  action: (message: string, button: { label: string; onPress: () => void }, description?: string) =>
    toast.info(message, {
      description,
      actionProps: { children: button.label, onPress: button.onPress },
      timeout: 0,
    }),
  /** Keeps the screens' own toasts of this kind quiet for a moment (the app has just spoken). */
  quiet: (kind: "error" | "info") => failureBus.hush(kind === "error" ? "error" : "success"),
  /** The app's own announcements (`FailureHost`): never hushed, and they hush the screen's. */
  announce: (message: string, kind: "error" | "info") => {
    notify.quiet(kind);
    if (kind === "error") toast.danger(message);
    else toast.info(message);
  },
};
