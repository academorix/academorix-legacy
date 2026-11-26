import { CircleCheck, CircleExclamation, CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import { Toast, toast } from "@heroui/react";
import type { ReactNode } from "react";

import {
  FEEDBACK_MAX_VISIBLE,
  FEEDBACK_PLACEMENT,
  feedbackTimeout,
  type FeedbackKind,
} from "./feedback";

/*
 * The one place the app raises a toast (ui.md §3: toasts go through `notify`). Screens pass a
 * catalogue message; nothing else imports `toast`. The durations (a failure stays until it is
 * closed), the region and the look are the shared ones of Ops and the console (ui.md "Feedback",
 * `feedback.ts`); each kind carries its icon so the status is never colour alone.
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
  success: (message: string) => show("success", message),
  error: (message: string) => show("danger", message),
  info: (message: string) => show("info", message),
};

/** The toast region: bottom centre, three at most. Mounted once, in place of `Toast.Provider`. */
export function NotifyRegion() {
  return <Toast.Provider maxVisibleToasts={FEEDBACK_MAX_VISIBLE} placement={FEEDBACK_PLACEMENT} />;
}
