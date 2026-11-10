import { roleCan } from "@academorix/access";

import { useIsTeamScoped } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";

import { AcademyDashboard } from "./analytics/academy-dashboard";
import { FinanceDashboard } from "./analytics/finance-dashboard";
import { FrontDeskDashboard } from "./analytics/front-desk-dashboard";
import { MedicalDashboard } from "./analytics/medical-dashboard";
import { CoachDashboard } from "./coach-dashboard";

/*
 * The dashboard home, one per role — each a single KPI strip and two or three charts that
 * open the report behind them (ANALYTICS.md, "Placement map"):
 *   coach → their teams · front desk → today · finance → money · medical → squad health ·
 *   owner / admin / branch manager (and anyone else with reports) → the academy overview.
 * Each is a Dashboard Studio dashboard (own id: coach · desk · finance · medical · overview),
 * so every role can show, hide, reorder and resize its widgets.
 */
export function OverviewView() {
  const teamScoped = useIsTeamScoped();
  const role = useConsoleSession().me?.consoleRole ?? null;
  if (teamScoped) return <CoachDashboard />;
  if (role === "front_desk") return <FrontDeskDashboard />;
  if (role === "finance") return <FinanceDashboard />;
  if (role === "medical") return <MedicalDashboard />;
  if (roleCan(role, "reports.view")) return <AcademyDashboard />;
  return <FrontDeskDashboard />;
}
