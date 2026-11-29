import { ViewSegment } from "@/components/dashboard/layout";
import { useT } from "@/components/i18n/i18n";

import type { SettingsWindowKind } from "./model";

/** The Academy / You switch at the top of the list (ui.md 5e "Settings, split in two"). Pro Segment. */
export function WindowSwitch({
  value,
  onChange,
}: {
  value: SettingsWindowKind;
  onChange: (kind: SettingsWindowKind) => void;
}) {
  const t = useT();
  return (
    <ViewSegment<SettingsWindowKind>
      ariaLabel={t("settingsWindow.switch.label")}
      className="w-full"
      fullWidth
      options={[
        { id: "academy", label: t("settingsWindow.switch.academy") },
        { id: "you", label: t("settingsWindow.switch.you") },
      ]}
      value={value}
      onChange={onChange}
    />
  );
}
