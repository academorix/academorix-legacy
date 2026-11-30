import { useMembershipRecommendation } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";

import { useT } from "@/components/i18n/i18n";

import { DrawerSection } from "../drawer";

/*
 * Spec 058 E.44 — the membership drawer's "Suggested option": a cheaper plan or session pack for
 * how this child actually attends. Renders nothing while the academy has recommendations off,
 * while loading, on error, or when nothing saves enough — it is a hint, never a blocker. The
 * reasons are value-only codes from the server, worded here.
 */
export function PlanSuggestionSection({ membershipId }: { membershipId: string }) {
  const t = useT();
  const q = useMembershipRecommendation(membershipId);
  const rec = q.data?.enabled ? q.data.recommendation : null;
  if (!rec) return null;
  const money = (amountMinor: number) => formatMoney({ amountMinor, currency: rec.currency });
  const attendance = rec.reasons.find((r) => r.code === "typical_attendance");
  const cost = rec.reasons.find((r) => r.code === "monthly_cost");
  const saving = rec.reasons.find((r) => r.code === "saving");
  const k = "console.finance.memberships.drawer.suggestion";
  return (
    <DrawerSection title={t(`${k}.title`)}>
      <div className="flex flex-col gap-1 type-small">
        <p className="font-semibold">
          {t(`${k}.offer`, { offer: rec.offerName, price: money(rec.monthlyMinor) })}
        </p>
        {saving?.code === "saving" ? (
          <p className="text-success">
            {t(`${k}.saving`, {
              amount: money(saving.savingMinor),
              pct: Math.round(saving.savingBps / 100),
            })}
          </p>
        ) : null}
        {attendance?.code === "typical_attendance" && cost?.code === "monthly_cost" ? (
          <p className="type-small text-muted">
            {t(`${k}.attendance`, { count: attendance.sessionsPerMonth })} ·{" "}
            {t(`${k}.basis`, { months: attendance.months, current: money(cost.currentMinor) })}
          </p>
        ) : null}
        <p className="type-small text-muted">{t(`${k}.note`)}</p>
      </div>
    </DrawerSection>
  );
}
