// Local copy: to be replaced by the shared UI kit after launch (see apps/academorix/console/src/components/platform/error-state.tsx)
import { openStepUp } from "@/components/step-up/step-up";
import { useRetryAfter } from "@/components/retry-after/retry-after";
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

import { errorCategoryOf, errorViewOf, type ErrorCategory } from "@/functions/error-view.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Inline error (apps/academorix/help/src/internal/standards/ui.md 5g.7 "States every data view has"): says what failed, why,
 * and offers the one useful next step. Classed by the error the server sent (`lib/error-view.ts`,
 * the one reading every screen shares): a record outside the official's reach is "not found" (the
 * same as one that does not exist), a missing capability is "no access" and says who can see it;
 * neither offers a retry that cannot help. A refusal for a recent proof opens the step-up sheet. A
 * rate limit counts the server's wait down and offers the retry when it ends. The server's request
 * id is printed so support can find the call. A cancelled call draws nothing.
 */

export type { ErrorCategory };

/** The category a failure is drawn as (kept for the screens that class an error themselves). */
export const classifyError = errorCategoryOf;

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

export function ErrorState({
  error,
  onRetry,
  compact = false,
}: {
  error: unknown;
  onRetry?: () => void;
  /** Inside a panel or a drawer section: start-aligned, no tall padding. */
  compact?: boolean;
}) {
  const { t } = useI18n();
  const wait = useRetryAfter(error);
  const view = errorViewOf(error);
  // A cancelled call (the screen left, a sheet closed) is not a failure: nothing to say.
  if (!view) return null;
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
      <p className="font-semibold">{t(`oversight.kit.error.${category}.title`)}</p>
      <p className="max-w-sm text-sm text-muted">{t(`oversight.kit.error.${category}.body`)}</p>
      {view.requestId ? (
        <p className="text-xs text-muted">
          {t("oversight.kit.error.requestId")}: <span dir="ltr">{view.requestId}</span>
        </p>
      ) : null}
      {action === "step_up" ? (
        <Button size="sm" variant="primary" onPress={() => openStepUp()}>
          {t("oversight.auth.stepUp.open")}
        </Button>
      ) : (action === "retry" || action === "wait") && onRetry ? (
        // A wait the server named is counted down; the retry is offered when it ends, never before.
        <Button isDisabled={wait.waiting} size="sm" variant="secondary" onPress={onRetry}>
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {wait.waiting && wait.state === "counting"
            ? t("oversight.kit.error.retryIn", { time: wait.clock })
            : t("oversight.state.error.retry")}
        </Button>
      ) : action === "reload" ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={() => (onRetry ? onRetry() : window.location.reload())}
        >
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("oversight.kit.error.reload")}
        </Button>
      ) : null}
    </div>
  );
}
