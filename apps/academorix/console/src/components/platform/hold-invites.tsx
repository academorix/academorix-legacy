import { useT } from "@/components/i18n/i18n";

import { ToolbarToggle } from "./toolbar-toggle";

/*
 * "Hold family invite emails" (backlog J6) for the people imports: while it is on, the guardians'
 * links are created pending and no email goes out. The last step's `HeldInvitesCard`
 * (dashboard/setup) sends them on request; going live sends them too (V6).
 */

export function HoldInvitesOption({
  held,
  onChange,
}: {
  held: boolean;
  onChange: (on: boolean) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-1 rounded-surface border border-separator px-3 py-3">
      <ToolbarToggle isSelected={held} onChange={onChange}>
        {t("console.import.holdInvites.label")}
      </ToolbarToggle>
      <p className="type-small text-muted">{t("console.import.holdInvites.hint")}</p>
    </div>
  );
}
