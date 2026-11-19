import {
  OPERATOR_CAPABILITIES,
  type OperatorCapability,
  type OperatorRosterEntry,
} from "@academorix/api";
import {
  useOperatorRoster,
  useRemoveOperatorRoster,
  useSetOperatorRoster,
} from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { useI18n } from "@/lib/i18n";
import { LoadError, Loading, MultiChoice, PageHeader, ReasonDialog } from "@/ui";

/*
 * Operators (ACA-505, roster `roster` only; the server answers `not_found` to anyone else).
 * Operator roles are least-privilege capabilities on the roster — none implies another — and
 * every change takes a reason and a fresh second factor. What each capability carries is listed
 * in the dialog; the roster's changes are in Change history (the operator trail).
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
              <span className="ms-2 type-caption text-muted">{t("ops.operators.you")}</span>
            ) : null}
          </p>
          <code className="type-caption text-muted" dir="ltr">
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
      <PageHeader
        actions={
          <Button size="sm" variant="primary" onPress={() => setEdit({ kind: "add" })}>
            {t("ops.operators.add")}
          </Button>
        }
        description={t("ops.operators.note")}
        title={t("ops.operators.title")}
      />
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
      {/* What each capability carries: none implies another. */}
      <dl className="space-y-1 type-caption text-muted">
        {OPERATOR_CAPABILITIES.map((c) => (
          <div key={c} className={caps.includes(c) ? "text-foreground" : undefined}>
            <dt className="inline font-medium">{t(`ops.operators.cap.${c}`)}: </dt>
            <dd className="inline">{t(`ops.operators.capHint.${c}`)}</dd>
          </div>
        ))}
      </dl>
    </ReasonDialog>
  );
}
