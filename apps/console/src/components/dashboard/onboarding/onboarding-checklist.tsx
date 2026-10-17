import type { AcademyPlanView } from "@academorix/api";
import {
  signupKeys,
  useAcademyPlan,
  useAdminHouseholds,
  useAdminTeams,
  useOnboardingSummary,
} from "@academorix/api/react";
import { roleCan } from "@academorix/iam";
import { ArrowRight, CircleCheckFill, Circle, Xmark } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";
import { useUiFlag } from "@/lib/ui-state";

/*
 * "Get your academy set up" — the first-run checklist on the owner's dashboard. Shown for a
 * self-served academy (an Academorix plan of `free`, or right after sign-up: `?welcome=1`);
 * the demo academy (provisioned by us, no plan record) is left uncluttered. Done states come
 * from reads the console already makes (teams, the plan's athlete / staff-login usage,
 * households); payments are "Later" until Stripe onboarding exists in the console.
 * Dismissible per academy (localStorage, per browser).
 */

const DISMISS_PREFIX = "academorix.console.onboarding-dismissed.";

function readDismissed(tenantId: string): boolean {
  try {
    return window.localStorage.getItem(DISMISS_PREFIX + tenantId) === "1";
  } catch {
    return false;
  }
}
function writeDismissed(tenantId: string) {
  try {
    window.localStorage.setItem(DISMISS_PREFIX + tenantId, "1");
  } catch {
    /* blocked storage — hidden for this visit only */
  }
}

type ItemId = "team" | "coach" | "athletes" | "payments" | "families" | "notifications";
interface Item {
  id: ItemId;
  to: string;
  done: boolean;
  later?: boolean;
}

export function OnboardingChecklist() {
  const { me } = useConsoleSession();
  const [params] = useSearchParams();
  const welcome = params.get("welcome") === "1";
  const tenantId = me?.activeTenantId ?? "";
  const canManage = roleCan(me?.consoleRole ?? null, "settings.tenant.edit");
  const plan = useAcademyPlan(canManage);
  const { value: serverDismissed, set: setServerDismissed } = useUiFlag(
    "ui.onboardingChecklist.dismissed",
  );
  const dismissed = serverDismissed || readDismissed(tenantId);

  // Usage moves with every athlete / staff write elsewhere in the console: re-read on arrival.
  const qc = useQueryClient();
  useEffect(() => {
    if (canManage) void qc.invalidateQueries({ queryKey: signupKeys.plan });
  }, [qc, canManage]);

  // A self-served academy is on its 15-day trial (sales-provisioned ones have no plan record).
  const selfServed = plan.data?.status === "trialing";
  if (!canManage || !(selfServed || welcome) || dismissed || !tenantId) return null;
  return (
    <Checklist
      plan={plan.data ?? null}
      welcome={welcome}
      onDismiss={() => {
        writeDismissed(tenantId);
        setServerDismissed(true);
      }}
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
  const teams = useAdminTeams();
  const households = useAdminHouseholds();
  const summary = useOnboardingSummary();

  const usage = plan?.usage;
  const limits = plan?.limits;
  const items: Item[] = [
    {
      id: "team",
      to: "/teams",
      done: (teams.data ?? []).some((r) => r.team.status !== "archived"),
    },
    { id: "coach", to: "/settings/users", done: (usage?.staffLogins ?? 0) > 1 },
    { id: "athletes", to: "/people/athletes/new", done: (usage?.athletes ?? 0) > 0 },
    { id: "payments", to: "/settings/payments", done: false, later: true },
    { id: "families", to: "/people/guardians", done: (households.data?.total ?? 0) > 0 },
    // Moved out of the founder's onboarding (one journey, owner asks 2026-10-17).
    {
      id: "notifications",
      to: "/onboarding/personal",
      done: summary.data?.personal.status === "complete",
    },
  ];
  const doneCount = items.filter((i) => i.done).length;

  return (
    <Card className="space-y-4 p-5" data-testid="onboarding-checklist">
      <section aria-labelledby="onboarding-title" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="type-h3" id="onboarding-title">
              {welcome ? t("console.onboarding.welcome") : t("console.onboarding.title")}
            </h2>
            <p className="type-small text-muted tabular-nums">
              {t("console.onboarding.progress", { done: doneCount, total: items.length })}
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

        <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-secondary">
          <div
            className="h-full rounded-full bg-accent transition-[width]"
            style={{ width: `${(doneCount / items.length) * 100}%` }}
          />
        </div>

        <ul className="divide-y divide-separator">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                className="group flex items-center gap-3 rounded-md py-3 outline-none focus-visible:ring-2 focus-visible:ring-focus"
                to={item.to}
              >
                {item.done ? (
                  <CircleCheckFill aria-hidden className="size-5 shrink-0 text-success" />
                ) : (
                  <Circle aria-hidden className="size-5 shrink-0 text-muted" />
                )}
                <span className="min-w-0 flex-1">
                  <span
                    className={clsx(
                      "flex flex-wrap items-center gap-2 font-semibold",
                      item.done && "text-muted line-through decoration-muted/60",
                    )}
                  >
                    {t(`console.onboarding.${item.id}`)}
                    {item.later ? (
                      <span className="type-caption rounded-full bg-surface-secondary px-2 py-0.5 font-normal text-muted no-underline">
                        {t("console.onboarding.later")}
                      </span>
                    ) : null}
                  </span>
                  <span className="type-small block text-muted">
                    {item.id === "athletes" && limits?.athletes != null && usage?.athletes != null
                      ? t("console.onboarding.athletesUsage", {
                          used: usage.athletes,
                          max: limits.athletes,
                          plan: plan?.name ?? "",
                        })
                      : t(`console.onboarding.${item.id}Hint`)}
                  </span>
                  <span className="sr-only">
                    {item.done
                      ? t("console.onboarding.doneState")
                      : t("console.onboarding.todoState")}
                  </span>
                </span>
                <ArrowRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
                />
              </Link>
            </li>
          ))}
        </ul>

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
      </section>
    </Card>
  );
}
