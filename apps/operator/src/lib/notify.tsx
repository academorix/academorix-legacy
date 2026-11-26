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
 * Ops' one toast helper (docs/standards/ui.md 5g.8): screens call `notify`, never HeroUI's `toast`.
 * The durations and place are the shared ones (`feedback.ts`); each kind carries its icon so the
 * status is never colour alone; the words are always the caller's catalogue text.
 */
export interface NotifyOptions {
  description?: ReactNode;
  /** One action button ("Undo", "Reload", "View"); its label says what it does. */
  action?: { label: string; onPress: () => void };
}

const ICON: Record<FeedbackKind, ReactNode> = {
  success: <CircleCheck aria-hidden className="size-4" />,
  info: <CircleInfo aria-hidden className="size-4" />,
  warning: <TriangleExclamation aria-hidden className="size-4" />,
  danger: <CircleExclamation aria-hidden className="size-4" />,
};

function show(kind: FeedbackKind, message: ReactNode, o: NotifyOptions = {}): string {
  return toast(message, {
    variant: kind === "info" ? "default" : kind,
    timeout: feedbackTimeout(kind, { hasAction: Boolean(o.action) }),
    indicator: ICON[kind],
    ...(o.description ? { description: o.description } : {}),
    ...(o.action
      ? {
          actionProps: {
            children: o.action.label,
            onPress: o.action.onPress,
            variant: "secondary" as const,
            size: "sm" as const,
          },
        }
      : {}),
  });
}

export const notify = {
  success: (message: ReactNode, o?: NotifyOptions) => show("success", message, o),
  info: (message: ReactNode, o?: NotifyOptions) => show("info", message, o),
  warning: (message: ReactNode, o?: NotifyOptions) => show("warning", message, o),
  danger: (message: ReactNode, o?: NotifyOptions) => show("danger", message, o),
  close: (id: string) => toast.close(id),
};

/** The toast region: bottom centre, three at most. Mounted once, in place of `Toast.Provider`. */
export function NotifyRegion() {
  return <Toast.Provider maxVisibleToasts={FEEDBACK_MAX_VISIBLE} placement={FEEDBACK_PLACEMENT} />;
}
