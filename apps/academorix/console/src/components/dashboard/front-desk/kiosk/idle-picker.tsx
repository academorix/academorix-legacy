import { useMemo } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { useT } from "@/components/i18n/i18n";
import { IDLE_CHOICES, isIdleMinutes, type IdleMinutes } from "@/functions/kiosk-lock.function";

/** How long the station may sit untouched before it locks (the searchable picker, ui.md §5). */
export function IdlePicker({
  value,
  onChange,
}: {
  value: IdleMinutes;
  onChange: (next: IdleMinutes) => void;
}) {
  const t = useT();
  const options = useMemo(
    () =>
      IDLE_CHOICES.map((m) => ({
        id: String(m),
        label: t("console.kiosk.idle.minutes", { count: m }),
      })),
    [t],
  );
  return (
    <EnumCombobox
      description={t("console.kiosk.idle.description")}
      label={t("console.kiosk.idle.label")}
      options={options}
      value={String(value)}
      onChange={(id) => {
        const next = Number(id);
        if (isIdleMinutes(next)) onChange(next);
      }}
    />
  );
}
