import type { AcademyPlanView } from "@academorix/api";
import { useAcademyPlan } from "@academorix/api/react";
import { roleMayHave } from "@academorix/iam";
import { Button, Link } from "@heroui/react";

import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";
import { landingUrl } from "@/lib/landing";

import { ErrorNote, RowsSkeleton } from "../ui";
import { ReadOnlyNote, SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Plan: the academy's REAL Academorix plan (`GET /tenancy/plan`, the tenant's
 * `tenant_plans` row) with its limits (`ACADEMY_PLANS`) and what the academy uses today.
 * Owner-only (`settings.billing.manage`). Nothing here is sample data: a number the server
 * doesn't count yet says so.
 */

export function PlanSettingsPage() {
  const t = useT();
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
  const t = useT();
  const limits = view.limits;
  const usage = (used: number | null, limit: number | null | undefined) => {
    if (used === null) return t("console.plan.page.notCounted");
    if (limit === undefined) return t("console.plan.page.usedOnly", { used });
    if (limit === null) return `${used} · ${t("console.plan.page.unlimited")}`;
    return t("console.plan.page.of", { used, limit });
  };
  return (
    <>
      <SettingsCard flush title={t("console.plan.page.current")}>
        <SettingsRows>
          <SettingsRow
            description={view.plan === null ? t("console.plan.page.customBody") : undefined}
            label={t("console.plan.page.plan")}
            value={view.plan === null ? t("console.plan.page.custom") : view.name}
          />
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
      <SettingsCard title={t("console.plan.page.change")}>
        <p className="type-small text-muted">{t("console.plan.page.changeBody")}</p>
        <div className="mt-3">
          <Link href={landingUrl("/demo")} rel="noopener" target="_blank">
            <Button size="sm" variant="secondary">
              {t("console.plan.page.talk")}
            </Button>
          </Link>
        </div>
      </SettingsCard>
    </>
  );
}
