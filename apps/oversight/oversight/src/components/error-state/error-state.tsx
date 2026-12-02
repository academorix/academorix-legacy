/*
 * Oversight's inline error (apps/academorix/docs/src/internal/standards/ui.md 5g.7 "States every
 * data view has"). The look is the shared kit's `ErrorNote` (`@academorix/console-kit`, ACA-1292);
 * this reads the failure the way every screen here does (`functions/error-view.function.ts`): a
 * record outside the official's reach is "not found", a missing capability "no access"; a refusal
 * for a recent proof opens the step-up sheet; a rate limit counts the server's wait down
 * (`useRetryAfter`). A cancelled call draws nothing. It is also the `ErrorState` Oversight lends
 * the kit's list parts (`components/academies-switch/console-kit-text.tsx`).
 */
import { ErrorNote } from "@academorix/console-kit";

import { useRetryAfter } from "@/components/retry-after/retry-after";
import { openStepUp } from "@/components/step-up/step-up";
import { errorCategoryOf, errorViewOf, type ErrorCategory } from "@/functions/error-view.function";

export type { ErrorCategory };

/** The category a failure is drawn as (kept for the screens that class an error themselves). */
export const classifyError = errorCategoryOf;

/**
 * The error state of a read that failed.
 *
 * @param props.error - the failure as the client threw it
 * @param props.onRetry - the same read again, when the failure allows it
 * @param props.compact - inside a panel or a drawer section: start-aligned, no tall padding
 */
export function ErrorState({
  error,
  onRetry,
  compact = false,
}: {
  error: unknown;
  onRetry?: () => void;
  compact?: boolean;
}) {
  const wait = useRetryAfter(error);
  const view = errorViewOf(error);
  // A cancelled call (the screen left, a sheet closed) is not a failure: nothing to say.
  if (!view) return null;
  return (
    <ErrorNote
      compact={compact}
      view={view}
      wait={{ waiting: wait.waiting, counting: wait.state === "counting", clock: wait.clock }}
      onRetry={onRetry}
      onStepUp={() => openStepUp()}
    />
  );
}
