import { CircleCheck, CircleExclamation, CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import { Toast, toast, type ToastProviderProps } from "@heroui/react";
import type { ReactNode } from "react";

import {
  FEEDBACK_MAX_VISIBLE,
  FEEDBACK_MS,
  feedbackDuration,
  type FeedbackDurations,
  type FeedbackKind,
  type FeedbackSettings,
} from "../feedback";

/*
 * ONE `notify` for the console, Ops and Oversight (owner OK, lead decisions as drawn; docs/standards/ui.md
 * "Feedback"). It is HeroUI's own toast, styled once by `feedback.css`, with the rules in one place:
 *
 *   durations   success and info 4 s; warning 6 s; a toast with an action 8 s; DANGER STAYS until closed;
 *               loading stays; hover or focus pauses (the library). `scale` doubles them for the person's
 *               "Keep messages on screen longer" setting (a default set by Ops).
 *   icons       the same icon as a notice (`indicator`), one per status; info is neutral, never lime
 *   action      one flat secondary button (never the ledge); Undo is an action whose label says what it undoes
 *   promise     OUR OWN: HeroUI's `toast.promise` settles an error after 4 s; ours keeps the danger toast
 *   place       bottom centre on the web (`NotifyRegion`), 460 px, at most 3 at once; the phone has its own
 *               (top, 2 at once) in apps/mobile
 *   a11y        the library announces a toast as an alert; ONLY danger is meant to interrupt (ui.md)
 *   words       the caller's, always: nothing here writes a sentence
 */
export type NotifyKind = FeedbackKind;

/** How long a toast stays, in ms; 0 = until it is closed. */
export const NOTIFY_MS = FEEDBACK_MS;
export const NOTIFY_MAX_VISIBLE = FEEDBACK_MAX_VISIBLE.web;
export const NOTIFY_WIDTH = 460;

/** The duration for a kind (0 = stays): danger never leaves by itself; an action makes it 8 s. */
export const notifyDuration = feedbackDuration;

/*
 * The live settings (Ops' platform times and the person's "keep messages longer"), set once by the app
 * from the Settings Service entries (`feedbackSettingsFrom` in `@academorix/ui/feedback`); until then the
 * built-in defaults hold, so a toast never waits for a read. A caller's own `scale` or `timeout` still wins.
 */
let live: { ms: Readonly<FeedbackDurations>; scale: number } = { ms: FEEDBACK_MS, scale: 1 };

export function configureNotify(settings: FeedbackSettings): void {
  live = { ms: { ...settings.ms }, scale: Math.max(1, settings.scale) };
}

const ICON: Record<NotifyKind, ReactNode> = {
  success: <CircleCheck className="size-4" />,
  info: <CircleInfo className="size-4" />,
  warning: <TriangleExclamation className="size-4" />,
  danger: <CircleExclamation className="size-4" />,
};

export interface NotifyAction {
  label: string;
  onPress: () => void;
}
export interface NotifyOptions {
  description?: ReactNode;
  action?: NotifyAction;
  /** The person's "keep messages longer" multiplier (1 by default). */
  scale?: number;
  /** Replaces the status icon (the Academorix AI mark). */
  indicator?: ReactNode;
  /** Keep it open until closed, whatever its kind. */
  stay?: boolean;
  /** Overrides the rule (ms; 0 = until closed). Use sparingly; the rule is the standard. */
  timeout?: number;
}

function show(kind: NotifyKind, title: ReactNode, o: NotifyOptions = {}): string {
  const variant = kind === "info" ? "default" : kind;
  const timeout =
    o.timeout ??
    (o.stay
      ? 0
      : notifyDuration(kind, {
          hasAction: Boolean(o.action),
          scale: o.scale ?? live.scale,
          ms: live.ms,
        }));
  return toast(title, {
    variant,
    timeout,
    indicator: o.indicator ?? ICON[kind],
    ...(o.description ? { description: o.description } : {}),
    ...(o.action
      ? {
          actionProps: {
            children: o.action.label,
            onPress: o.action.onPress,
            variant: "secondary",
            size: "sm",
          },
        }
      : {}),
  });
}

export const notify = {
  success: (title: ReactNode, o?: NotifyOptions) => show("success", title, o),
  info: (title: ReactNode, o?: NotifyOptions) => show("info", title, o),
  warning: (title: ReactNode, o?: NotifyOptions) => show("warning", title, o),
  danger: (title: ReactNode, o?: NotifyOptions) => show("danger", title, o),
  /** Close one toast, or all of them. */
  close: (id?: string) => (id ? toast.close(id) : toast.clear()),
  /**
   * A toast for work in progress: it says what is happening, then the SAME place shows the result:
   * success for 4 s, or a danger toast that STAYS (HeroUI's own `toast.promise` would let it leave after
   * 4 s). Resolves to the promise's value; rejects with its error after showing it.
   */
  async promise<T>(
    work: Promise<T> | (() => Promise<T>),
    words: {
      loading: ReactNode;
      success: ReactNode | ((value: T) => ReactNode);
      error: ReactNode | ((error: unknown) => ReactNode);
    },
    o: { scale?: number } = {},
  ): Promise<T> {
    const id = toast(words.loading, { variant: "default", isLoading: true, timeout: 0 });
    try {
      const value = await (typeof work === "function" ? work() : work);
      toast.close(id);
      show(
        "success",
        typeof words.success === "function" ? words.success(value) : words.success,
        o,
      );
      return value;
    } catch (error) {
      toast.close(id);
      show("danger", typeof words.error === "function" ? words.error(error) : words.error);
      throw error;
    }
  },
};

/** The toast region: bottom centre, 460 px, three at most. Mount once per app, in place of `Toast.Provider`. */
export function NotifyRegion(
  props: Omit<ToastProviderProps, "placement" | "maxVisibleToasts" | "width">,
) {
  return (
    <Toast.Provider
      maxVisibleToasts={NOTIFY_MAX_VISIBLE}
      placement="bottom"
      width={NOTIFY_WIDTH}
      {...props}
    />
  );
}
