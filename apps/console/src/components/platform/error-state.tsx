import {
  ArrowRotateLeft,
  CircleExclamation,
  Clock,
  Gear,
  Lock,
  Magnifier,
  PlugConnection,
  ShieldCheck,
  TriangleExclamation,
  CloudSlash,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useNavigate } from "react-router";

import { SpotIllustration, type SpotName } from "@/components/dashboard/spot-illustration";
import { useT } from "@/components/i18n/i18n";

import { openSecurityPrompt } from "./security-prompt";
import {
  ACTION,
  classifyError,
  isSecondFactorRequired,
  serverMessage,
  unavailableService,
  type ErrorCategory,
} from "./errors";

/*
 * Inline error (spec 051 D10): says what failed, why, and offers the one useful next step —
 * retry, reload (someone changed it), sign in again, or open the integration's settings.
 */

const ICON: Record<ErrorCategory, typeof CircleExclamation> = {
  validation: CircleExclamation,
  permission: Lock,
  network: CloudSlash,
  conflict: ArrowRotateLeft,
  server: TriangleExclamation,
  not_found: Magnifier,
  expired: Clock,
  integration: PlugConnection,
  unavailable: Clock,
};

export function ErrorState({
  error,
  onRetry,
  settingsHref = "/settings",
  compact = false,
  illustration,
}: {
  error: unknown;
  onRetry?: () => void;
  /** Where "Open settings" goes for an integration failure. */
  settingsHref?: string;
  compact?: boolean;
  /**
   * The brand drawing above the message when the error takes the place of the whole page
   * (`PageState`; ui.md, "Full-page states always carry a brand illustration"). Never compact.
   */
  illustration?: SpotName;
}) {
  const t = useT();
  const navigate = useNavigate();
  // Row 20.7: payouts and exports need a passkey or two-step verification on the account. Say
  // so and offer the enrolment prompt; closing it refetches whatever was refused.
  if (isSecondFactorRequired(error))
    return (
      <div
        className={
          compact
            ? "flex flex-col items-start gap-2 py-3"
            : "flex flex-col items-center justify-center gap-3 px-4 py-10 text-center"
        }
        data-error-category="second_factor"
        data-testid="second-factor-required"
        role="alert"
      >
        {illustration && !compact ? (
          <SpotIllustration
            className="pointer-events-none mx-auto max-w-[200px] select-none"
            name="security"
          />
        ) : (
          <ShieldCheck aria-hidden className="size-6 text-warning" />
        )}
        <p className="font-semibold">{t("console.error.secondFactor.title")}</p>
        <p className="type-small max-w-sm text-muted">{t("console.error.secondFactor.body")}</p>
        <Button size="sm" variant="primary" onPress={openSecurityPrompt}>
          {t("console.error.secondFactor.setUp")}
        </Button>
      </div>
    );
  const category = classifyError(error);
  const Icon = ICON[category];
  const action = ACTION[category];
  const own = serverMessage(error, category);
  const service = unavailableService(error);
  const body = service
    ? t.dynamic(`console.error.unavailable.${service}`, own ?? "")
    : (own ?? t.dynamic(`console.error.${category}.body`, ""));
  return (
    <div
      className={
        compact
          ? "flex flex-col items-start gap-2 py-3"
          : "flex flex-col items-center justify-center gap-3 px-4 py-10 text-center"
      }
      data-error-category={category}
      data-testid={category === "unavailable" ? "not-available" : "error-note"}
      role="alert"
    >
      {illustration && !compact ? (
        <SpotIllustration
          className="pointer-events-none mx-auto max-w-[200px] select-none"
          name={illustration}
        />
      ) : (
        <Icon
          aria-hidden
          className={category === "unavailable" ? "size-6 text-muted" : "size-6 text-danger"}
        />
      )}
      <p className="font-semibold">{t.dynamic(`console.error.${category}.title`, category)}</p>
      {body ? <p className="type-small max-w-sm text-muted">{body}</p> : null}
      {action === "retry" && onRetry ? (
        <Button size="sm" variant="secondary" onPress={onRetry}>
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("console.state.retry")}
        </Button>
      ) : action === "reload" ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={() => (onRetry ? onRetry() : window.location.reload())}
        >
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("console.error.reload")}
        </Button>
      ) : action === "signIn" ? (
        <Button size="sm" variant="secondary" onPress={() => void navigate("/session-expired")}>
          {t("console.error.signIn")}
        </Button>
      ) : action === "settings" ? (
        <Button size="sm" variant="secondary" onPress={() => void navigate(settingsHref)}>
          <Gear aria-hidden className="size-4" />
          {t("console.error.openSettings")}
        </Button>
      ) : null}
    </div>
  );
}
