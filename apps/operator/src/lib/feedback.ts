/*
 * The shared feedback rules for Ops toasts (docs/standards/ui.md 5g.8 "Feedback", the console's
 * `components/platform/notify.ts`): success and info stay 4 s, warning 6 s, a toast with an action
 * 8 s, danger STAYS until it is closed; bottom centre, three at most. Pure, so the runner can test it;
 * `notify.tsx` hands it to HeroUI's toast queue and `theming/roles.css` gives the one look.
 */
export type FeedbackKind = "success" | "info" | "warning" | "danger";

/** How long a toast stays, in ms; 0 = until it is closed. */
export const FEEDBACK_MS = { success: 4000, info: 4000, warning: 6000, withAction: 8000 } as const;
export const FEEDBACK_MAX_VISIBLE = 3;
export const FEEDBACK_PLACEMENT = "bottom" as const;

/** The duration for a kind (0 = stays): danger never leaves by itself; an action makes it 8 s. */
export function feedbackTimeout(kind: FeedbackKind, opts: { hasAction?: boolean } = {}): number {
  if (kind === "danger") return 0;
  return opts.hasAction ? FEEDBACK_MS.withAction : FEEDBACK_MS[kind];
}
