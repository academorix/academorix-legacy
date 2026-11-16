// Local copy: to be replaced by the shared UI kit after launch (see apps/console/src/components/platform/error-state.tsx)
import { isApiError, isCancelled, isNetworkError } from "@academorix/oversight-api";
import { authRefusalOf } from "@/lib/auth-errors";
import { openStepUp } from "@/components/step-up";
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

import { useI18n } from "@/lib/i18n";

/*
 * Inline error (docs/standards/ui.md 5g.7 "States every data view has"): says what failed, why,
 * and offers the one useful next step. Classed by the error the server sent: a record outside
 * the official's reach is "not found" (the same as one that does not exist), a missing
 * capability is "no access" and says who can see it; neither offers a retry that cannot help.
 * A cancelled call (`CancelledError`) draws nothing.
 */

export type ErrorCategory =
  | "validation"
  | "permission"
  | "network"
  | "conflict"
  | "server"
  | "not_found"
  | "expired"
  | "unavailable"
  /** `principal_not_allowed` / `authority_principal_required`: a plain not-found that says nothing of why. */
  | "not_available"
  /** The authority asks for a second factor and this session has none yet. */
  | "second_factor";

export function classifyError(error: unknown): ErrorCategory {
  // The typed network error (an `unavailable` of kind network) and a bare TypeError from fetch are
  // the same thing here and in the retry policy (`isRetryableError`).
  if (isNetworkError(error)) return "network";
  if (!isApiError(error)) return "server";
  const refusal = authRefusalOf(error);
  if (refusal === "not_available") return "not_available";
  if (refusal === "second_factor_required" || refusal === "step_up_required")
    return "second_factor";
  switch (error.code) {
    case "permission_denied":
      return "permission";
    case "not_found":
      return "not_found";
    case "unauthenticated":
      return "expired";
    case "invalid_argument":
      return "validation";
    case "failed_precondition":
    case "aborted":
      return "conflict";
    case "unavailable":
    case "resource_exhausted":
      return "unavailable";
    default:
      return "server";
  }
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
  not_available: Lock,
  second_factor: Lock,
};

/** What the state offers: try the same read again, load the page again, or nothing. */
const ACTION: Record<ErrorCategory, "retry" | "reload" | "none"> = {
  validation: "none",
  permission: "none",
  network: "retry",
  conflict: "reload",
  server: "retry",
  not_found: "none",
  expired: "reload",
  unavailable: "retry",
  not_available: "none",
  second_factor: "none",
};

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
  // A cancelled call (the screen left, a sheet closed) is not a failure: nothing to say.
  if (isCancelled(error)) return null;
  const category = classifyError(error);
  const Icon = ICON[category];
  const action = ACTION[category];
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
        className={
          category === "unavailable" ||
          category === "not_found" ||
          category === "permission" ||
          category === "not_available" ||
          category === "second_factor"
            ? "size-6 text-muted"
            : "size-6 text-danger"
        }
      />
      <p className="font-semibold">{t(`oversight.kit.error.${category}.title`)}</p>
      <p className="max-w-sm text-sm text-muted">{t(`oversight.kit.error.${category}.body`)}</p>
      {isApiError(error) && error.requestId ? (
        <p className="text-xs text-muted">
          {t("oversight.kit.error.requestId")}: <span dir="ltr">{error.requestId}</span>
        </p>
      ) : null}
      {category === "second_factor" ? (
        <Button size="sm" variant="primary" onPress={() => openStepUp()}>
          {t("oversight.auth.stepUp.open")}
        </Button>
      ) : action === "retry" && onRetry ? (
        <Button size="sm" variant="secondary" onPress={onRetry}>
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("oversight.state.error.retry")}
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
