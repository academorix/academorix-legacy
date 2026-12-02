import { roleCan } from "@academorix/iam";
import { Lock } from "@gravity-ui/icons";
import { useMemo } from "react";
import { useSearchParams } from "react-router";

import { Notice } from "@/components/platform/notice";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { useHolds, useIsTeamScoped } from "@/functions/access.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

import { AcademyDashboard } from "./analytics/academy-dashboard";
import { EnrolmentDashboard } from "./analytics/enrolment-dashboard";
import { FinanceDashboard } from "./analytics/finance-dashboard";
import { FrontDeskDashboard } from "./analytics/front-desk-dashboard";
import { MarketingDashboard } from "./analytics/marketing-dashboard";
import { MedicalDashboard } from "./analytics/medical-dashboard";
import { SafeguardingDashboard } from "./analytics/safeguarding-dashboard";
import { CoachDashboard } from "./coach-dashboard";
import { useRoleHomeBoot } from "./studio/home-boot";
import { BackToMyHome, RoleHomeProvider, RolePicker, type RoleHomeValue } from "./studio/role-home";
import {
  HOME_KIND_DEFS,
  homeKindForRole,
  isHomeKind,
  type HomeKind,
} from "./studio/role-home-model";
import { HomeSetupCard } from "./setup/home-setup-card";
import { PageHeader, PageHeaderHold, RowsSkeleton } from "./ui";

/*
 * The dashboard home, one starting layout per role (R1-20, R1-31, R1-44) — each a Dashboard Studio
 * dashboard the person can change, under a shared band: a greeting, an Assistant prompt and
 * "Needs you". The server says the role (`me.consoleRole`); the home follows it:
 *   coach → their teams · front desk → today · finance → money · medical → squad health ·
 *   safeguarding lead → the case queue · owner / admin / branch manager (and anyone else with
 *   reports) → the academy overview. Marketing and enrolment have dashboards of their own, opened
 *   from the picker.
 * Under the new frame only (`console.shell.v2`); the old shell shows the fixed dashboard of the
 * role. Owners and admins (who may set the academy default) get a picker to look at another role's
 * starting layout, `?home=<kind>`; anyone with a layout of their own can reset to the role's.
 */

const HOMES: Record<HomeKind, () => React.JSX.Element> = {
  overview: AcademyDashboard,
  coach: CoachDashboard,
  desk: FrontDeskDashboard,
  finance: FinanceDashboard,
  medical: MedicalDashboard,
  marketing: MarketingDashboard,
  enrolment: EnrolmentDashboard,
  safeguarding: SafeguardingDashboard,
};

export function OverviewView() {
  const { t } = useI18n();
  const teamScoped = useIsTeamScoped();
  const role = useConsoleSession().me?.consoleRole ?? null;
  const holds = useHolds();
  const v2 = useShellV2();
  const [params, setParams] = useSearchParams();

  const mine = homeKindForRole({ role, teamScoped, canReports: roleCan(role, "reports.view") });
  // Only those who may set the academy default look at other roles' layouts.
  const canPick = holds("settings.tenant.edit");
  const asked = params.get("home");
  const kind: HomeKind = canPick && isHomeKind(asked) ? asked : mine;
  // The top section paints in its final shape: the set-up card and the header wait for the
  // page visit's set-up decision, the body for the Today reads too, together at most the boot wait.
  const { boot, waited } = useRoleHomeBoot(kind, v2);

  const value = useMemo<RoleHomeValue>(
    () => ({
      kind,
      mine,
      preview: kind !== mine,
      canPick,
      ready: boot.body,
      waited,
      setupActive: boot.setupActive,
      pick: (next) =>
        setParams(
          (prev) => {
            const q = new URLSearchParams(prev);
            if (next === mine) q.delete("home");
            else q.set("home", next);
            return q;
          },
          { replace: true },
        ),
    }),
    [kind, mine, canPick, boot.body, waited, boot.setupActive, setParams],
  );

  // Another role's layout whose permission this person lacks: say so, keep the way back.
  const denied = kind !== mine && !holds(HOME_KIND_DEFS[kind].requires as never);
  const Home = HOMES[mine];
  // The old shell keeps today's fixed per-role dashboards; the role homes ride with the new
  // frame (`console.shell.v2`).
  if (!v2) return <Home />;
  const Shown = HOMES[kind];
  if (!boot.header)
    return (
      <RoleHomeProvider value={value}>
        <HomeHold />
      </RoleHomeProvider>
    );
  return (
    <RoleHomeProvider value={value}>
      {boot.setupActive ? <HomeSetupCard /> : null}
      {denied ? (
        <div className="space-y-6">
          <PageHeader
            actions={
              <>
                <RolePicker />
                <BackToMyHome />
              </>
            }
            title={t(`console.home.kind.${kind}`)}
          />
          <Notice icon={Lock} kind="info" title={t("console.home.noAccessHome.title")}>
            {t("console.home.noAccessHome.body")}
          </Notice>
        </div>
      ) : (
        <Shown key={kind} />
      )}
    </RoleHomeProvider>
  );
}

/**
 * Until set-up mode is decided for this page visit (at once on a repeat visit, from the answer kept
 * on this device; at most the boot wait on a first one): the header's hold at the real header's
 * height and a skeleton for the body, so the set-up card never appears above a header that is
 * already painted and the header that replaces the hold moves nothing below it.
 */
function HomeHold() {
  return (
    <div className="space-y-6" data-testid="role-home-hold">
      <PageHeaderHold />
      <RowsSkeleton rows={4} />
    </div>
  );
}
