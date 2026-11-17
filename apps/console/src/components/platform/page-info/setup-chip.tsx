import { useVatStatus } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { Flask } from "@gravity-ui/icons";
import { Button, Popover } from "@heroui/react";

import { VatReminders } from "@/components/dashboard/settings/vat-status";
import { useT } from "@/lib/i18n";

/*
 * The one "Setup" chip (ui.md 5e: unfinished set-up is one chip for owners and admins, never a
 * banner). Today it holds the VAT reminders (the old VatBanner's new home); it shows only while
 * something is waiting, and names the count in words, not by colour alone. Set-up mode itself is
 * an app strip, not this chip.
 */
export function SetupChip() {
  const t = useT();
  const enabled = useCan("settings.tenant.edit", null);
  const status = useVatStatus({ enabled });
  const s = status.data;
  const count =
    enabled && s?.entityId && (s.vatStatusNeedsConfirming || s.vatThresholdNear) ? 1 : 0;
  if (count === 0) return null;
  return (
    <Popover>
      <Button
        aria-label={t("setupChip.aria", { count })}
        className="shrink-0"
        data-testid="setup-chip"
        size="sm"
        variant="secondary"
      >
        <Flask aria-hidden className="size-4" />
        {t("setupChip.label")}
        <span className="tabular-nums text-muted">{count}</span>
      </Button>
      <Popover.Content className="w-80 max-w-[calc(100vw-2rem)] p-3" placement="bottom end">
        <Popover.Dialog aria-label={t("setupChip.label")} className="space-y-2 outline-none">
          <Popover.Heading className="type-title text-base">
            {t("setupChip.heading")}
          </Popover.Heading>
          <VatReminders enabled layout="card" />
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
