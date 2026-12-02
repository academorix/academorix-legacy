import {
  accessCredentialMoves,
  type AccessCredential,
  type AccessCredentialMove,
  type AccessCredentialStatus,
} from "@academorix/api";
import {
  useAccessCredentials,
  useAdminAthletes,
  useReportAccessCredentialLost,
  useRevokeAccessCredential,
} from "@academorix/api/react";
import { Skeleton } from "@heroui/react";
import { useMemo } from "react";

import { KpiStrip, MetricKpi } from "../analytics";
import { formatDate } from "../datetime";
import { credentialCounts } from "../front-desk/desk-board-model";
import { useDeskCan } from "../front-desk/kit";
import {
  ActionButton,
  EmptyState,
  ErrorState,
  LifecycleChip,
  notify,
  placeActions,
  SummaryTable,
  useActionRunner,
  type ActionDef,
  type Lifecycle,
  type SummaryColumn,
} from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

/*
 * Gate check-in credentials (blueprint §13.7, row 2.42): the bands, cards and QR passes members
 * tap at a gate. Desk staff with `reception.checkin` report a band lost or revoke it; taps are
 * refused from then on and the check-in history stays. Only the UID's last 4 are ever shown.
 */

const STATUS_LIFECYCLE: Record<AccessCredentialStatus, Lifecycle> = {
  issued: "pending",
  active: "active",
  lost: "suspended",
  revoked: "inactive",
  replaced: "archived",
};

export function CredentialsPanel() {
  const t = useT();
  const manage = useDeskCan("reception.checkin");
  const list = useAccessCredentials();
  const rows = list.data ?? [];
  const hasAthletes = rows.some((c) => c.holderKind === "athlete");
  // shortcut: names come from the full athlete list; add holder names to the wire once academies hold thousands of bands.
  const athletes = useAdminAthletes(hasAthletes ? { status: "all" } : undefined);
  const names = useMemo(
    () =>
      new Map(
        (hasAthletes ? (athletes.data ?? []) : []).map((a) => [
          a.athlete.id as string,
          `${a.athlete.firstName} ${a.athlete.lastName}`,
        ]),
      ),
    [athletes.data, hasAthletes],
  );
  const lost = useReportAccessCredentialLost();
  const revoke = useRevokeAccessCredential();
  const runner = useActionRunner();

  if (list.isPending) return <Skeleton className="h-24 w-full" />;
  if (list.isError)
    return <ErrorState compact error={list.error} onRetry={() => void list.refetch()} />;
  if (!rows.length)
    return (
      <EmptyState
        className="py-6"
        pictogram="report"
        title={t("console.attendance.credentials.empty")}
        why={t("console.attendance.credentials.emptyWhy")}
      />
    );

  const holder = (c: AccessCredential) =>
    c.holderKind === "athlete"
      ? (names.get(c.holderId) ?? t("console.attendance.credentials.holder.athlete"))
      : t("console.attendance.credentials.holder.staff");

  // Report lost refuses the band's taps from now on (a person is turned away at the gate): confirmed
  // in a dialog. Revoke cannot be put back: type the holder's name, then hold.
  const defs: ActionDef<AccessCredential>[] = (["reportLost", "revoke"] as const).map(
    (move): ActionDef<AccessCredential> => ({
      id: move,
      label: t(`console.attendance.credentials.${move}`),
      needs: "one",
      cost: move === "revoke" ? "irreversible" : "people",
      spots: ["row"],
      allowed: manage.can,
      appliesTo: (c) =>
        (accessCredentialMoves(c.status) as readonly AccessCredentialMove[]).includes(move),
      subject: ([c]) => holder(c!),
      confirm: () => ({
        title: t(`console.attendance.credentials.${move}Title`),
        body: t("console.attendance.credentials.moveBody"),
        confirmLabel: t(`console.attendance.credentials.${move}`),
        tone: "danger",
      }),
      run: async ([c]) => {
        await (move === "revoke" ? revoke : lost).mutateAsync({ credentialId: c!.id });
        notify.success(t(`console.attendance.credentials.${move}Done`));
      },
    }),
  );
  const counts = credentialCounts(rows);

  const columns: SummaryColumn<AccessCredential>[] = [
    {
      id: "credential",
      header: t("console.attendance.credentials.col.credential"),
      cell: (c) => (
        <span>
          {t.dynamic(`console.attendance.credentials.kind.${c.kind}`, c.kind)}{" "}
          <span className="type-data text-muted">•••• {c.uidLast4}</span>
        </span>
      ),
    },
    { id: "holder", header: t("console.attendance.credentials.col.holder"), cell: holder },
    {
      id: "status",
      header: t("console.attendance.credentials.col.status"),
      cell: (c) => (
        <LifecycleChip
          label={t.dynamic(`console.attendance.credentials.status.${c.status}`, c.status)}
          status={STATUS_LIFECYCLE[c.status]}
        />
      ),
    },
    {
      id: "issued",
      header: t("console.attendance.credentials.col.issued"),
      cell: (c) => formatDate(c.createdAt),
    },
  ];
  if (manage.can)
    columns.push({
      id: "actions",
      header: <span className="sr-only">{t("console.attendance.credentials.col.actions")}</span>,
      align: "end",
      cell: (c) => (
        <div className="flex justify-end gap-2">
          {placeActions(defs, "row", [c]).map((placed) => (
            <ActionButton
              key={placed.id}
              aria-label={`${placed.label} ${holder(c)} •••• ${c.uidLast4}`}
              placed={placed}
              records={[c]}
              runner={runner}
              size="sm"
              spot="row"
              variant={placed.id === "revoke" ? "danger-soft" : "tertiary"}
            />
          ))}
        </div>
      ),
    });

  return (
    <div className="space-y-4">
      <KpiStrip label={t("console.attendance.credentials.glance")}>
        <MetricKpi
          label={t("console.attendance.credentials.status.active")}
          value={counts.active}
        />
        <MetricKpi
          label={t("console.attendance.credentials.status.issued")}
          value={counts.issued}
        />
        <MetricKpi
          label={t("console.attendance.credentials.status.lost")}
          tone={counts.lost ? "warning" : undefined}
          value={counts.lost}
        />
      </KpiStrip>
      <SummaryTable
        caption={t("console.attendance.checkIn.credentialsTitle")}
        columns={columns}
        getRowId={(c) => c.id}
        rows={rows}
      />
      {runner.host}
    </div>
  );
}
