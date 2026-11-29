import type { AcademyPlanView, ReadinessStep } from "@academorix/api";
import {
  signupKeys,
  useAcademyPlan,
  useDismissals,
  useOnboardingSummary,
  useReadiness,
} from "@academorix/api/react";
import { roleCan } from "@academorix/iam";
import { ArrowRight, Circle, CircleCheckFill, Clock, Lock, Xmark } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

import { useStepCopy } from "../setup/step-copy";
import { checklistRead, type FirstRunCard } from "../studio/first-run-model";

import { ImportYourData } from "./import-your-data";
import { FillMeter } from "@/components/platform/fill-meter";

/*
 * "Get your academy set up" — the first-run checklist on the owner's dashboard. Shown for a
 * self-served academy (an Academorix plan of `trialing`, or right after sign-up: `?welcome=1`);
 * the demo academy (provisioned by us, no plan record) is left uncluttered. Every step, its
 * three states (Not started · In progress · Done) and the place that finishes it come from the
 * server (`GET /tenancy/readiness`, feedback #49 / #53) — the same answer the Go live page uses —
 * so sample data and unsent invites never tick a step. Only the personal notifications step is
 * the person's own (`useOnboardingSummary`). Dismissible per academy, remembered for the person
 * on every device (`ui.dismissals`).
 *
 * A first-run card (`first-run-model.ts`): the plan, the dismissal and the readiness read that
 * decide it are waited for with the dashboard's body, and whether it is there is decided once, so
 * it never pops in after the page painted (a slower answer shows on the next visit).
 */

/** The readiness steps this card shows; the rest live on the Go live page. */
const SHOWN: ReadinessStep["id"][] = ["team", "coach", "athletes", "families", "payments"];

export function useOnboardingChecklistCard(): FirstRunCard {
  const { me } = useConsoleSession();
  const [params] = useSearchParams();
  const welcome = params.get("welcome") === "1";
  const tenantId = me?.activeTenantId ?? "";
  const canManage = roleCan(me?.consoleRole ?? null, "settings.tenant.edit");
  const plan = useAcademyPlan(canManage);
  const dismissals = useDismissals();
  const readiness = useReadiness(canManage);
  return {
    id: "onboarding-checklist",
    read: checklistRead({
      canManage,
      tenantId,
      welcome,
      planStatus: plan.data?.status,
      planSettled: plan.status !== "pending",
      dismissalsReady: dismissals.ready,
      dismissed: dismissals.isDismissed(`onboarding:${tenantId}`),
      readiness: Boolean(readiness.data),
      readinessSettled: readiness.status !== "pending",
    }),
    render: () => <OnboardingChecklist />,
  };
}

function OnboardingChecklist() {
  const { me } = useConsoleSession();
  const [params] = useSearchParams();
  const welcome = params.get("welcome") === "1";
  const tenantId = me?.activeTenantId ?? "";
  const canManage = roleCan(me?.consoleRole ?? null, "settings.tenant.edit");
  const plan = useAcademyPlan(canManage);
  const dismissals = useDismissals();
  const dismissId = `onboarding:${tenantId}`;

  // Usage moves with every athlete / staff write elsewhere in the console: re-read on arrival.
  const qc = useQueryClient();
  useEffect(() => {
    if (canManage) void qc.invalidateQueries({ queryKey: signupKeys.plan });
  }, [qc, canManage]);

  // Painted only once these answered (the card's read rule); after that it leaves only when the
  // person dismisses it. A self-served academy is on its 15-day trial (sales-provisioned ones have
  // no plan record).
  if (!canManage || !tenantId || dismissals.isDismissed(dismissId)) return null;
  return (
    <Checklist
      plan={plan.data ?? null}
      welcome={welcome}
      onDismiss={() => void dismissals.dismiss(dismissId)}
    />
  );
}

function Checklist({
  plan,
  welcome,
  onDismiss,
}: {
  plan: AcademyPlanView | null;
  welcome: boolean;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const copy = useStepCopy();
  const readiness = useReadiness();
  const summary = useOnboardingSummary();

  if (!readiness.data) return null; // no half-ticked list while the server's answer loads

  const limits = plan?.limits;
  const usage = plan?.usage;
  const steps = readiness.data.steps.filter((s) => SHOWN.includes(s.id));
  const personalDone = summary.data?.personal.status === "complete";
  const doneCount = steps.filter((s) => s.state === "done").length + (personalDone ? 1 : 0);
  const total = steps.length + 1;

  return (
    <Card className="space-y-4 p-5" data-testid="onboarding-checklist">
      <section aria-labelledby="onboarding-title" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="type-h3" id="onboarding-title">
              {welcome ? t("console.onboarding.welcome") : t("console.onboarding.title")}
            </h2>
            <p className="type-small text-muted tabular-nums">
              {t("console.onboarding.progress", { done: doneCount, total })}
            </p>
          </div>
          <Button
            isIconOnly
            aria-label={t("console.onboarding.dismiss")}
            size="sm"
            variant="ghost"
            onPress={onDismiss}
          >
            <Xmark aria-hidden className="size-4" />
          </Button>
        </div>

        <FillMeter
          label={t("console.onboarding.title")}
          max={total}
          value={doneCount}
          valueText={t("console.onboarding.progress", { done: doneCount, total })}
        />

        <ul className="divide-y divide-separator">
          {steps.map((step) => {
            const c = copy(step);
            return (
              <Row
                key={step.id}
                done={step.state === "done"}
                hint={
                  step.id === "athletes" &&
                  step.state !== "done" &&
                  limits?.athletes != null &&
                  usage?.athletes != null
                    ? t("console.onboarding.athletesUsage", {
                        used: usage.athletes,
                        max: limits.athletes,
                        plan: plan?.name ?? "",
                      })
                    : c.hint
                }
                state={step.state}
                stateLabel={c.state}
                title={c.title}
                to={step.link}
              />
            );
          })}
          {/* Moved out of the founder's onboarding (one journey, owner asks 2026-10-17). */}
          <Row
            done={personalDone}
            hint={t("console.onboarding.notificationsHint")}
            state={personalDone ? "done" : "not_started"}
            stateLabel={
              personalDone ? t("console.onboarding.doneState") : t("console.onboarding.todoState")
            }
            title={t("console.onboarding.notifications")}
            to="/onboarding/personal"
          />
        </ul>

        {/* One entry for every import (S2): they are otherwise behind each list's own button. */}
        <ImportYourData className="rounded-surface border border-separator bg-surface p-3" />

        {limits ? (
          <p className="type-small text-muted">
            {t("console.onboarding.planSummary", {
              plan: plan?.name ?? "",
              athletes: limits.athletes ?? 0,
              branches: limits.branches ?? 0,
              staff: limits.staffLogins ?? 0,
            })}{" "}
            <Link className="text-link underline-offset-4 hover:underline" to="/settings/plan">
              {t("console.plan.limit.seePlans")}
            </Link>
          </p>
        ) : null}
        {!readiness.data.live ? (
          <Link
            className="type-small block text-link underline-offset-4 hover:underline"
            to="/setup/go-live"
          >
            {t("console.setup.checklist.link")}
          </Link>
        ) : null}
      </section>
    </Card>
  );
}

function Row({
  title,
  hint,
  to,
  state,
  stateLabel,
  done,
}: {
  title: string;
  hint: string;
  to: string;
  state: ReadinessStep["state"];
  stateLabel: string;
  done: boolean;
}) {
  return (
    <li>
      <Link
        className="group flex items-center gap-3 rounded-control py-3 outline-none focus-visible:ring-2 focus-visible:ring-focus"
        to={to}
      >
        {done ? (
          <CircleCheckFill aria-hidden className="size-5 shrink-0 text-success" />
        ) : state === "in_progress" ? (
          <Clock aria-hidden className="size-5 shrink-0 text-warning" />
        ) : state === "blocked" ? (
          <Lock aria-hidden className="size-5 shrink-0 text-muted" />
        ) : (
          <Circle aria-hidden className="size-5 shrink-0 text-muted" />
        )}
        <span className="min-w-0 flex-1">
          <span
            className={clsx(
              "flex flex-wrap items-center gap-2 font-semibold",
              done && "text-muted line-through decoration-muted/60",
            )}
          >
            {title}
          </span>
          <span className="type-small block text-muted">{hint}</span>
          <span className="sr-only">{stateLabel}</span>
        </span>
        {state === "in_progress" ? (
          <span className="type-caption shrink-0 text-muted">{stateLabel}</span>
        ) : null}
        <ArrowRight
          aria-hidden
          className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
        />
      </Link>
    </li>
  );
}
