import type { OperatorTypeModules } from "@academorix/api";
import { useOperatorTenantAction } from "@academorix/api/react";
import { notify } from "@academorix/ui/web";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import { nextTypeModules, type TypeModuleLike } from "@/functions/type-modules.function";
import { ReasonDialog, SummaryTable, type SummaryColumn } from "@/components/ui";

/** The table's columns. Built at module scope: the cell renderers are not components of the card. */
function typeColumns({
  t,
  canEdit,
  onToggle,
}: {
  t: ReturnType<typeof useI18n>["t"];
  canEdit: boolean;
  onToggle: (row: TypeModuleLike) => void;
}): SummaryColumn<TypeModuleLike>[] {
  return [
    {
      id: "module",
      header: t("ops.module.col.module"),
      cell: (r: TypeModuleLike) => (
        <div>
          <p className="font-medium">{r.label}</p>
          <code className="type-caption text-muted" dir="ltr">
            {r.key}
          </code>
        </div>
      ),
    },
    {
      id: "state",
      header: t("ops.module.col.state"),
      cell: (r: TypeModuleLike) => (
        <ToneChip
          label={r.added ? t("ops.typeModules.added") : t("ops.typeModules.leftOut")}
          tone={r.added ? "success" : "default"}
        />
      ),
    },
    ...(canEdit
      ? [
          {
            id: "actions",
            header: t("ops.tenants.col.actions"),
            align: "end" as const,
            cell: (r: TypeModuleLike) => (
              <Button
                aria-label={
                  r.added
                    ? t("ops.typeModules.removeOf", { name: r.label })
                    : t("ops.typeModules.addOf", { name: r.label })
                }
                size="sm"
                variant="secondary"
                onPress={() => onToggle(r)}
              >
                {r.added ? t("ops.typeModules.remove") : t("ops.typeModules.add")}
              </Button>
            ),
          },
        ]
      : []),
  ];
}

/*
 * "Modules added to this type" (ACA-2583, CTO ruling 2): the modules the academy's business type
 * leaves out (a gym's medical modules, an academy's front desk), and whether an operator added
 * each back for this academy. The server refuses a left-out module by type and the apps hide it;
 * adding it here switches it on for this academy only. Every change asks for a reason (the
 * operator trail and the academy log keep it); removing is a danger dialog. Safeguarding and
 * raising a concern are never left out, so they never appear.
 */
export function TypeModules({
  tenantId,
  typeModules,
  canEdit,
}: {
  tenantId: string;
  typeModules: OperatorTypeModules | null;
  /** The operator holds `platform_config` (the server checks again): show the control. */
  canEdit: boolean;
}) {
  const { t } = useI18n();
  const act = useOperatorTenantAction();
  const [target, setTarget] = useState<TypeModuleLike | null>(null);

  if (!typeModules) return <p className="text-sm text-muted">{t("ops.typeModules.unavailable")}</p>;
  const type = typeModules.businessTypeLabel;
  if (typeModules.modules.length === 0)
    return <p className="text-sm text-muted">{t("ops.typeModules.none", { type })}</p>;

  const close = () => {
    setTarget(null);
    act.reset();
  };

  return (
    <>
      <p className="text-sm text-muted">{t("ops.typeModules.hint", { type })}</p>
      <SummaryTable
        caption={t("ops.typeModules.title")}
        columns={typeColumns({
          t,
          canEdit,
          onToggle: (row) => {
            act.reset();
            setTarget(row);
          },
        })}
        getRowId={(r: TypeModuleLike) => r.key}
        minWidth={480}
        rows={typeModules.modules}
      />
      <ReasonDialog
        body={t("ops.typeModules.dialogBody")}
        confirmLabel={t("ops.flags.save")}
        danger={!!target?.added}
        error={act.error}
        isOpen={!!target}
        isPending={act.isPending}
        title={
          target?.added
            ? t("ops.typeModules.dialogRemove", { name: target.label })
            : t("ops.typeModules.dialogAdd", { name: target?.label ?? "" })
        }
        onClose={close}
        onConfirm={(reason) => {
          if (!target) return;
          act.mutate(
            {
              kind: "typeModules",
              id: tenantId,
              reason,
              modules: nextTypeModules(typeModules.modules, target.key),
            },
            {
              onSuccess: close,
              // The dialog keeps the server's message inline; the toast makes it hard to miss.
              onError: (e) =>
                notify.danger(t("ops.state.error"), {
                  description: e instanceof Error ? e.message : undefined,
                }),
            },
          );
        }}
      />
    </>
  );
}
