import {
  OPERATOR_CAPABILITIES,
  type OperatorCapability,
  type OperatorRosterEntry,
  type OperatorTrailEntry,
} from "@academorix/api";
import {
  useOperatorRoster,
  useRemoveOperatorRoster,
  useSetOperatorRoster,
  useOperatorTrail,
} from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";
import { Empty, LoadError, Loading, MultiChoice, PageHeader, ReasonDialog, Section } from "@/ui";

/*
 * Operators and the operator trail (ACA-505, roster `roster` only; the server answers `not_found`
 * to anyone else). Operator roles are least-privilege capabilities on the roster; every change
 * takes a reason. The trail is every operator action — on an academy or platform-wide (flags,
 * banner, releases) — plus roster changes, newest first.
 */

type Edit =
  | { kind: "add" }
  | { kind: "edit"; op: OperatorRosterEntry }
  | { kind: "remove"; op: OperatorRosterEntry };

export function OperatorsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorRoster();
  const [edit, setEdit] = useState<Edit | null>(null);
  const cap = (c: string) => t(`ops.operators.cap.${c as OperatorCapability}`);

  const columns: DataGridColumn<OperatorRosterEntry>[] = [
    {
      id: "name",
      header: t("ops.operators.col.name"),
      isRowHeader: true,
      cell: (o) => (
        <div>
          <p className="font-medium">
            {o.name || "—"}
            {o.you ? (
              <span className="ms-2 text-xs text-muted">{t("ops.operators.you")}</span>
            ) : null}
          </p>
          <code className="text-xs text-muted" dir="ltr">
            {o.userId}
          </code>
        </div>
      ),
    },
    {
      id: "caps",
      header: t("ops.operators.col.capabilities"),
      cell: (o) => o.capabilities.map(cap).join(", "),
    },
    { id: "added", header: t("ops.operators.col.added"), cell: (o) => format.date(o.addedAt) },
    {
      id: "actions",
      header: t("ops.tenants.col.actions"),
      align: "end",
      cell: (o) => (
        <div className="flex justify-end gap-1">
          <Button
            aria-label={t("ops.operators.editOf", { name: o.name || o.userId })}
            size="sm"
            variant="secondary"
            onPress={() => setEdit({ kind: "edit", op: o })}
          >
            {t("ops.operators.edit")}
          </Button>
          {o.you ? null : (
            <Button
              aria-label={t("ops.operators.removeOf", { name: o.name || o.userId })}
              size="sm"
              variant="danger-soft"
              onPress={() => setEdit({ kind: "remove", op: o })}
            >
              {t("ops.operators.remove")}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t("ops.operators.title")}>
        <Button size="sm" variant="primary" onPress={() => setEdit({ kind: "add" })}>
          {t("ops.operators.add")}
        </Button>
      </PageHeader>
      <p className="text-xs text-muted">{t("ops.operators.note")}</p>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : (
        <DataGrid<OperatorRosterEntry>
          aria-label={t("ops.operators.title")}
          columns={columns}
          contentClassName="min-w-[720px]"
          data={[...q.data]}
          getRowId={(o) => o.userId}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
      {edit ? <RosterDialog edit={edit} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function RosterDialog({ edit, onClose }: { edit: Edit; onClose: () => void }) {
  const { t } = useI18n();
  const set = useSetOperatorRoster();
  const remove = useRemoveOperatorRoster();
  const op = edit.kind === "add" ? null : edit.op;
  const [userId, setUserId] = useState("");
  const [caps, setCaps] = useState<OperatorCapability[]>(
    (op?.capabilities.filter((c) => (OPERATOR_CAPABILITIES as readonly string[]).includes(c)) as
      | OperatorCapability[]
      | undefined) ?? ["support"],
  );
  const id = op?.userId ?? userId.trim();
  if (edit.kind === "remove")
    return (
      <ReasonDialog
        body={t("ops.operators.removeBody")}
        confirmLabel={t("ops.operators.remove")}
        danger
        error={remove.error}
        isOpen
        isPending={remove.isPending}
        title={t("ops.operators.removeOf", { name: edit.op.name || edit.op.userId })}
        onClose={onClose}
        onConfirm={(reason) =>
          remove.mutate({ userId: edit.op.userId, reason }, { onSuccess: onClose })
        }
      />
    );
  return (
    <ReasonDialog
      body={t("ops.operators.dialogBody")}
      canConfirm={caps.length > 0 && id.startsWith("usr_")}
      confirmLabel={t("ops.flags.save")}
      error={set.error}
      isOpen
      isPending={set.isPending}
      title={
        op ? t("ops.operators.editOf", { name: op.name || op.userId }) : t("ops.operators.add")
      }
      onClose={onClose}
      onConfirm={(reason) =>
        set.mutate({ userId: id, capabilities: caps, reason }, { onSuccess: onClose })
      }
    >
      {op ? null : (
        <TextField isRequired name="userId" value={userId} onChange={setUserId}>
          <Label>{t("ops.operators.userId")}</Label>
          <Input dir="ltr" placeholder="usr_…" />
        </TextField>
      )}
      <MultiChoice
        label={t("ops.operators.col.capabilities")}
        options={OPERATOR_CAPABILITIES.map((c) => ({ id: c, label: t(`ops.operators.cap.${c}`) }))}
        value={caps}
        onChange={setCaps}
      />
    </ReasonDialog>
  );
}

export function TrailScreen() {
  const { t, format } = useI18n();
  const q = useOperatorTrail();
  const columns: DataGridColumn<OperatorTrailEntry>[] = [
    {
      id: "at",
      header: t("ops.trail.col.at"),
      isRowHeader: true,
      cell: (e) => format.dateTime(e.at),
    },
    { id: "operator", header: t("ops.trail.col.operator"), cell: (e) => e.operatorName || "—" },
    {
      id: "action",
      header: t("ops.trail.col.action"),
      cell: (e) => (
        <code className="text-xs" dir="ltr">
          {e.action}
        </code>
      ),
    },
    {
      id: "academy",
      header: t("ops.tenants.col.name"),
      cell: (e) =>
        e.tenantId ? (
          <Link className="text-accent hover:underline" to={`/tenants/${e.tenantId}`}>
            {e.tenantName ?? e.tenantId}
          </Link>
        ) : (
          t("ops.trail.platform")
        ),
    },
    {
      id: "body",
      header: t("ops.support.col.reason"),
      cell: (e) => <span dir="auto">{e.body}</span>,
    },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title={t("ops.trail.title")}>
        <Button size="sm" variant="secondary" onPress={() => void q.refetch()}>
          {t("ops.health.refresh")}
        </Button>
      </PageHeader>
      <p className="text-xs text-muted">{t("ops.trail.note")}</p>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : q.data.length === 0 ? (
        <Empty>{t("ops.trail.empty")}</Empty>
      ) : (
        <Section title={t("ops.trail.recent")}>
          <DataGrid<OperatorTrailEntry>
            aria-label={t("ops.trail.title")}
            columns={columns}
            contentClassName="min-w-[900px]"
            data={[...q.data]}
            getRowId={(e) => e.id}
            scrollContainerClassName="overflow-auto"
            variant="secondary"
          />
        </Section>
      )}
    </div>
  );
}
