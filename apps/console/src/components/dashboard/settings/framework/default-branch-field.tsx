import { isApiError, type EffectiveSettingEntry, type SettingsScopeOption } from "@academorix/api";
import { useSaveSetting } from "@academorix/api/react";
import { useScopeLabel } from "@academorix/tenancy";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import { EnumCombobox } from "../../pickers";

/*
 * `frontDesk.defaultBranch` (spec 057 V.28, `ui.customPage: "frontDesk"`): the branch the
 * reception board and the check-in station open on. A member key — each person picks from
 * the branches under their own grants; "" = the first one on the day's board.
 */

const KEY = "frontDesk.defaultBranch";
const FIRST = "first";

export function DefaultBranchField({
  entry,
  scopes,
}: {
  entry: EffectiveSettingEntry;
  scopes: readonly SettingsScopeOption[];
}) {
  const { t } = useI18n();
  const level = useScopeLabel();
  const save = useSaveSetting();
  const branches = scopes.filter((o) => o.kind === "node" && o.type === "branch" && o.id);
  const value = typeof entry.value === "string" && entry.value ? entry.value : FIRST;

  const pick = (id: string | null) => {
    const next = !id || id === FIRST ? "" : id;
    if (next === (entry.value ?? "")) return;
    save.mutate(
      { scope: "user", key: KEY, value: next, expectedVersion: entry.rowVersion },
      {
        onSuccess: () => notify.success(t("settings.fw.saved")),
        onError: (e) => notify.danger(isApiError(e) ? e.message : t("settings.fw.loadError")),
      },
    );
  };

  return (
    <div className="space-y-1 py-3" id={`setting-${KEY}`} tabIndex={-1}>
      <div className="w-72">
        <EnumCombobox
          description={t("setting.frontDesk.defaultBranch.description")}
          isDisabled={!entry.editable || save.isPending}
          label={t("setting.frontDesk.defaultBranch")}
          options={[
            { id: FIRST, label: t("settings.frontDesk.defaultBranch.first") },
            ...branches.map((o) => ({ id: o.id!, label: o.name ?? level("branch") })),
          ]}
          value={value}
          onChange={pick}
        />
      </div>
    </div>
  );
}
