import { useOperatorFlags, useOperatorTenantAction } from "@academorix/api/react";
import { notify } from "@academorix/ui/web";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Picker } from "@/components/picker/picker";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import {
  isChange,
  isDanger,
  moduleRows,
  pickOf,
  valueOfPick,
  type AcademyFlagLike,
  type ModulePick,
  type ModuleRow,
} from "@/functions/module-flags.function";
import {
  LoadError,
  Loading,
  ReasonDialog,
  SummaryTable,
  type SummaryColumn,
} from "@/components/ui";

/** The table's columns. Built at module scope: the cell renderers are not components of the card. */
function moduleColumns({
  t,
  canEdit,
  onSet,
}: {
  t: ReturnType<typeof useI18n>["t"];
  canEdit: boolean;
  onSet: (row: ModuleRow) => void;
}): SummaryColumn<ModuleRow>[] {
  const stateText = (on: boolean) => (on ? t("ops.flags.on") : t("ops.flags.off"));
  return [
    {
      id: "module",
      header: t("ops.module.col.module"),
      cell: (r: ModuleRow) => (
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
      cell: (r: ModuleRow) => (
        <ToneChip label={stateText(r.effective)} tone={r.effective ? "success" : "default"} />
      ),
    },
    {
      id: "source",
      header: t("ops.module.col.source"),
      cell: (r: ModuleRow) =>
        r.override === null
          ? t("ops.module.followsPlatform", { state: stateText(r.platform) })
          : t("ops.module.override"),
    },
    ...(canEdit
      ? [
          {
            id: "actions",
            header: t("ops.tenants.col.actions"),
            align: "end" as const,
            cell: (r: ModuleRow) => (
              <Button
                aria-label={t("ops.flags.setOf", { name: r.label })}
                size="sm"
                variant="secondary"
                onPress={() => onSet(r)}
              >
                {t("ops.flags.set")}
              </Button>
            ),
          },
        ]
      : []),
  ];
}

/*
 * One academy's module flags (gap C-15): what it gets now, whether that is its own override or the
 * platform setting, and a control to set it on, off, or back to the platform setting. Every change
 * asks for a reason and confirms; switching a module off is a danger dialog. The server decides
 * whether the operator may write and whether a value is allowed (it refuses `community` on
 * platform-wide, and there is no platform-wide toggle here).
 */
export function ModuleFlags({
  tenantId,
  flags,
  canEdit,
}: {
  tenantId: string;
  flags: readonly AcademyFlagLike[];
  /** The operator holds `platform_config` (the server checks again): show the control. */
  canEdit: boolean;
}) {
  const { t } = useI18n();
  const catalogue = useOperatorFlags();
  const act = useOperatorTenantAction();
  const [target, setTarget] = useState<ModuleRow | null>(null);
  const [pick, setPick] = useState<ModulePick | null>(null);

  if (catalogue.isPending) return <Loading />;
  if (catalogue.isError) return <LoadError onRetry={() => void catalogue.refetch()} />;

  const rows = moduleRows(catalogue.data.flags, flags);
  const close = () => {
    setTarget(null);
    setPick(null);
    act.reset();
  };
  const onSet = (row: ModuleRow) => {
    act.reset();
    setPick(null);
    setTarget(row);
  };
  const options = (row: ModuleRow) => [
    { id: "on", label: t("ops.flags.on") },
    { id: "off", label: t("ops.flags.off") },
    // Inherit only undoes an override; with none it would change nothing.
    ...(row.override === null ? [] : [{ id: "inherit", label: t("ops.module.inherit") }]),
  ];

  return (
    <>
      <SummaryTable
        caption={t("ops.detail.modules")}
        columns={moduleColumns({ t, canEdit, onSet })}
        getRowId={(r: ModuleRow) => r.key}
        minWidth={560}
        rows={rows}
      />
      <ReasonDialog
        body={t("ops.module.dialogBody")}
        canConfirm={!!target && isChange(target, pick)}
        confirmLabel={t("ops.flags.save")}
        danger={!!target && isDanger(target, pick)}
        error={act.error}
        isOpen={!!target}
        isPending={act.isPending}
        title={t("ops.flags.dialogTitle", { name: target?.label ?? "" })}
        onClose={close}
        onConfirm={(reason) => {
          if (!target || pick === null || !isChange(target, pick)) return;
          act.mutate(
            { kind: "flag", id: tenantId, key: target.key, value: valueOfPick(pick), reason },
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
      >
        {target ? (
          <Picker
            isRequired
            label={t("ops.module.col.state")}
            options={options(target)}
            value={pick ?? pickOf(target)}
            onChange={(id) => {
              if (id === "on" || id === "off" || id === "inherit") setPick(id);
            }}
          />
        ) : null}
      </ReasonDialog>
    </>
  );
}
