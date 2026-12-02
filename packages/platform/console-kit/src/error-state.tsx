/*
 * The look of an inline error (apps/academorix/docs/src/internal/standards/ui.md 5g.7 "States every
 * data view has"): what failed, why, and the one useful next step. The app reads its own failure
 * into an `ErrorStateView` (its category, the action that can help, the server's request id) and
 * hands the wait the server named; this only draws. A record outside the person's reach reads as
 * "not found", a missing capability as "no access", and neither offers a retry that cannot help.
 * A refusal for a recent proof offers the app's step-up; a rate limit offers the retry only when
 * the wait ends. Moved from apps/oversight/oversight/src/components/kit-console/error-state.tsx
 * (ACA-1292); Oversight's `components/error-state/error-state.tsx` reads the error and wraps this.
 */
import {
  ArrowRotateLeft,
  CircleExclamation,
  Clock,
  CloudSlash,
  Lock,
  Magnifier,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { useKitText } from "./kit-text";

/** What kind of failure an error state draws. */
export type ErrorCategory =
  | "validation"
  | "permission"
  | "network"
  | "conflict"
  | "server"
  | "not_found"
  | "expired"
  | "unavailable"
  /** Too many calls; the server may have said how long to wait. */
  | "rate_limited"
  /** A plain not-found that says nothing of why. */
  | "not_available"
  /** A second factor or a recent proof is asked for, and this session has none yet. */
  | "second_factor";

/** What the state offers: the same read again, the page again, the step-up, a wait, or nothing. */
export type ErrorAction = "retry" | "reload" | "step_up" | "wait" | "none";

/** A failure as the app read it. */
export interface ErrorStateView {
  category: ErrorCategory;
  action: ErrorAction;
  /** The server's reference for the call, for support to find it. */
  requestId?: string;
}

/** The wait the server named, as the app counts it down. */
export interface ErrorStateWait {
  /** The retry must not be offered yet. */
  waiting: boolean;
  /** The wait is counting down (its clock is shown on the button). */
  counting: boolean;
  /** What is left, `m:ss` or `h:mm:ss`. */
  clock: string;
}

const ICON: Record<ErrorCategory, typeof CircleExclamation> = {
  validation: CircleExclamation,
  permission: Lock,
  network: CloudSlash,
  conflict: ArrowRotateLeft,
  server: TriangleExclamation,
  not_found: Magnifier,
  expired: Clock,
  unavailable: Clock,
  rate_limited: Clock,
  not_available: Lock,
  second_factor: Lock,
};

/** Categories that are the way things are, not a fault: drawn quiet, not in the danger colour. */
const QUIET: readonly ErrorCategory[] = [
  "unavailable",
  "rate_limited",
  "not_found",
  "permission",
  "not_available",
  "second_factor",
];

/** No wait: the retry is offered at once. */
const NO_WAIT: ErrorStateWait = { waiting: false, counting: false, clock: "" };

/**
 * An inline error state.
 *
 * @param props.view - the failure as the app read it
 * @param props.wait - the wait the server named (none when absent)
 * @param props.onRetry - the same read again; without it a "reload" action reloads the page
 * @param props.onStepUp - opens the app's step-up for a `step_up` action
 * @param props.compact - inside a panel or a drawer section: start-aligned, no tall padding
 */
export function ErrorNote({
  view,
  wait = NO_WAIT,
  onRetry,
  onStepUp,
  compact = false,
}: {
  view: ErrorStateView;
  wait?: ErrorStateWait;
  onRetry?: () => void;
  onStepUp?: () => void;
  compact?: boolean;
}) {
  const text = useKitText();
  const { category, action } = view;
  const Icon = ICON[category];
  return (
    <div
      className={
        compact
          ? "flex flex-col items-start gap-2 py-3"
          : "flex flex-col items-center justify-center gap-3 px-4 py-10 text-center"
      }
      data-error-category={category}
      data-testid="error-note"
      role="alert"
    >
      <Icon
        aria-hidden
        className={QUIET.includes(category) ? "size-6 text-muted" : "size-6 text-danger"}
      />
      <p className="font-semibold">{text.errorTitle(category)}</p>
      <p className="max-w-sm text-sm text-muted">{text.errorBody(category)}</p>
      {view.requestId ? (
        <p className="text-xs text-muted">
          {text.errorRequestId}: <span dir="ltr">{view.requestId}</span>
        </p>
      ) : null}
      {action === "step_up" && onStepUp ? (
        <Button size="sm" variant="primary" onPress={onStepUp}>
          {text.errorStepUp}
        </Button>
      ) : (action === "retry" || action === "wait") && onRetry ? (
        // A wait the server named is counted down; the retry is offered when it ends, never before.
        <Button isDisabled={wait.waiting} size="sm" variant="secondary" onPress={onRetry}>
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {wait.waiting && wait.counting ? text.errorRetryIn(wait.clock) : text.retry}
        </Button>
      ) : action === "reload" ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={() => (onRetry ? onRetry() : window.location.reload())}
        >
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {text.errorReload}
        </Button>
      ) : null}
    </div>
  );
}
