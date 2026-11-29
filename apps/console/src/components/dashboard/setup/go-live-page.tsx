import { useGoLive, useReadiness } from "@academorix/api/react";
import type { ReadinessStep } from "@academorix/api";
import { CircleCheckFill, Circle, Clock, Lock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/components/i18n/i18n";

import { ErrorNote, FormSkeleton } from "../ui";
import { ReadinessByArea } from "@/components/dashboard/sandbox/readiness-by-area";

import { HeldInvitesCard } from "./held-invites-card";

/*
 * /setup/go-live (feedback #49): every setup step with its state and where to finish it, and the
 * Go live button. The server computes all of it (`GET /tenancy/readiness`) and refuses Go live
 * while a required step is open (`POST /tenancy/go-live`); the button is disabled with the reason.
 * Family invites held while not live are counted here and can be sent early (V6).
 */

export const StepIcon = ({ step }: { step: ReadinessStep }) =>
  step.state === "done" ? (
    <CircleCheckFill aria-hidden className="size-5 shrink-0 text-success" />
  ) : step.state === "in_progress" ? (
    <Clock aria-hidden className="size-5 shrink-0 text-warning-text" />
  ) : step.state === "blocked" ? (
    <Lock aria-hidden className="size-5 shrink-0 text-muted" />
  ) : (
    <Circle aria-hidden className="size-5 shrink-0 text-muted" />
  );

export function GoLivePage() {
  const { t } = useI18n();
  const readiness = useReadiness();
  const goLive = useGoLive();

  if (readiness.isPending) return <FormSkeleton label={t("console.setup.loading")} rows={6} />;
  if (readiness.isError)
    return <ErrorNote error={readiness.error} onRetry={() => void readiness.refetch()} />;
  const r = readiness.data;
  const open = r.steps.filter((s) => s.required && s.state !== "done").length;

  const press = async () => {
    try {
      await goLive.mutateAsync(undefined);
      notify.success(t("console.setup.live.done"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-5 px-4 py-6 sm:px-6">
      <title>{t("console.setup.page.title")}</title>
      <header className="space-y-1">
        <h1 className="type-h2">{t("console.setup.page.title")}</h1>
        <p className="type-small text-muted">
          {r.live ? t("console.setup.page.live") : t("console.setup.page.description")}
        </p>
      </header>

      {/* V6: family invites held until go-live, with "Send invites now". */}
      <HeldInvitesCard />

      {/* The steps grouped by area, each with its state in words and the way to finish it (R1-46). */}
      <ReadinessByArea />

      {r.live ? null : (
        <div className="space-y-2">
          <Button
            aria-describedby="go-live-reason"
            isDisabled={!r.canGoLive}
            isPending={goLive.isPending}
            variant="primary"
            onPress={() => void press()}
          >
            {t("console.setup.live.action")}
          </Button>
          <p className="type-small text-muted" id="go-live-reason">
            {r.canGoLive
              ? t("console.setup.live.ready")
              : t("console.setup.live.blocked", { count: open })}
          </p>
        </div>
      )}
    </div>
  );
}
