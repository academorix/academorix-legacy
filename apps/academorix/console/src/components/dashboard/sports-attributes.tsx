import type { AdminSportRow } from "@academorix/api";
import { Checkbox, CheckboxGroup, Description, Label } from "@heroui/react";
import { useUpdate, type HttpError } from "@refinedev/core";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

/** The academy's active attribute subset: each change saves; the server validates the keys. */
export function AttributeSubset({ row, canManage }: { row: AdminSportRow; canManage: boolean }) {
  const t = useT();
  const save = useUpdate<AdminSportRow, HttpError>();
  const label = t("console.sportsSettings.statsActive", {
    active: row.activeAttributeKeys.length,
    total: row.attributes.length,
  });
  return (
    <CheckboxGroup
      className="rounded-surface border border-separator bg-surface p-3"
      isDisabled={!canManage || save.mutation.isPending}
      value={[...row.activeAttributeKeys]}
      onChange={(keys) => {
        if (keys.length === 0) return notify.warning(t("console.sportsSettings.statsKeepOne"));
        save.mutate({
          resource: "sports",
          id: row.sportKey,
          values: { activeAttributeKeys: keys },
          successNotification: () => ({
            type: "success",
            message: t("console.sportsSettings.statsSaved", { name: row.name }),
          }),
        });
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <Label className="type-label text-muted">{t("console.sportsSettings.stats")}</Label>
        <span className="type-small type-data text-muted">{label}</span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {row.attributes.map((a) => (
          <Checkbox key={a.key} value={a.key}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>{a.label}</Label>
            </Checkbox.Content>
          </Checkbox>
        ))}
      </div>
      <Description>{t("console.sportsSettings.statsHint")}</Description>
    </CheckboxGroup>
  );
}
