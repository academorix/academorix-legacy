import { CircleCheck, CircleExclamation, CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import { Toast, toast } from "@heroui/react";
import type { ReactNode } from "react";

import { failureBus } from "@/functions/failure-bus.function";

import {
  FEEDBACK_MAX_VISIBLE,
  FEEDBACK_PLACEMENT,
  feedbackTimeout,
  type FeedbackKind,
} from "../../functions/feedback.function";

/*
 * The one place the app raises a toast (ui.md §3: toasts go through `notify`). Screens pass a
 * catalogue message; nothing else imports `toast`. The durations (a failure stays until it is
 * closed), the region and the look are the shared ones of Ops and the console (ui.md "Feedback",
 * `feedback.ts`); each kind carries its icon so the status is never colour alone.
 *
 * `FailureHost` speaks first for what every screen says the same way (no connection, wait and try
 * again, "Already done") and hushes the toasts for a moment: the screen's own toast for the same
 * press would only contradict it ("Saved" after "Already done", "That did not work" after "No
 * connection"), so it stays quiet. A toast for anything else is never held back.
 */
const ICON: Record<FeedbackKind, ReactNode> = {
  success: <CircleCheck aria-hidden className="size-4" />,
  info: <CircleInfo aria-hidden className="size-4" />,
  warning: <TriangleExclamation aria-hidden className="size-4" />,
  danger: <CircleExclamation aria-hidden className="size-4" />,
};

function show(kind: FeedbackKind, message: string): string {
  return toast(message, {
    variant: kind === "info" ? "default" : kind,
    timeout: feedbackTimeout(kind),
    indicator: ICON[kind],
  });
}

export const notify = {
  success: (message: string) => {
    if (failureBus.isHushed("success")) return;
    show("success", message);
  },
  error: (message: string) => {
    if (failureBus.isHushed("error")) return;
    show("danger", message);
  },
  info: (message: string) => {
    show("info", message);
  },
  /** A toast that stays until it is answered, with one button (a new version is ready: Reload). */
  action: (message: string, button: { label: string; onPress: () => void }, description?: string) =>
    toast(message, {
      variant: "default",
      description,
      actionProps: { children: button.label, onPress: button.onPress },
      timeout: 0,
      indicator: ICON.info,
    }),
  /** Keeps the screens' own toasts of this kind quiet for a moment (the app has just spoken). */
  quiet: (kind: "error" | "info") => failureBus.hush(kind === "error" ? "error" : "success"),
  /** The app's own announcements (`FailureHost`): never hushed, and they hush the screen's. */
  announce: (message: string, kind: "error" | "info") => {
    notify.quiet(kind);
    show(kind === "error" ? "danger" : "info", message);
  },
};

/** The toast region: bottom centre, three at most. Mounted once, in place of `Toast.Provider`. */
export function NotifyRegion() {
  return <Toast.Provider maxVisibleToasts={FEEDBACK_MAX_VISIBLE} placement={FEEDBACK_PLACEMENT} />;
}
