import { isApiError, type AcademyPlanView } from "@academorix/api";
import { useAcademyPlan, useChooseAcademyPlan } from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  MOST_POPULAR_PLAN,
  SELF_SERVE_PLANS,
  academyPlanMonthlyPrice,
  formatMoney,
  type AcademyPlanId,
} from "@academorix/domain";
import { roleMayHave } from "@academorix/iam";
import { Button, Chip, Link } from "@heroui/react";
import { notify } from "@/components/platform/notify";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";
import { landingUrl } from "@/lib/landing";

import { useDaysLabel } from "../plan/plan-banner";
import { ErrorNote, RowsSkeleton } from "../ui";
import { ReadOnlyNote, SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Plan: the academy's REAL Academorix plan (`GET /tenancy/plan`, the tenant's
 * `tenant_plans` row) — its status (15-day trial with days left, read-only after the trial,
 * or active), its limits and what the academy uses today — and the plans to choose from
 * (`POST /tenancy/plan/choose`, which also works while read-only). Prices come from
 * `ACADEMY_PLANS` (integer fils, formatted with formatMoney). Owner-only
 * (`settings.billing.manage`). A number the server doesn't count yet says so.
 */

export function PlanSettingsPage() {
  const { t } = useI18n();
  const role = useConsoleSession().me?.consoleRole ?? null;
  const owner = roleMayHave(role, "settings.billing.manage");
  const plan = useAcademyPlan(owner);

  if (!owner)
    return (
      <SettingsPage title={t("console.plan.page.title")}>
        <ReadOnlyNote>{t("console.plan.ownerOnly")}</ReadOnlyNote>
      </SettingsPage>
    );

  return (
    <SettingsPage
      description={t("console.plan.page.description")}
      title={t("console.plan.page.title")}
    >
      {plan.isPending ? (
        <RowsSkeleton label={t("console.settings.loading")} rows={5} />
      ) : plan.isError ? (
        <ErrorNote error={plan.error} onRetry={() => void plan.refetch()} />
      ) : (
        <PlanBody view={plan.data} />
      )}
    </SettingsPage>
  );
}

function PlanBody({ view }: { view: AcademyPlanView }) {
  const { t, locale } = useI18n();
  const days = useDaysLabel();
  const limits = view.limits;
  const usage = (used: number | null, limit: number | null | undefined) => {
    if (used === null) return t("console.plan.page.notCounted");
    if (limit === undefined) return t("console.plan.page.usedOnly", { used });
    if (limit === null) return `${used} · ${t("console.plan.page.unlimited")}`;
    return t("console.plan.page.of", { used, limit });
  };
  const trialEnd = view.trialEndsAt
    ? new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(view.trialEndsAt))
    : null;
  const status =
    view.status === "trialing"
      ? t("console.plan.page.statusTrialing", { days: days(view.daysLeft ?? 0) })
      : view.status === "read_only"
        ? t("console.plan.page.statusReadOnly")
        : t("console.plan.page.statusActive");
  const statusBody =
    view.status === "trialing"
      ? t("console.plan.page.trialBody")
      : view.status === "read_only"
        ? t("console.plan.page.readOnlyBody")
        : undefined;
  return (
    <>
      <SettingsCard flush title={t("console.plan.page.current")}>
        <SettingsRows>
          <SettingsRow
            description={view.plan === null ? t("console.plan.page.customBody") : undefined}
            label={t("console.plan.page.plan")}
            value={view.plan === null ? t("console.plan.page.custom") : view.name}
          />
          {view.status ? (
            <SettingsRow
              description={statusBody}
              label={t("console.plan.page.status")}
              value={status}
            />
          ) : null}
          {trialEnd && view.status !== "active" ? (
            <SettingsRow
              label={
                view.status === "read_only"
                  ? t("console.plan.page.trialEnded")
                  : t("console.plan.page.trialEnds")
              }
              value={trialEnd}
            />
          ) : null}
        </SettingsRows>
      </SettingsCard>
      <SettingsCard flush title={t("console.plan.page.usage")}>
        <SettingsRows>
          <SettingsRow
            label={t("console.plan.page.branches")}
            value={usage(view.usage.branches, limits?.branches)}
          />
          <SettingsRow
            label={t("console.plan.page.athletes")}
            value={usage(view.usage.athletes, limits?.athletes)}
          />
          <SettingsRow
            label={t("console.plan.page.staff")}
            value={usage(view.usage.staffLogins, limits?.staffLogins)}
          />
        </SettingsRows>
      </SettingsCard>
      {view.plan !== null ? <ChoosePlan view={view} /> : null}
    </>
  );
}

function ChoosePlan({ view }: { view: AcademyPlanView }) {
  const { t, locale } = useI18n();
  const choose = useChooseAcademyPlan();
  const current = view.status === "active" ? view.plan : null;
  const pick = (plan: AcademyPlanId) =>
    choose.mutate(
      { plan },
      {
        onSuccess: (v) => notify.success(t("console.plan.page.chosen", { plan: v.name })),
        onError: (e) =>
          notify.danger(isApiError(e) ? e.message : t("console.plan.page.changeBody")),
      },
    );
  const limitsOf = (id: AcademyPlanId) => {
    const l = ACADEMY_PLANS[id].limits;
    return t("console.plan.page.limits", {
      athletes: l.athletes ?? t("console.plan.page.unlimited"),
      branches:
        l.branches === null
          ? t("console.plan.page.unlimited")
          : t("console.plan.page.branchCount", { count: l.branches }),
      staff:
        l.staffLogins === null
          ? t("console.plan.page.staffUnlimited")
          : t("console.plan.page.staffCount", { count: l.staffLogins }),
    });
  };
  return (
    <SettingsCard helper={t("console.plan.page.changeBody")} title={t("console.plan.page.choose")}>
      <ul className="grid gap-3" data-testid="plan-choices">
        {SELF_SERVE_PLANS.map((id) => {
          const def = ACADEMY_PLANS[id];
          const isCurrent = current === id;
          return (
            <li
              key={id}
              className="flex flex-col gap-3 rounded-md border border-separator p-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {def.name}
                  {id === MOST_POPULAR_PLAN ? (
                    <Chip color="accent" size="sm" variant="soft">
                      {t("console.plan.page.mostPopular")}
                    </Chip>
                  ) : null}
                </p>
                <p className="type-small">
                  {t("console.plan.page.perMonth", {
                    price: formatMoney(academyPlanMonthlyPrice(id), locale),
                  })}
                </p>
                <p className="type-small text-muted">{limitsOf(id)}</p>
              </div>
              <Button
                aria-label={t("console.plan.page.select", { plan: def.name })}
                isDisabled={isCurrent || choose.isPending}
                size="sm"
                variant={
                  isCurrent ? "secondary" : id === MOST_POPULAR_PLAN ? "primary" : "secondary"
                }
                onPress={() => pick(id)}
              >
                {isCurrent
                  ? t("console.plan.page.selected")
                  : t("console.plan.page.select", { plan: def.name })}
              </Button>
            </li>
          );
        })}
        <li className="flex flex-col gap-3 rounded-md border border-separator p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{ACADEMY_PLANS.enterprise.name}</p>
            <p className="type-small">
              {t("console.plan.page.fromPerMonth", {
                price: formatMoney(academyPlanMonthlyPrice("enterprise"), locale),
              })}
            </p>
            <p className="type-small text-muted">{t("console.plan.page.enterprise")}</p>
          </div>
          <Link href={landingUrl("/demo?plan=enterprise")} rel="noopener" target="_blank">
            <Button size="sm" variant="secondary">
              {t("console.plan.page.contactSales")}
            </Button>
          </Link>
        </li>
      </ul>
    </SettingsCard>
  );
}
