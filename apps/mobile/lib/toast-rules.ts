/*
 * How long a phone toast stays (docs/standards/ui.md 5g.8 "Feedback"): the same rule as the web `notify`,
 * so a toast stays as long on a phone as it does in the console. Success and info 4 s, warning 6 s, a
 * toast with an action 8 s, danger and loading until they are closed ('persistent' in heroui-native). A
 * caller that passes its own `duration` keeps it.
 *
 * The platform-free values (times, counts) are meant to move to `@academorix/ui/feedback` once that
 * package lands on development (ACA-1961); until then they live here, plain values with no React.
 */
export type FeedbackKind = "success" | "info" | "warning" | "danger";

/** How long a toast stays, in ms; danger and loading stay until they are closed. */
export const FEEDBACK_MS = { success: 4000, info: 4000, warning: 6000, withAction: 8000 } as const;

/** At most this many toasts show at once: three on the web, two on the phone. */
export const FEEDBACK_MAX_VISIBLE = { web: 3, phone: 2 } as const;

/** The duration for a kind (0 = stays): danger never leaves by itself; an action makes it 8 s. */
export function feedbackDuration(
  kind: FeedbackKind | "loading",
  opts: { hasAction?: boolean; scale?: number } = {},
): number {
  if (kind === "danger" || kind === "loading") return 0;
  const base = opts.hasAction ? FEEDBACK_MS.withAction : FEEDBACK_MS[kind];
  return Math.round(base * Math.max(1, opts.scale ?? 1));
}

export type ToastDuration = number | "persistent";

const KIND: Record<string, FeedbackKind> = {
  default: "info",
  accent: "info",
  success: "success",
  warning: "warning",
  danger: "danger",
};

/** The heroui-native duration for a toast variant: a number of ms, or 'persistent' for danger. */
export function toastDuration(
  variant: string | undefined,
  opts: { hasAction?: boolean; scale?: number } = {},
): ToastDuration {
  const ms = feedbackDuration(KIND[variant ?? "default"] ?? "info", opts);
  return ms === 0 ? "persistent" : ms;
}

export interface RuledOptions {
  variant?: string;
  actionLabel?: string;
  duration?: ToastDuration;
}

/** The options with the rule's `duration` filled in when the caller gave none; a string is left alone. */
export function withToastRules<T extends string | RuledOptions>(options: T, scale = 1): T {
  if (typeof options === "string") return options;
  const o: RuledOptions = options;
  if (o.duration !== undefined) return options;
  const duration = toastDuration(o.variant, { hasAction: Boolean(o.actionLabel), scale });
  return { ...(options as RuledOptions), duration } as T;
}
