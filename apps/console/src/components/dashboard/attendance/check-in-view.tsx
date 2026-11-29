import { useDeskBranch, useReceptionBoard } from "@academorix/api/react";
import { useActiveScope } from "@academorix/tenancy";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { NoAccess } from "../commerce/kit";
import { ModuleChip } from "../crud";
import { DeskBranchSelect } from "../front-desk/desk-settings";
import { GatesPanel } from "../front-desk/gates-panel";
import { ArrivalsBoard } from "../front-desk/reception-view";
import { useBoardAccess } from "../front-desk/kit";
import { PageShell } from "../layout";
import { CredentialsPanel } from "./credentials-panel";
import { Panel } from "../ui";
import { useT } from "@/components/i18n/i18n";

/*
 * /attendance/check-in — Check-in & credentials (spec 051 plan §7). Attendance's view of
 * today's arrivals: the same board and check-in actions as Reception (one data source,
 * `useReceptionBoard`), without the desk's visitors, day passes and approvals. Credentials
 * are the bands, cards and QR passes tapped at a gate (`CredentialsPanel`); pickup codes stay
 * under the pickup rules.
 */
export function CheckInView() {
  const t = useT();
  const navigate = useNavigate();
  const allowed = useBoardAccess();
  // The same default branch as Reception (`frontDesk.defaultBranch`); the picker saves a change.
  const { selectable } = useActiveScope();
  const desk = useDeskBranch(selectable, allowed.can);
  const board = useReceptionBoard(undefined, allowed.can && desk.ready, desk.branchId);
  const [q, setQ] = useState("");

  if (!allowed.can)
    return (
      <PageShell title={t("nav.item.check-in")} variant="list">
        <NoAccess what="check-in" />
      </PageShell>
    );

  const b = board.data;
  return (
    <PageShell
      actions={
        <>
          <ModuleChip module="M5" status="live" />
          <DeskBranchSelect desk={desk} />
        </>
      }
      description={t("console.attendance.checkIn.description")}
      search={
        allowed.desk
          ? {
              value: q,
              onChange: setQ,
              label: t("console.rest.reception.findWalkIn"),
              placeholder: t("console.rest.reception.findWalkInPlaceholder"),
            }
          : undefined
      }
      title={t("nav.item.check-in")}
      variant="list"
    >
      <div className="space-y-6">
        {b ? (
          <KpiStrip label={t("console.rest.reception.glance")}>
            <MetricKpi label={t("console.rest.reception.expected")} value={b.totals.expected} />
            <MetricKpi label={t("console.rest.frontDesk.onSite")} value={b.totals.here} />
            <MetricKpi label={t("console.rest.reception.pickedUp")} value={b.totals.pickedUp} />
          </KpiStrip>
        ) : (
          // On a load error the board below shows the retry; a strip pulsing forever would mislead.
          !board.isError && (
            <KpiStripSkeleton count={3} label={t("console.rest.reception.glance")} />
          )
        )}

        <ArrivalsBoard board={board} q={q} />

        {/* Credentials and gates are the desk's (ACA-2207): a head coach sees the board only. */}
        {allowed.desk ? (
          <Panel
            action={
              <Button size="sm" variant="tertiary" onPress={() => void navigate("/health/pickup")}>
                {t("console.attendance.checkIn.pickupRules")}
              </Button>
            }
            description={t("console.attendance.checkIn.credentialsDescription")}
            title={t("console.attendance.checkIn.credentialsTitle")}
          >
            <CredentialsPanel />
          </Panel>
        ) : null}

        {allowed.desk ? (
          <Panel
            description={t("console.frontDesk.gates.description")}
            title={t("console.frontDesk.gates.title")}
          >
            <GatesPanel enabled={allowed.desk} />
          </Panel>
        ) : null}
      </div>
    </PageShell>
  );
}
