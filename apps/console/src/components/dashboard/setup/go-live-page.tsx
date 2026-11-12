import { useGoLive, useReadiness } from "@academorix/api/react";
import type { ReadinessStep } from "@academorix/api";
import { ArrowRight, CircleCheckFill, Circle, Clock, Lock } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { clsx } from "clsx";
import { Link } from "react-router";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import { ErrorNote, FormSkeleton } from "../ui";
import { HeldInvitesCard } from "./held-invites-card";
import { useStepCopy } from "./step-copy";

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
  const copy = useStepCopy();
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

      <Card className="p-0">
        <ul className="divide-y divide-separator">
          {r.steps.map((s) => {
            const c = copy(s);
            return (
              <li key={s.id}>
                <Link
                  className="group flex items-center gap-3 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  to={s.link}
                >
                  <StepIcon step={s} />
                  <span className="min-w-0 flex-1">
                    <span
                      className={clsx(
                        "flex flex-wrap items-center gap-2 font-semibold",
                        s.state === "done" && "text-muted",
                      )}
                    >
                      {c.title}
                      {s.required ? null : (
                        <span className="type-caption rounded-full bg-surface-secondary px-2 py-0.5 font-normal text-muted">
                          {t("console.setup.optional")}
                        </span>
                      )}
                    </span>
                    <span className="type-small block text-muted">{c.hint}</span>
                    <span className="sr-only">{c.state}</span>
                  </span>
                  <span className="type-caption shrink-0 text-muted">{c.state}</span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>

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
