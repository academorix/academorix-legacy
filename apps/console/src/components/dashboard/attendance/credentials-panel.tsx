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
import { Button, Skeleton } from "@heroui/react";
import { useMemo, useState } from "react";

import { ConfirmDialog } from "../crud";
import { formatDate } from "../datetime";
import { useDeskCan } from "../front-desk/kit";
import {
  EmptyState,
  ErrorState,
  LifecycleChip,
  notify,
  SummaryTable,
  type Lifecycle,
  type SummaryColumn,
} from "@/components/platform";
import { useT } from "@/lib/i18n";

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
  const [pending, setPending] = useState<{
    move: AccessCredentialMove;
    c: AccessCredential;
  } | null>(null);

  if (list.isPending) return <Skeleton className="h-24 w-full rounded-lg" />;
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
          {accessCredentialMoves(c.status).map((move) => (
            <Button
              key={move}
              aria-label={`${t(`console.attendance.credentials.${move}`)} ${holder(c)} •••• ${c.uidLast4}`}
              size="sm"
              variant={move === "revoke" ? "danger-soft" : "tertiary"}
              onPress={() => setPending({ move, c })}
            >
              {t(`console.attendance.credentials.${move}`)}
            </Button>
          ))}
        </div>
      ),
    });

  const confirm = async () => {
    if (!pending) return;
    const run = pending.move === "revoke" ? revoke : lost;
    try {
      await run.mutateAsync({ credentialId: pending.c.id });
      notify.success(t(`console.attendance.credentials.${pending.move}Done`));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <>
      <SummaryTable
        caption={t("console.attendance.checkIn.credentialsTitle")}
        columns={columns}
        getRowId={(c) => c.id}
        rows={rows}
      />
      <ConfirmDialog
        isOpen={pending !== null}
        spec={
          pending && {
            title: t(`console.attendance.credentials.${pending.move}Title`),
            body: t("console.attendance.credentials.moveBody"),
            confirmLabel: t(`console.attendance.credentials.${pending.move}`),
            tone: "danger",
          }
        }
        onConfirm={confirm}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      />
    </>
  );
}
