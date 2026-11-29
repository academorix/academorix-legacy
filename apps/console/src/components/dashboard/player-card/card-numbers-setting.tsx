import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";
import { useSavePlayerCardSettings } from "@academorix/api/react";
import {
  HIDE_NUMBERS_AGE_MAX,
  HIDE_NUMBERS_AGE_MIN,
  validateCardSettings,
} from "@academorix/domain";
import { Switch } from "@heroui/react";

import { EnumCombobox } from "../pickers";

const AGES = Array.from(
  { length: HIDE_NUMBERS_AGE_MAX - HIDE_NUMBERS_AGE_MIN + 1 },
  (_, i) => HIDE_NUMBERS_AGE_MIN + i,
);

/** The age a switched-on limit starts at. */
const DEFAULT_AGE = 10;

/**
 * CardStudio: "hide numbers for younger players". Under the chosen age every card (coach, family
 * and athlete) shows its tier only. The server applies it per athlete (`extras.numbersHidden`);
 * this only writes the academy's setting. Saved at once, like the toggle it replaces in Settings
 * › Sports; `canManage` is the server's answer, a refusal is shown as the server words it.
 */
export function CardNumbersSetting({
  limit,
  canManage,
}: {
  /** The saved `hideNumbersUnderAge`; null = numbers for everyone. */
  limit: number | null;
  canManage: boolean;
}) {
  const t = useT();
  const save = useSavePlayerCardSettings();
  const disabled = !canManage || save.isPending;

  const commit = (next: number | null) => {
    const errors = validateCardSettings({ hideNumbersUnderAge: next });
    if (Object.keys(errors).length > 0) {
      notify.danger(
        t("console.playerCard.studio.ageRange", {
          min: HIDE_NUMBERS_AGE_MIN,
          max: HIDE_NUMBERS_AGE_MAX,
        }),
      );
      return;
    }
    save.mutate(
      { settings: { hideNumbersUnderAge: next } },
      {
        onSuccess: () =>
          notify.success(
            next === null
              ? t("console.sportsSettings.numbersShown")
              : t("console.sportsSettings.numbersHidden", { age: next }),
          ),
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
      <div className="max-w-md space-y-1">
        <Switch
          isDisabled={disabled}
          isSelected={limit !== null}
          onChange={(on) => commit(on ? (limit ?? DEFAULT_AGE) : null)}
        >
          <Switch.Content className="type-small font-semibold">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            {t("console.sportsSettings.hideNumbersForYoungerPlayers")}
          </Switch.Content>
        </Switch>
        <p className="type-small text-muted">{t("console.sportsSettings.hideNote")}</p>
      </div>
      {limit !== null ? (
        <EnumCombobox
          className="w-48"
          description={t("console.sportsSettings.playersThisAgeAndOlder")}
          isDisabled={disabled}
          label={t("console.sportsSettings.hideForPlayers")}
          options={AGES.map((age) => ({
            id: String(age),
            label: t("console.sportsSettings.underAge", { age }),
          }))}
          value={String(limit)}
          onChange={(id) => {
            const age = id ? Number(id) : NaN;
            if (Number.isInteger(age) && age !== limit) commit(age);
          }}
        />
      ) : null}
    </div>
  );
}
