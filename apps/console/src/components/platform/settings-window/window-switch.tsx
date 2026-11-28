import { House, Person } from "@gravity-ui/icons";

import { ViewSegment } from "@/components/dashboard/layout";
import { useT } from "@/lib/i18n";

import type { SettingsWindowKind } from "./model";

/**
 * The Academy | You switch at the top of the list (ui.md 5e "Settings, split in two"; boards
 * BrandStudio and SettingsMessages, ACA-2645). It chooses whose settings, never which branch: the
 * branch is the header switcher's. Two short words with their icons, so the segment always fits the
 * list (a longer "Academy settings / Your settings" fell back to a dropdown). The library's Segment: one
 * tab stop, arrow keys move, mirrored in right-to-left languages; the visible words are the names.
 */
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
        {
          id: "academy",
          icon: House,
          label: t("settingsWindow.switch.academyShort"),
        },
        {
          id: "you",
          icon: Person,
          label: t("settingsWindow.switch.youShort"),
        },
      ]}
      value={value}
      onChange={onChange}
    />
  );
}

/** The footnote at the foot of the list (the boards): who sees the Academy side. */
export function WindowSwitchNote() {
  const t = useT();
  return (
    <p className="type-caption px-1 text-muted" data-testid="settings-switch-note">
      {t("settingsWindow.switch.footnote")}
    </p>
  );
}
